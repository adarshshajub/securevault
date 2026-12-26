/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { VitePWA } from "vite-plugin-pwa";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // `npm run dev:phone` serves over HTTPS on your LAN, because Web Crypto
  // only works in a secure context (HTTPS or localhost).
  const https = mode === "phone" || env.HTTPS === "1";

  // `--mode native` builds the files packaged into the Android and desktop
  // apps. They load from inside the app, so no service worker is needed.
  const native = mode === "native";

  if (native && !(env.VITE_GOOGLE_CLIENT_ID && env.VITE_GOOGLE_DESKTOP_CLIENT_ID && env.VITE_GOOGLE_DESKTOP_CLIENT_SECRET)) {
    console.warn("\n⚠ Google sign-in will be missing from one or both apps: fill in securevault/.env.local (see README).\n");
  }

  return {
    // Set VITE_BASE=/securevault/ when hosting under a sub-path (GitHub Pages).
    base: env.VITE_BASE || "/",

    plugins: [
      react(),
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
