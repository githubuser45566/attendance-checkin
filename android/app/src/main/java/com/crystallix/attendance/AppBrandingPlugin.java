package com.crystallix.attendance;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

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

    @PluginMethod
    public void shareImageToWhatsApp(PluginCall call) {
        String imageBase64 = call.getString("imageBase64", "");
        String caption = call.getString("caption", "");
        String rawName = call.getString("fileName", "task-photo.jpg");
        if (imageBase64 == null || imageBase64.isEmpty()) {
            call.reject("Missing image data");
            return;
        }
        try {
            String cleanB64 = imageBase64;
            int commaIdx = cleanB64.indexOf(',');
            if (commaIdx >= 0) {
                cleanB64 = cleanB64.substring(commaIdx + 1);
            }
            byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) {
                call.reject("Decoded image is empty");
                return;
            }

            Context ctx = getContext();
            String safeName = rawName.replaceAll("[^A-Za-z0-9._-]", "_");
            if (!safeName.endsWith(".jpg") && !safeName.endsWith(".jpeg") && !safeName.endsWith(".png")) {
                safeName = safeName + ".jpg";
            }
            File outFile = new File(ctx.getCacheDir(), safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }

            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", outFile);
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("image/jpeg");
            sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
            if (caption != null && !caption.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_TEXT, caption);
            }
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            boolean launched = false;
            String[] waPackages = new String[] { "com.whatsapp", "com.whatsapp.w4b" };
            for (String pkg : waPackages) {
                try {
                    Intent waIntent = new Intent(sendIntent);
                    waIntent.setPackage(pkg);
                    ctx.startActivity(waIntent);
                    launched = true;
                    break;
                } catch (ActivityNotFoundException ignored) {}
            }

            if (!launched) {
                Intent chooser = Intent.createChooser(sendIntent, "Send Task Photo to WhatsApp Group");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
            }

            JSObject ret = new JSObject();
            ret.put("shared", true);
            call.resolve(ret);
        } catch (Exception err) {
            Log.w(TAG, "Failed to share image to WhatsApp: " + err.getMessage());
            call.reject("Share failed: " + err.getMessage());
        }
    }
}
