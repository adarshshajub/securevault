package com.securevault.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    /** Where the sign-in plugin saves Google tokens (GoogleProvider.SHARED_PREFERENCE_NAME). */
    private static final String GOOGLE_PREFERENCES = "GOOGLE_LOGIN_F13oz0I_SHARED_PERF";

    private SharedPreferences googlePreferences;

    /** A field, because Android only keeps a weak reference to listeners. */
    private final SharedPreferences.OnSharedPreferenceChangeListener forgetGoogleTokens = (preferences, key) -> wipe(preferences);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // SecureVault keeps Google sign-in in memory only, but the plugin saves
        // the tokens at every login. Remove them at once, and any left from before.
        googlePreferences = getApplicationContext().getSharedPreferences(GOOGLE_PREFERENCES, Context.MODE_PRIVATE);
        wipe(googlePreferences);
        googlePreferences.registerOnSharedPreferenceChangeListener(forgetGoogleTokens);

        registerPlugin(ClipboardPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Don't offer to save the master password (or vault entries) in Google's
        // password manager: the encrypted vault is in the same Google account.
        getBridge().getWebView().setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);

        // Block screenshots and screen recording, and hide the vault
        // in the recent-apps switcher.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    }

    private static void wipe(SharedPreferences preferences) {
        if (!preferences.getAll().isEmpty()) preferences.edit().clear().commit();
    }

    @Override
    public void onDestroy() {
        googlePreferences.unregisterOnSharedPreferenceChangeListener(forgetGoogleTokens);
        super.onDestroy();
    }

    /**
     * Forward Google's Drive-permission result to the sign-in plugin.
     * Needed because SecureVault asks for the drive.appdata scope.
     */
    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN || requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
            return;
        }

        PluginHandle handle = getBridge().getPlugin("SocialLogin");
        if (handle == null) {
            return;
        }

        Plugin plugin = handle.getInstance();
        if (plugin instanceof SocialLoginPlugin) {
            ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
        }
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
