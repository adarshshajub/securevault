import { isEncryptedVault, type EncryptedVault } from "../crypto/vaultCrypto";

export function maskNumber(value: string, visibleDigits = 4): string {
  const cleaned = value.replace(/\s/g, "");
  if (cleaned.length <= visibleDigits) return cleaned;
  return "•".repeat(cleaned.length - visibleDigits) + cleaned.slice(-visibleDigits);
}

export function formatCardNumber(value: string): string {
  return value.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim();
}

/* ---------- Master password rules ---------- */

/** What attackers try first, including the usual letter swaps and years. */
const COMMON =
  /password|passw|qwerty|qwertz|asdfgh?|zxcvbn?|1q2w3e4r|letmein|welcome|admin|login|master|secret|securevault|vault|iloveyou|monkey|dragon|sunshine|princess|football|cricket|india|google|android|windows|changeme|default|abc123|(?:19|20)\d\d/g;
const LETTER_SWAPS: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

/** Length left once common words, sequences and repeats count as one character each. */
function unpredictableLength(password: string): number {
  const lower = password.toLowerCase();
  const swapped = lower.replace(/[013457@$!]/g, (c) => LETTER_SWAPS[c]);

  // Same length as the password, so matches in either form line up.
  const guessable = Array.from({ length: lower.length }, () => false);
  let chunks = 0;
  for (const text of [lower, swapped]) {
    for (const match of text.matchAll(COMMON)) {
      if (guessable[match.index]) continue;
      chunks++;
      guessable.fill(true, match.index, match.index + match[0].length);
    }
  }

  // Runs of three or more: "aaa", "1234", "dcba".
  for (let i = 0; i < lower.length; ) {
    const step = lower.charCodeAt(i + 1) - lower.charCodeAt(i);
    let end = i + 1;
    while (Math.abs(step) <= 1 && end < lower.length && lower.charCodeAt(end) - lower.charCodeAt(end - 1) === step) end++;
    if (end - i >= 3) {
      chunks++;
      guessable.fill(true, i, end);
      i = end;
    } else i++;
  }

  return guessable.filter((g) => !g).length + chunks;
}

/** Rough strength hint: length plus character variety. */
export function passwordStrength(password: string): { label: string; level: number } {
  if (!password) return { label: "", level: 0 };
  // "aaaaaaaaaaaaaaaa" is long but trivial to guess.
  if (new Set(password).size < 6 || unpredictableLength(password) < 9) return { label: "Too weak", level: 1 };
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const score = (password.length >= 12 ? 1 : 0) + (password.length >= 16 ? 1 : 0) + (variety >= 3 ? 1 : 0) + (variety === 4 ? 1 : 0);
  return [
    { label: "Too weak", level: 1 },
    { label: "Weak", level: 1 },
    { label: "Fair", level: 2 },
    { label: "Good", level: 3 },
    { label: "Strong", level: 4 },
  ][score];
}

const MIN_PASSWORD_LENGTH = 12;

/** Why a new master password can't be used, or null if it is fine. */
export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use a master password with at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (passwordStrength(password).level < 2) {
    return "That master password is too easy to guess. Avoid common words, years and sequences like 1234. Use 16 or more characters (a few random words work well), or mix capitals, numbers and symbols.";
  }
  return password === confirm ? null : "Passwords do not match.";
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

/** File name and contents for an encrypted backup. */
export function encryptedBackupFile(vault: EncryptedVault): { name: string; contents: string } {
  const date = new Date().toISOString().slice(0, 10);
  return { name: `securevault-backup-${date}.json`, contents: JSON.stringify(vault, null, 2) };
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
