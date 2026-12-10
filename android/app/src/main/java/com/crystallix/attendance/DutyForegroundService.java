package com.crystallix.attendance;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class DutyForegroundService extends Service {

    private static final String TAG = "DutyForegroundSvc";
    public static final String CHANNEL_ID_DUTY = "attendance_duty";
    private static final int NOTIF_ID = 4107;
    private static final long HEARTBEAT_INTERVAL_MINUTES = 30L;

    private ScheduledExecutorService scheduler;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureDutyChannel(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Context ctx = getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(
            AttendanceSiteCheckPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        boolean isAdmin = prefs.getBoolean(AttendanceSiteCheckPlugin.KEY_IS_ADMIN, true);
        boolean onDuty = prefs.getBoolean(AttendanceSiteCheckPlugin.KEY_ON_DUTY, false);
        String token = prefs.getString(AttendanceSiteCheckPlugin.KEY_TOKEN, "");
        String siteName = prefs.getString(AttendanceSiteCheckPlugin.KEY_SITE_NAME, "Workplace");
        if (siteName == null || siteName.trim().isEmpty()) siteName = "Workplace";

        Notification notif = buildNotification(siteName);
        try {
            int fgsType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                : 0;
            ServiceCompat.startForeground(this, NOTIF_ID, notif, fgsType);
        } catch (Exception err) {
            Log.w(TAG, "Unable to enter foreground location mode: " + err.getMessage());
            stopSelf();
            return START_NOT_STICKY;
        }

        boolean hasLocation = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;

        // Fail closed: Admin devices or off-duty / logged-out sessions never run duty tracking
        if (isAdmin || !onDuty || token == null || token.trim().isEmpty() || !hasLocation) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        startHeartbeatScheduler();
        return START_STICKY;
    }

    private void startHeartbeatScheduler() {
        if (scheduler != null && !scheduler.isShutdown()) return;
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleAtFixedRate(
            () -> AttendanceMessagingService.captureAndSendSitePing(getApplicationContext(), "heartbeat"),
            HEARTBEAT_INTERVAL_MINUTES,
            HEARTBEAT_INTERVAL_MINUTES,
            TimeUnit.MINUTES
        );
    }

    private Notification buildNotification(String siteName) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID_DUTY)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle("🟢 On Duty @ " + siteName)
            .setContentText("Attendance shift active — stops automatically on Punch Out")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build();
    }

    public static void ensureDutyChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID_DUTY,
            "On-Duty Status",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Shown silently while an employee is punched in on duty");
        ch.setSound(null, null);
        ch.enableVibration(false);
        nm.createNotificationChannel(ch);
    }

    @Override
    public void onDestroy() {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
