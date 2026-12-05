package com.crystallix.attendance;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    private static final String WEBVIEW_PREFS_NAME = "CapWebViewSettings";
    private static final String CAP_SERVER_PATH = "serverBasePath";

    private HttpURLConnection openConnectionFollowingRedirects(String downloadUrl) throws Exception {
        String currentUrl = downloadUrl.trim();
        for (int redirects = 0; redirects < 5; redirects++) {
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("ngrok-skip-browser-warning", "true");
            conn.setRequestProperty("User-Agent", "SmartAttendance-Updater/1.1");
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
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new RuntimeException("Server returned HTTP " + code);
            }
            return conn;
        }
        throw new RuntimeException("Too many redirects");
    }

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
                conn = openConnectionFollowingRedirects(downloadUrl);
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

    @PluginMethod
    public void installWebBundle(PluginCall call) {
        final String bundleUrl = call.getString("url");
        final String rawVersion = call.getString("version", "");
        final String expectedSha = call.getString("sha256", "").trim().toLowerCase(Locale.ROOT);
        if (bundleUrl == null || bundleUrl.trim().isEmpty() || rawVersion == null || rawVersion.trim().isEmpty()) {
            call.reject("Missing bundle URL or version.");
            return;
        }

        final String safeVersion = rawVersion.trim().replaceAll("[^A-Za-z0-9._-]", "_");
        final Context context = getContext();

        new Thread(() -> {
            HttpURLConnection conn = null;
            File tmpZip = null;
            File stagingDir = null;
            try {
                conn = openConnectionFollowingRedirects(bundleUrl);
                File updatesDir = new File(context.getCacheDir(), "updates");
                if (!updatesDir.exists()) updatesDir.mkdirs();
                tmpZip = new File(updatesDir, "ota-www.zip.part");

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpZip)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                    }
                    out.getFD().sync();
                }

                byte[] hashBytes = digest.digest();
                StringBuilder hex = new StringBuilder();
                for (byte b : hashBytes) hex.append(String.format("%02x", b));
                String actualSha = hex.toString();

                if (!expectedSha.isEmpty() && !expectedSha.equals(actualSha)) {
                    throw new RuntimeException("OTA bundle SHA-256 mismatch");
                }

                File otaRoot = new File(context.getFilesDir(), "ota-www");
                if (!otaRoot.exists()) otaRoot.mkdirs();
                stagingDir = new File(otaRoot, safeVersion + ".staging");
                deleteRecursive(stagingDir);
                if (!stagingDir.mkdirs()) {
                    throw new RuntimeException("Failed to create OTA staging dir");
                }
                final String stagingCanonical = stagingDir.getCanonicalPath() + File.separator;

                try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(tmpZip)))) {
                    ZipEntry entry;
                    byte[] buf = new byte[16384];
                    while ((entry = zis.getNextEntry()) != null) {
                        String entryName = entry.getName();
                        if (entryName == null || entryName.isEmpty()) continue;
                        File outFile = new File(stagingDir, entryName);
                        String outCanonical = outFile.getCanonicalPath();
                        if (!outCanonical.startsWith(stagingCanonical) && !outCanonical.equals(stagingDir.getCanonicalPath())) {
                            throw new RuntimeException("Unsafe zip entry: " + entryName);
                        }
                        if (entry.isDirectory()) {
                            outFile.mkdirs();
                        } else {
                            File parent = outFile.getParentFile();
                            if (parent != null && !parent.exists()) parent.mkdirs();
                            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                                int n;
                                while ((n = zis.read(buf)) != -1) fos.write(buf, 0, n);
                            }
                        }
                        zis.closeEntry();
                    }
                }

                File indexFile = new File(stagingDir, "index.html");
                if (!indexFile.exists() || indexFile.length() < 200) {
                    throw new RuntimeException("OTA bundle missing valid index.html");
                }

                File targetDir = new File(otaRoot, safeVersion);
                deleteRecursive(targetDir);
                if (!stagingDir.renameTo(targetDir)) {
                    throw new RuntimeException("Failed to activate OTA bundle directory");
                }

                // Prune older OTA bundle folders to save phone storage
                File[] children = otaRoot.listFiles();
                if (children != null) {
                    for (File child : children) {
                        if (!child.getName().equals(safeVersion)) {
                            deleteRecursive(child);
                        }
                    }
                }

                final String finalPath = targetDir.getAbsolutePath();
                SharedPreferences prefs = context.getSharedPreferences(WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
                prefs.edit().putString(CAP_SERVER_PATH, finalPath).apply();

                getActivity().runOnUiThread(() -> {
                    getBridge().setServerBasePath(finalPath);
                    JSObject res = new JSObject();
                    res.put("installed", true);
                    res.put("version", safeVersion);
                    res.put("sha256", actualSha);
                    res.put("path", finalPath);
                    call.resolve(res);
                });
            } catch (Exception e) {
                deleteRecursive(stagingDir);
                call.reject("OTA web update failed: " + e.getMessage(), e);
            } finally {
                if (tmpZip != null && tmpZip.exists()) tmpZip.delete();
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] files = file.listFiles();
            if (files != null) {
                for (File child : files) deleteRecursive(child);
            }
        }
        file.delete();
    }

    private void emitProgress(int percent, long receivedBytes, long totalBytes) {
        JSObject payload = new JSObject();
        payload.put("percent", percent);
        payload.put("receivedBytes", receivedBytes);
        payload.put("totalBytes", totalBytes);
        notifyListeners("updateProgress", payload);
    }
}
