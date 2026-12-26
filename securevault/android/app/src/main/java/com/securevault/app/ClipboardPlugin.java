package com.securevault.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.os.PersistableBundle;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Copies a secret, then hands the timed wipe to ClipboardClearService. */
@CapacitorPlugin(name = "SecretClipboard")
public class ClipboardPlugin extends Plugin {

    @PluginMethod
    public void copy(PluginCall call) {
        String value = call.getString("value");
        int seconds = call.getInt("clearAfterSeconds", 30);
        if (value == null) {
            call.reject("Nothing to copy.");
            return;
        }

        ClipData clip = ClipData.newPlainText("SecureVault", value);
        // Hides the value in Android's copy preview and tells keyboards it is
        // sensitive. (ClipDescription.EXTRA_IS_SENSITIVE, named in Android 13.)
        PersistableBundle extras = new PersistableBundle();
        extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
        clip.getDescription().setExtras(extras);

        Context context = getContext();
        // The service only gets the delay, never the secret.
        Intent intent = new Intent(context, ClipboardClearService.class).putExtra(ClipboardClearService.EXTRA_SECONDS, seconds);

        try {
            ((ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(clip);
            ContextCompat.startForegroundService(context, intent);
            call.resolve();
        } catch (RuntimeException e) {
            // Don't leave a secret behind that nothing will wipe.
            ClipboardClearService.clearClipboard(context);
            call.reject("Could not copy.");
        }
    }
}
