import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.securevault.app",
  appName: "SecureVault",
  // Built with `npm run build:android` (no service worker).
  webDir: "dist",
  android: {
    // Never load content over plain HTTP.
    allowMixedContent: false,
    // Keep the WebView un-debuggable in release builds.
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: false,
        twitter: false,
      },
    },
  },
};

export default config;
