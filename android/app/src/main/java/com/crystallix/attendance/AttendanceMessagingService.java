package com.crystallix.attendance;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Build;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.tasks.CancellationTokenSource;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.RemoteMessage;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public class AttendanceMessagingService extends MessagingService {

    private static final String TAG = "AttendanceFCM";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        Map<String, String> data = remoteMessage.getData();
        if (data != null && "SITE_CHECK".equals(data.get("type"))) {
            handleSilentSiteCheck();
            return;
        }
        super.onMessageReceived(remoteMessage);
    }

    private void handleSilentSiteCheck() {
        Context ctx = getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(
            AttendanceSiteCheckPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        // Fail closed: Admin devices and logged-out / off-duty users are strictly never tracked
        boolean isAdmin = prefs.getBoolean(AttendanceSiteCheckPlugin.KEY_IS_ADMIN, true);
        boolean onDuty = prefs.getBoolean(AttendanceSiteCheckPlugin.KEY_ON_DUTY, false);
        String token = prefs.getString(AttendanceSiteCheckPlugin.KEY_TOKEN, "");
        String apiBase = prefs.getString(
            AttendanceSiteCheckPlugin.KEY_API_BASE,
            "https://attendance.stitchwaste.in"
        );
        String fallbackApi = prefs.getString(
            AttendanceSiteCheckPlugin.KEY_FALLBACK_API,
            "https://upbeat-greedily-rewire.ngrok-free.dev"
        );

        if (isAdmin || !onDuty || token == null || token.trim().isEmpty()) {
            Log.d(TAG, "Ignoring SITE_CHECK: policy or duty guard active.");
            return;
        }

        boolean hasFine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            Log.w(TAG, "Ignoring SITE_CHECK: foreground location permission missing.");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            boolean hasBg = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
            if (!hasBg) {
                Log.w(TAG, "Ignoring SITE_CHECK: background location permission missing (Option B).");
                return;
            }
        }

        try {
            FusedLocationProviderClient fused = LocationServices.getFusedLocationProviderClient(ctx);
            CancellationTokenSource cts = new CancellationTokenSource();
            Location loc = null;
            try {
                loc = Tasks.await(
                    fused.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.getToken()),
                    16,
                    TimeUnit.SECONDS
                );
            } catch (Exception e) {
                cts.cancel();
                Log.w(TAG, "Current location fetch timed out, trying lastLocation: " + e.getMessage());
            }

            if (loc == null) {
                try {
                    loc = Tasks.await(fused.getLastLocation(), 5, TimeUnit.SECONDS);
                } catch (Exception ignored) {}
            }

            if (loc == null) {
                Log.w(TAG, "No GPS fix available during SITE_CHECK.");
                return;
            }

            boolean isMock = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                isMock = loc.isMock();
            } else {
                isMock = loc.isFromMockProvider();
            }

            JSONObject payload = new JSONObject();
            payload.put("lat", loc.getLatitude());
            payload.put("lng", loc.getLongitude());
            payload.put("accuracyMeters", loc.hasAccuracy() ? Math.round(loc.getAccuracy()) : JSONObject.NULL);
            payload.put("isMock", isMock);
            payload.put("trigger", "admin_ping");

            boolean posted = postSitePing(apiBase, token, payload.toString());
            if (!posted && fallbackApi != null && !fallbackApi.isEmpty() && !fallbackApi.equals(apiBase)) {
                postSitePing(fallbackApi, token, payload.toString());
            }
        } catch (Exception err) {
            Log.e(TAG, "Failed handling SITE_CHECK: " + err.getMessage());
        }
    }

    private boolean postSitePing(String baseUrl, String token, String jsonBody) {
        if (baseUrl == null || baseUrl.trim().isEmpty()) return false;
        HttpURLConnection conn = null;
        try {
            String endpoint = baseUrl.replaceAll("/+$", "") + "/api/attendance/site-ping";
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("ngrok-skip-browser-warning", "true");
            byte[] bytes = jsonBody.getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }
            int status = conn.getResponseCode();
            Log.d(TAG, "site-ping POST " + endpoint + " -> HTTP " + status);
            return status >= 200 && status < 300;
        } catch (Exception err) {
            Log.w(TAG, "site-ping failed against " + baseUrl + ": " + err.getMessage());
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
