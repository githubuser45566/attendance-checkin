package com.crystallix.attendance;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppBranding")
public class AppBrandingPlugin extends Plugin {

    private static final String TAG = "AppBrandingPlugin";
    private static final String PREFS_NAME = "crystallix_branding_prefs";
    private static final String KEY_BRAND = "active_brand";

    private static final String ALIAS_DEFAULT = ".LauncherDefault";
    private static final String ALIAS_SW = ".LauncherSW";
    private static final String ALIAS_SIC = ".LauncherSIC";

    private String normalizeBrand(String raw) {
        if (raw == null) return "default";
        String s = raw.trim().toLowerCase();
        if ("sw".equals(s)) return "sw";
        if ("sic".equals(s)) return "sic";
        return "default";
    }

    private String aliasForBrand(String brand) {
        if ("sw".equals(brand)) return ALIAS_SW;
        if ("sic".equals(brand)) return ALIAS_SIC;
        return ALIAS_DEFAULT;
    }

    @PluginMethod
    public void getBrand(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String brand = prefs.getString(KEY_BRAND, "default");
        JSObject ret = new JSObject();
        ret.put("company", brand);
        call.resolve(ret);
    }

    @PluginMethod
    public void setBrand(PluginCall call) {
        String brand = normalizeBrand(call.getString("company", "default"));
        Context ctx = getContext().getApplicationContext();
        PackageManager pm = ctx.getPackageManager();
        String pkg = ctx.getPackageName();

        String targetAlias = aliasForBrand(brand);
        ComponentName targetComp = new ComponentName(pkg, pkg + targetAlias);
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String prevBrand = prefs.getString(KEY_BRAND, "default");

        int currentState = pm.getComponentEnabledSetting(targetComp);
        boolean alreadyTargetEnabled = (currentState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED)
            || (currentState == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && "default".equals(brand));

        if (brand.equals(prevBrand) && alreadyTargetEnabled) {
            JSObject ret = new JSObject();
            ret.put("company", brand);
            ret.put("changed", false);
            call.resolve(ret);
            return;
        }

        try {
            // Always enable target launcher alias BEFORE disabling others so a launcher entry always exists
            pm.setComponentEnabledSetting(
                targetComp,
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            );

            String[] allAliases = new String[] { ALIAS_DEFAULT, ALIAS_SW, ALIAS_SIC };
            for (String alias : allAliases) {
                if (!alias.equals(targetAlias)) {
                    pm.setComponentEnabledSetting(
                        new ComponentName(pkg, pkg + alias),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP
                    );
                }
            }

            prefs.edit().putString(KEY_BRAND, brand).apply();
            JSObject ret = new JSObject();
            ret.put("company", brand);
            ret.put("changed", true);
            call.resolve(ret);
        } catch (Exception err) {
            Log.w(TAG, "Failed to switch launcher brand to " + brand + ": " + err.getMessage());
            JSObject ret = new JSObject();
            ret.put("company", prevBrand);
            ret.put("changed", false);
            ret.put("error", err.getMessage());
            call.resolve(ret);
        }
    }
}
