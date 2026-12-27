/**
 * Which shell is running the shared React app.
 *
 *  - web:     a normal browser (development, `npm run dev`)
 *  - desktop: the Tauri app on Windows
 *  - android: the Capacitor app on Android
 */
export type PlatformKind = "web" | "desktop" | "android";

function detect(): PlatformKind {
  if (typeof window === "undefined") return "web";
  if ("__TAURI_INTERNALS__" in window) return "desktop";

  const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (capacitor?.isNativePlatform?.()) return "android";

  return "web";
}

export const platform: PlatformKind = detect();

export const isNativeApp = platform !== "web";

/**
 * Call `onBackground` when the app is sent to the background.
 * The browser's visibilitychange already covers web and desktop
 * (minimise); Android also gets the native "pause" event, which
 * fires reliably when switching apps, and "resume" on return.
 */
export async function onAppBackground(onBackground: () => void, onForeground: () => void): Promise<() => void> {
  if (platform === "desktop") {
    // Sent by the Tauri backend when the window is minimised.
    window.addEventListener("securevault-background", onBackground);
    return () => window.removeEventListener("securevault-background", onBackground);
  }
  if (platform !== "android") return () => undefined;

  const { App } = await import("@capacitor/app");
  const handles = [await App.addListener("pause", onBackground), await App.addListener("resume", onForeground)];
  return () => {
    handles.forEach((handle) => handle.remove());
  };
}
