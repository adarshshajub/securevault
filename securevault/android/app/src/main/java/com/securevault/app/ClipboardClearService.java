package com.securevault.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Wipes the clipboard after a delay (at most two minutes).
 *
 * Android pauses or freezes an app soon after the user leaves it, so an
 * ordinary timer would not fire while they paste somewhere else. A short
 * foreground service keeps running until the clipboard is empty.
 */
public class ClipboardClearService extends Service {

    static final String EXTRA_SECONDS = "seconds";

    private static final String CHANNEL = "clipboard";
    private static final int NOTIFICATION_ID = 1;
    /** Android stops this kind of service after three minutes. */
    private static final int MAX_SECONDS = 150;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable wipe = this::wipeAndStop;
    private PowerManager.WakeLock wakeLock;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), type);

        int seconds = intent == null ? 0 : intent.getIntExtra(EXTRA_SECONDS, 30);
        long delay = Math.max(0, Math.min(seconds, MAX_SECONDS)) * 1000L;

        // Keeps the countdown going if the screen is turned off.
        releaseWakeLock();
        wakeLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SecureVault:clipboard");
        wakeLock.acquire(delay + 5_000);

        // Copying again restarts the delay.
        handler.removeCallbacks(wipe);
        handler.postDelayed(wipe, delay);
        return START_NOT_STICKY;
    }

    /** Android 14+: the service ran out of time. */
    @Override
    public void onTimeout(int startId) {
        wipeAndStop();
    }

    private void wipeAndStop() {
        handler.removeCallbacks(wipe);
        clearClipboard(this);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Android allows clearing from the background, but not reading. */
    static void clearClipboard(Context context) {
        ClipboardManager clipboard = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
        if (Build.VERSION.SDK_INT >= 28) {
            clipboard.clearPrimaryClip();
        } else {
            clipboard.setPrimaryClip(ClipData.newPlainText("", ""));
        }
    }

    private Notification notification() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL,
            getString(R.string.clipboard_channel),
            NotificationManager.IMPORTANCE_LOW
        );
        getSystemService(NotificationManager.class).createNotificationChannel(channel);

        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_lock)
            .setContentTitle(getString(R.string.clipboard_notification))
            .setSilent(true)
            .build();
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(wipe);
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
