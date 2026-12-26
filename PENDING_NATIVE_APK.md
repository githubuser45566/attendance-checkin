# Pending Native APK Changelog (`v1.1.5` / `versionCode 16`)

This file tracks native Android (`Java` / `AndroidManifest.xml` / `Gradle`) changes that are ready in the repository or queued for the next APK build, while intermediate UI/camera/JS updates are shipped via Web OTA (`1.1.4.x`).

## Queued for `v1.1.5` (`versionCode 16`)

1. **1-Tap Native WhatsApp Image + Caption Share (`ALREADY IN CODE`)**
   - **Files:**
     - `android/app/src/main/java/com/crystallix/attendance/AppBrandingPlugin.java` (`shareImageToWhatsApp`)
     - `android/app/src/main/AndroidManifest.xml` (`<queries>` for `com.whatsapp` and `com.whatsapp.w4b`)
   - **Effect:** After uploading a stamped task photo, tapping **"Open WhatsApp & Choose Group"** opens WhatsApp (`com.whatsapp` / `com.whatsapp.w4b` / chooser) directly on the group picker with the **stamped JPEG image auto-attached via `FileProvider` + prefilled caption**, replacing the `v1.1.4` WebView fallback (saving to Downloads + `wa.me` text link).

## Checklist When Ready to Bump & Build APK (`GitHub Actions`)
1. Bump version to `1.1.5` / `versionCode 16` in:
   - `package.json` (`"version": "1.1.5"`)
   - `android/app/build.gradle` (`versionCode 16`, `versionName "1.1.5"`)
   - `www/js/app.js` (`APP_VERSION = '1.1.5'`, `APP_WEB_VERSION = '1.1.5.0'`, `NATIVE_VERSION_CODE = 16`)
   - Sync `www/` → `android/app/src/main/assets/public/`
2. Commit and push to `origin/native-app` **without** `[skip ci]` so `.github/workflows/build-apk.yml` compiles & signs `Smart-Attendance-v1.1.5.apk` and publishes GitHub Release `v1.1.5`.
3. Download the signed release APK to `inf:~/whatsapp-attendance/downloads/attendance-internal.apk` (`release-channels.json` → `internal` first, then promote to `stable`).
