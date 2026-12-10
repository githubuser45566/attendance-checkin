package com.crystallix.attendance;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AttendanceSiteCheck")
public class AttendanceSiteCheckPlugin extends Plugin {

    private static final String TAG = "AttendanceSiteCheck";
    public static final String PREFS_NAME = "AttendanceSiteCheckPrefs";
    public static final String KEY_API_BASE = "apiBase";
    public static final String KEY_FALLBACK_API = "fallbackApiBase";
    public static final String KEY_TOKEN = "sessionToken";
    public static final String KEY_IS_ADMIN = "isAdmin";
    public static final String KEY_ON_DUTY = "onDuty";
    public static final String KEY_SITE_NAME = "siteName";

    @PluginMethod
    public void setState(PluginCall call) {
        boolean isAdmin = Boolean.TRUE.equals(call.getBoolean("isAdmin", true));
        boolean requestedOnDuty = Boolean.TRUE.equals(call.getBoolean("onDuty", false));
        String apiBase = call.getString("apiBase", "https://attendance.stitchwaste.in");
        String fallbackApi = call.getString("fallbackApiBase", "https://upbeat-greedily-rewire.ngrok-free.dev");
        String token = call.getString("sessionToken", "");
        String siteName = call.getString("siteName", "Workplace");

        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        ed.putString(KEY_API_BASE, apiBase != null ? apiBase : "");
        ed.putString(KEY_FALLBACK_API, fallbackApi != null ? fallbackApi : "");
        ed.putString(KEY_SITE_NAME, siteName != null ? siteName : "Workplace");

        // Strict policy: Admin devices NEVER allow duty GPS site-ping state or foreground service
        if (isAdmin) {
            ed.putBoolean(KEY_IS_ADMIN, true);
            ed.putBoolean(KEY_ON_DUTY, false);
            ed.putString(KEY_TOKEN, "");
        } else {
            ed.putBoolean(KEY_IS_ADMIN, false);
            ed.putBoolean(KEY_ON_DUTY, requestedOnDuty);
            ed.putString(KEY_TOKEN, token != null ? token : "");
        }
        ed.apply();

        boolean shouldTrack = !isAdmin && requestedOnDuty && token != null && !token.trim().isEmpty();
        syncDutyForegroundService(ctx, shouldTrack);

        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("trackingEnabled", shouldTrack);
        call.resolve(res);
    }

    @PluginMethod
    public void clearState(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_TOKEN, "")
            .putBoolean(KEY_ON_DUTY, false)
            .putBoolean(KEY_IS_ADMIN, true)
            .apply();
        syncDutyForegroundService(ctx, false);

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void checkBackgroundLocationPermission(PluginCall call) {
        Context ctx = getContext();
        boolean fineGranted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean coarseGranted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;

        JSObject res = new JSObject();
        res.put("fineGranted", fineGranted);
        res.put("coarseGranted", coarseGranted);
        res.put("backgroundGranted", fineGranted || coarseGranted);
        res.put("apiLevel", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    private void syncDutyForegroundService(Context ctx, boolean start) {
        Intent svcIntent = new Intent(ctx, DutyForegroundService.class);
        if (!start) {
            try {
                ctx.stopService(svcIntent);
            } catch (Exception err) {
                Log.w(TAG, "Error stopping DutyForegroundService: " + err.getMessage());
            }
            return;
        }

        boolean hasLocation = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasLocation) {
            Log.w(TAG, "Skipping DutyForegroundService start: location permission not granted yet.");
            return;
        }

        try {
            ContextCompat.startForegroundService(ctx, svcIntent);
        } catch (Exception err) {
            Log.w(TAG, "Unable to start DutyForegroundService: " + err.getMessage());
        }
    }
}
