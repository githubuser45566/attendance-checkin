package com.crystallix.attendance;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String downloadUrl = call.getString("url");
        if (downloadUrl == null || downloadUrl.trim().isEmpty()) {
            call.reject("Missing APK download URL.");
            return;
        }

        final Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!context.getPackageManager().canRequestPackageInstalls()) {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(permIntent);
                JSObject res = new JSObject();
                res.put("needsPermission", true);
                res.put("message", "Please allow 'Install unknown apps' for Smart Attendance, then tap Update Now again.");
                call.resolve(res);
                return;
            }
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                String currentUrl = downloadUrl.trim();
                int redirects = 0;
                while (redirects < 5) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestProperty("ngrok-skip-browser-warning", "true");
                    conn.setRequestProperty("User-Agent", "SmartAttendance-Updater/1.0");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) {
                            throw new RuntimeException("Redirect without Location header");
                        }
                        currentUrl = new URL(url, loc).toString();
                        redirects++;
                        continue;
                    }
                    break;
                }

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    throw new RuntimeException("Server returned HTTP " + status);
                }

                long totalBytes = conn.getContentLengthLong();
                File updatesDir = new File(context.getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                File tmpApk = new File(updatesDir, "Smart-Attendance-update.apk.part");
                File finalApk = new File(updatesDir, "Smart-Attendance-update.apk");

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpApk)) {
                    byte[] buffer = new byte[16384];
                    long received = 0;
                    int lastPercent = -1;
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        received += read;
                        if (totalBytes > 0) {
                            int pct = (int) Math.min(100, (received * 100L) / totalBytes);
                            if (pct != lastPercent) {
                                lastPercent = pct;
                                emitProgress(pct, received, totalBytes);
                            }
                        }
                    }
                    out.getFD().sync();
                }

                if (tmpApk.length() < 100 * 1024) {
                    tmpApk.delete();
                    throw new RuntimeException("Downloaded file is too small to be a valid APK.");
                }

                byte[] header = new byte[4];
                try (FileInputStream fis = new FileInputStream(tmpApk)) {
                    if (fis.read(header) != 4
                        || header[0] != 0x50
                        || header[1] != 0x4B
                        || header[2] != 0x03
                        || header[3] != 0x04) {
                        tmpApk.delete();
                        throw new RuntimeException("Downloaded response is not a valid APK package.");
                    }
                }

                if (finalApk.exists()) {
                    finalApk.delete();
                }
                if (!tmpApk.renameTo(finalApk)) {
                    throw new RuntimeException("Failed to prepare downloaded APK.");
                }

                emitProgress(100, finalApk.length(), finalApk.length());

                Uri apkUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    finalApk
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                getActivity().runOnUiThread(() -> {
                    context.startActivity(installIntent);
                    JSObject res = new JSObject();
                    res.put("started", true);
                    call.resolve(res);
                });
            } catch (Exception e) {
                call.reject("In-app update failed: " + e.getMessage(), e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }).start();
    }

    private void emitProgress(int percent, long receivedBytes, long totalBytes) {
        JSObject payload = new JSObject();
        payload.put("percent", percent);
        payload.put("receivedBytes", receivedBytes);
        payload.put("totalBytes", totalBytes);
        notifyListeners("updateProgress", payload);
    }
}
