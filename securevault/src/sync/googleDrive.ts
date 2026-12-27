/**
 * Google Drive sync — zero-knowledge.
 *
 * Only the EncryptedVault JSON (ciphertext + salt/IVs/KDF params)
 * is ever uploaded. It lives in the app's hidden appDataFolder,
 * which only SecureVault can see, using the narrow
 * `drive.appdata` scope. The access token is kept in memory only.
 */
import { isEncryptedVault, MAX_VAULT_FILE_BYTES, type EncryptedVault } from "../crypto/vaultCrypto";

import { googleConfigured, revokeGoogleToken, signInToGoogle } from "../platform/googleAuth";

const FILE_NAME = "securevault-vault.json";

export const driveConfigured = googleConfigured;

/* ---------- Token handling (memory only) ---------- */

let token: { value: string; expiresAt: number } | null = null;

export function isDriveConnected(): boolean {
  return token !== null && Date.now() < token.expiresAt;
}

/**
 * Sign in to Google for Drive access. On the web this must run from a
 * click handler (popup blockers). Tokens last about an hour.
 */
export async function connectDrive(): Promise<void> {
  if (isDriveConnected()) return;

  const result = await signInToGoogle();
  token = {
    value: result.accessToken,
    // Treat it as expired a minute early.
    expiresAt: Date.now() + Math.max(result.expiresIn - 60, 30) * 1000,
  };
}

/** Forget the token and revoke it with Google. */
export function disconnectDrive(): void {
  if (token) void revokeGoogleToken(token.value);
  token = null;
}

/* ---------- Drive REST calls ---------- */

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isDriveConnected()) {
    throw new Error("Please sign in with Google first.");
  }

  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token!.value}` },
  });

  if (response.status === 401) {
    token = null;
    throw new Error("Please sign in with Google again to continue syncing.");
  }
  if (response.status === 403) {
    // Access not granted at sign-in, or the Drive API is off in the Cloud project.
    token = null;
    throw new Error("SecureVault isn't allowed to use Google Drive. Sign in again and allow access. (Error 403)");
  }
  if (!response.ok) {
    throw new Error(`Google Drive error ${response.status}.`);
  }

  return response;
}

interface DriveFile {
  id: string;
  modifiedTime: string;
  /** In bytes; Google sends it as text. */
  size?: string;
}

async function findFile(): Promise<DriveFile | null> {
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    q: `name = '${FILE_NAME}' and trashed = false`,
    fields: "files(id, modifiedTime, size)",
    orderBy: "modifiedTime desc",
  });

  const response = await driveFetch(`https://www.googleapis.com/drive/v3/files?${params}`);
  const data = (await response.json()) as { files?: DriveFile[] };

  return data.files?.[0] ?? null;
}

/** Download the encrypted vault from Drive, or null if none yet. */
export async function downloadVault(): Promise<EncryptedVault | null> {
  const file = await findFile();
  if (!file) return null;
  if (Number(file.size ?? 0) > MAX_VAULT_FILE_BYTES) {
    throw new Error("The vault file in Google Drive is too large to be a SecureVault file.");
  }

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
