import { isEncryptedVault, type EncryptedVault } from "../crypto/vaultCrypto";

export function maskNumber(value: string, visibleDigits = 4): string {
  const cleaned = value.replace(/\s/g, "");
  if (cleaned.length <= visibleDigits) return cleaned;
  return "•".repeat(cleaned.length - visibleDigits) + cleaned.slice(-visibleDigits);
}

export function formatCardNumber(value: string): string {
  return value.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim();
}

/* ---------- Clipboard ---------- */

let clearTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Copy a secret and wipe the clipboard after `clearAfterSeconds`,
 * the way password managers do. (Reading the clipboard first to
 * check it is unchanged would trigger a permission prompt.)
 */
export async function copySecret(value: string, clearAfterSeconds: number): Promise<void> {
  await navigator.clipboard.writeText(value);

  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    // Rejected if the page is not focused; nothing more we can do.
    navigator.clipboard.writeText("").catch(() => undefined);
  }, clearAfterSeconds * 1000);
}

/* ---------- Password generator ---------- */

const CHARSETS = {
  lower: "abcdefghijkmnopqrstuvwxyz",
  upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
  digits: "23456789",
  symbols: "!@#$%^&*-_=+?",
};

/** Cryptographically random password with every character class. */
export function generatePassword(length = 20): string {
  const sets = Object.values(CHARSETS);
  const all = sets.join("");

  const pick = (chars: string) => {
    // Rejection sampling avoids modulo bias.
    const limit = 256 - (256 % chars.length);
    const buf = new Uint8Array(1);
    do crypto.getRandomValues(buf);
    while (buf[0] >= limit);
    return chars[buf[0] % chars.length];
  };

  const out = sets.map(pick);
  while (out.length < length) out.push(pick(all));

  // Fisher–Yates shuffle with crypto randomness.
  for (let i = out.length - 1; i > 0; i--) {
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    const j = r[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }

  return out.join("");
}

/* ---------- Encrypted backup files ---------- */

export function downloadEncryptedBackup(vault: EncryptedVault): void {
  const blob = new Blob([JSON.stringify(vault, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const date = new Date().toISOString().slice(0, 10);

  const a = document.createElement("a");
  a.href = url;
  a.download = `securevault-backup-${date}.json`;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readEncryptedBackup(file: File): Promise<EncryptedVault> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error("That file is too large to be a SecureVault backup.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error("That file is not valid JSON.");
  }

  if (!isEncryptedVault(parsed)) {
    throw new Error("That file is not a SecureVault encrypted backup.");
  }

  return parsed;
}

export function formatDateTime(iso?: string): string {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString();
}
