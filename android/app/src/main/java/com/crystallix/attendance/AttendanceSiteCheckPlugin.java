package com.crystallix.attendance;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AttendanceSiteCheck")
public class AttendanceSiteCheckPlugin extends Plugin {

    public static final String PREFS_NAME = "AttendanceSiteCheckPrefs";
    public static final String KEY_API_BASE = "apiBase";
    public static final String KEY_FALLBACK_API = "fallbackApiBase";
    public static final String KEY_TOKEN = "sessionToken";
    public static final String KEY_IS_ADMIN = "isAdmin";
    public static final String KEY_ON_DUTY = "onDuty";

    @PluginMethod
    public void setState(PluginCall call) {
        boolean isAdmin = Boolean.TRUE.equals(call.getBoolean("isAdmin", true));
        boolean requestedOnDuty = Boolean.TRUE.equals(call.getBoolean("onDuty", false));
        String apiBase = call.getString("apiBase", "https://attendance.stitchwaste.in");
        String fallbackApi = call.getString("fallbackApiBase", "https://upbeat-greedily-rewire.ngrok-free.dev");
        String token = call.getString("sessionToken", "");

        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        ed.putString(KEY_API_BASE, apiBase != null ? apiBase : "");
        ed.putString(KEY_FALLBACK_API, fallbackApi != null ? fallbackApi : "");

        // Strict policy: Admin devices NEVER allow duty GPS site-ping state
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

        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("trackingEnabled", !isAdmin && requestedOnDuty && token != null && !token.isEmpty());
        call.resolve(res);
    }

    @PluginMethod
    public void clearState(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_TOKEN, "")
            .putBoolean(KEY_ON_DUTY, false)
            .putBoolean(KEY_IS_ADMIN, true)
            .apply();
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

        boolean bgGranted;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            bgGranted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        } else {
            bgGranted = fineGranted || coarseGranted;
        }

        JSObject res = new JSObject();
        res.put("fineGranted", fineGranted);
        res.put("coarseGranted", coarseGranted);
        res.put("backgroundGranted", bgGranted);
        res.put("apiLevel", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void openAppLocationSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + ctx.getPackageName())
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }
}
