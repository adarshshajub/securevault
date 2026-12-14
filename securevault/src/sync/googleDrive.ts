/**
 * Google Drive sync — zero-knowledge.
 *
 * Only the EncryptedVault JSON (ciphertext + salt/IVs/KDF params)
 * is ever uploaded. It lives in the app's hidden appDataFolder,
 * which only SecureVault can see, using the narrow
 * `drive.appdata` scope. The access token is kept in memory only.
 */
import { isEncryptedVault, type EncryptedVault } from "../crypto/vaultCrypto";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const FILE_NAME = "securevault-vault.json";
const GIS_SRC = "https://accounts.google.com/gsi/client";

export const GOOGLE_CLIENT_ID: string | undefined =
  import.meta.env.VITE_GOOGLE_CLIENT_ID || undefined;

export const driveConfigured = Boolean(GOOGLE_CLIENT_ID);

/* ---------- Minimal Google Identity Services types ---------- */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (options?: { prompt?: string }) => void;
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
          }) => TokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

/* ---------- Token handling ---------- */

let gisPromise: Promise<void> | null = null;
let token: { value: string; expiresAt: number } | null = null;

function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();

  gisPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SRC;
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

export function isDriveConnected(): boolean {
  return token !== null && Date.now() < token.expiresAt;
}

/**
 * Get an access token via Google's popup. Must be called from a
 * click handler, or the browser blocks the popup. After the first
 * consent the popup closes by itself. Tokens last about an hour.
 */
export async function connectDrive(): Promise<void> {
  if (!GOOGLE_CLIENT_ID) {
    throw new Error("Google Drive sync is not configured (VITE_GOOGLE_CLIENT_ID).");
  }
  if (isDriveConnected()) return;

  await loadGis();

  await new Promise<void>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || "Google sign-in failed."));
          return;
        }
        token = {
          value: response.access_token,
          // Refresh a minute early.
          expiresAt: Date.now() + ((response.expires_in ?? 3600) - 60) * 1000,
        };
        resolve();
      },
      error_callback: (error) => {
        reject(new Error(error.type === "popup_closed" ? "Google sign-in was cancelled." : error.message || "Google sign-in failed."));
      },
    });

    client.requestAccessToken({ prompt: "" });
  });
}

/** Forget the token (and revoke it with Google). */
export function disconnectDrive(): void {
  if (token && window.google?.accounts) {
    window.google.accounts.oauth2.revoke(token.value);
  }
  token = null;
}

/** Drop the in-memory token without revoking (used on lock). */
export function forgetDriveToken(): void {
  token = null;
}

/* ---------- Drive REST calls ---------- */

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isDriveConnected()) {
    throw new Error("Not connected to Google Drive.");
  }

  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token!.value}` },
  });

  if (response.status === 401) {
    token = null;
    throw new Error("Google session expired. Connect again.");
  }
  if (!response.ok) {
    throw new Error(`Google Drive error ${response.status}.`);
  }

  return response;
}

async function findFile(): Promise<{ id: string; modifiedTime: string } | null> {
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    q: `name = '${FILE_NAME}' and trashed = false`,
    fields: "files(id, modifiedTime)",
    orderBy: "modifiedTime desc",
  });

  const response = await driveFetch(`https://www.googleapis.com/drive/v3/files?${params}`);
  const data = (await response.json()) as { files?: { id: string; modifiedTime: string }[] };

  return data.files?.[0] ?? null;
}

/** Download the encrypted vault from Drive, or null if none yet. */
export async function downloadVault(): Promise<EncryptedVault | null> {
  const file = await findFile();
  if (!file) return null;

  const response = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`
  );
  const parsed: unknown = await response.json();

  if (!isEncryptedVault(parsed)) {
    throw new Error("The vault file in Google Drive is damaged or not a SecureVault file.");
  }

  return parsed;
}

/** Upload (create or replace) the encrypted vault in Drive. */
export async function uploadVault(vault: EncryptedVault): Promise<void> {
  const body = JSON.stringify(vault);
  const file = await findFile();

  if (file) {
    await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(file.id)}?uploadType=media`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body }
    );
    return;
  }

  const boundary = `securevault-${crypto.randomUUID()}`;
  const metadata = JSON.stringify({ name: FILE_NAME, parents: ["appDataFolder"] });
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n` +
    `--${boundary}--`;

  await driveFetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
}
