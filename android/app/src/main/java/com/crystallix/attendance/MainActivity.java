package com.crystallix.attendance;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(InAppUpdaterPlugin.class);
        registerPlugin(AttendanceSiteCheckPlugin.class);
        registerPlugin(AppBrandingPlugin.class);
        super.onCreate(savedInstanceState);
        ensureNotificationChannels();
    }

    private void ensureNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel tasksChannel = new NotificationChannel(
            "attendance_tasks",
            "Tasks & Follow-ups",
            NotificationManager.IMPORTANCE_HIGH
        );
        tasksChannel.setDescription("Assigned tasks, follow-up pings, and task verification alerts");
        tasksChannel.enableVibration(true);
        nm.createNotificationChannel(tasksChannel);

        NotificationChannel adminChannel = new NotificationChannel(
            "attendance_admin",
            "Admin Alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        adminChannel.setDescription("Website quote enquiries and off-site employee verification alerts");
        adminChannel.enableVibration(true);
        nm.createNotificationChannel(adminChannel);

        DutyForegroundService.ensureDutyChannel(this);
    }
}
