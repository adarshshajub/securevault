/**
 * Google sign-in for Drive access, per platform. Every variant
 * returns a short-lived access token (about one hour) that is kept
 * in memory only — nothing is written to disk.
 *
 *  - web:     Google Identity Services popup (needs VITE_GOOGLE_CLIENT_ID)
 *  - desktop: system browser + one-time 127.0.0.1 redirect with PKCE,
 *             handled by the Tauri backend (needs the Desktop client ID)
 *  - android: native Google sign-in via Credential Manager
 *             (needs VITE_GOOGLE_CLIENT_ID plus an Android client in the
 *             same Google Cloud project)
 */
import { platform } from "./index";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";

export interface GoogleToken {
  accessToken: string;
  /** Seconds until expiry. */
  expiresIn: number;
}

const WEB_CLIENT_ID: string | undefined = import.meta.env.VITE_GOOGLE_CLIENT_ID || undefined;
const DESKTOP_CLIENT_ID: string | undefined = import.meta.env.VITE_GOOGLE_DESKTOP_CLIENT_ID || undefined;
// Google issues a "secret" for desktop clients, but documents that it
// cannot be kept secret in an installed app; PKCE protects the flow.
const DESKTOP_CLIENT_SECRET: string | undefined = import.meta.env.VITE_GOOGLE_DESKTOP_CLIENT_SECRET || undefined;

export const googleConfigured: boolean =
  platform === "desktop" ? Boolean(DESKTOP_CLIENT_ID && DESKTOP_CLIENT_SECRET) : Boolean(WEB_CLIENT_ID);

/** For whoever builds the app; never shown in the interface. */
function missingConfigHint(): string {
  return platform === "desktop"
    ? "Set VITE_GOOGLE_DESKTOP_CLIENT_ID and VITE_GOOGLE_DESKTOP_CLIENT_SECRET in securevault/.env.local and rebuild the desktop app."
    : platform === "android"
      ? "Set VITE_GOOGLE_CLIENT_ID (the Web client ID) in securevault/.env.local and rebuild the Android app."
      : "Set VITE_GOOGLE_CLIENT_ID in securevault/.env.local and restart the app.";
}

if (!googleConfigured) console.info(`Google sign-in is off. ${missingConfigHint()}`);

export async function signInToGoogle(): Promise<GoogleToken> {
  if (!googleConfigured) throw new Error("Google sign-in is not available in this version.");

  switch (platform) {
    case "desktop":
      return signInDesktop();
    case "android":
      return signInAndroid();
    default:
      return signInWeb();
  }
}

/** Best-effort token revocation (works from any origin). */
export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    // In the body, not the address, so the token can't end up in a log.
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      mode: "no-cors",
      body: new URLSearchParams({ token }),
    });
  } catch {
    // Offline: the token simply expires within the hour.
  }
  if (platform === "android") {
    const { SocialLogin } = await import("@capgo/capacitor-social-login");
    await SocialLogin.logout({ provider: "google" }).catch(() => undefined);
  }
}

/* ---------------- Desktop (Tauri) ---------------- */

async function signInDesktop(): Promise<GoogleToken> {
  const { invoke } = await import("@tauri-apps/api/core");
  const result = await invoke<{ access_token: string; expires_in: number }>("google_sign_in", {
    clientId: DESKTOP_CLIENT_ID,
    clientSecret: DESKTOP_CLIENT_SECRET,
    scope: DRIVE_SCOPE,
  });
  return { accessToken: result.access_token, expiresIn: result.expires_in };
}

/* ---------------- Android (Capacitor) ---------------- */

let androidInitialized = false;

async function signInAndroid(): Promise<GoogleToken> {
  const { SocialLogin } = await import("@capgo/capacitor-social-login");

  if (!androidInitialized) {
    await SocialLogin.initialize({ google: { webClientId: WEB_CLIENT_ID, mode: "online" } });
    androidInitialized = true;
  }

  const response = await SocialLogin.login({
    provider: "google",
    options: { scopes: [DRIVE_SCOPE], forceRefreshToken: true },
  });

  const result = response.result as { accessToken?: { token?: string; expires?: string } | null };
  const token = result.accessToken?.token;
  if (!token) throw new Error("Google did not grant Drive access. Try again and allow access.");

  const expires = result.accessToken?.expires ? Date.parse(result.accessToken.expires) : NaN;
  const expiresIn = Number.isFinite(expires) ? Math.max(60, Math.floor((expires - Date.now()) / 1000)) : 3600;
  return { accessToken: token, expiresIn };
}

/* ---------------- Web (Google Identity Services) ---------------- */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
            error_callback?: (error: { type: string; message?: string }) => void;
          }) => { requestAccessToken: (options?: { prompt?: string }) => void };
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;

function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();

  gisPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisPromise = null;
      reject(new Error("Could not load Google sign-in. Check your connection."));
    };
    document.head.appendChild(script);
  });

  return gisPromise;
}

async function signInWeb(): Promise<GoogleToken> {
  await loadGis();

  return new Promise<GoogleToken>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: WEB_CLIENT_ID!,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || "Google sign-in failed."));
          return;
        }
        resolve({ accessToken: response.access_token, expiresIn: response.expires_in ?? 3600 });
      },
      error_callback: (error) =>
        reject(
          new Error(error.type === "popup_closed" ? "Google sign-in was cancelled." : error.message || "Google sign-in failed.")
        ),
    });

    client.requestAccessToken({ prompt: "" });
  });
}
