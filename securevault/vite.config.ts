/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { VitePWA } from "vite-plugin-pwa";

// The desktop app's policy is in tauri.conf.json. Capacitor has no setting for
// one, so the Android build carries it in the page.
const ANDROID_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

const androidCsp: Plugin = {
  name: "securevault-android-csp",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: ANDROID_CSP }, injectTo: "head-prepend" },
  ],
};

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // `npm run dev:phone` serves over HTTPS on your LAN, because Web Crypto
  // only works in a secure context (HTTPS or localhost).
  const https = mode === "phone" || env.HTTPS === "1";

  // `--mode native` (desktop) and `--mode android` build the files packaged
  // into the apps. They load from inside the app, so no service worker is needed.
  const android = mode === "android";
  const native = mode === "native" || android;

  const googleReady = android
    ? env.VITE_GOOGLE_CLIENT_ID
    : env.VITE_GOOGLE_DESKTOP_CLIENT_ID && env.VITE_GOOGLE_DESKTOP_CLIENT_SECRET;
  if (native && !googleReady) {
    console.warn("\n⚠ Google sign-in will be missing from this app: fill in securevault/.env.local (see README).\n");
  }

  return {
    // Set VITE_BASE=/securevault/ when hosting under a sub-path (GitHub Pages).
    base: env.VITE_BASE || "/",

    // The desktop Google client is never used on Android, so leave it out.
    define: android
      ? {
          "import.meta.env.VITE_GOOGLE_DESKTOP_CLIENT_ID": '""',
          "import.meta.env.VITE_GOOGLE_DESKTOP_CLIENT_SECRET": '""',
        }
      : undefined,

    plugins: [
      react(),
      android && androidCsp,
      https && basicSsl(),
      !native &&
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: "auto",
        includeAssets: ["favicon.svg", "apple-touch-icon.png"],
        manifest: {
          name: "SecureVault",
          short_name: "SecureVault",
          description: "Private, encrypted vault for cards, bank accounts and banking logins.",
          theme_color: "#101828",
          background_color: "#f4f6f8",
          display: "standalone",
          orientation: "portrait",
          start_url: ".",
          scope: ".",
          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            { src: "maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          // App shell only; the vault lives in IndexedDB, never in the cache.
          globPatterns: ["**/*.{js,css,html,svg,png,wasm}"],
          navigateFallback: "index.html",
          cleanupOutdatedCaches: true,
        },
        devOptions: { enabled: false },
      }),
    ],

    server: {
      host: https ? true : undefined,
    },

    test: {
      environment: "node",
      include: ["src/**/*.test.ts"],
      testTimeout: 30_000,
    },
  };
});
