import { isEncryptedVault, MAX_VAULT_FILE_BYTES, type EncryptedVault } from "../crypto/vaultCrypto";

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

/**
 * A cautious estimate, in bits, of how hard a password is to guess. Any run of
 * letters is treated as words or names from a list the attacker has, because
 * no built-in list could cover every name and place.
 */
function guessBits(password: string): number {
  // Undo letter swaps inside words: "B@ngal0re" is still one word.
  const text = password.replace(/(?<=\p{L})[013457@$!](?=\p{L})/gu, (c) => LETTER_SWAPS[c]);
  const seen = new Set<string>();
  let bits = 0;

  for (const [run] of text.matchAll(/[\p{L}\p{M}]+|\d+|[^\p{L}\p{M}\d]/gu)) {
    const isNew = !seen.has(run.toLowerCase());
    seen.add(run.toLowerCase());

    if (!isNew) bits += 1;
    else if (/\d/.test(run)) bits += run.length * 3.3;
    else if (!/\p{L}/u.test(run)) bits += 5;
    else {
      const letters = run.length * 4.7;
      const words = Math.min(letters, (run.length <= 9 ? 1 : Math.ceil(run.length / 7)) * 12);
      const vowels = run.match(/[aeiou]/gi)?.length ?? 0;
      // Lower case, Capitalised, JoinedWords or CAPITALS are how words are written.
      if (/^(?:\p{Lu}?[^\p{Lu}]*(?:\p{Lu}[^\p{Lu}]{2,})*|\p{Lu}+)$/u.test(run)) bits += words;
      // Odd capitals: a disguised word if it has enough vowels, else random letters.
      else bits += vowels / run.length < 0.3 ? letters : Math.min(letters, words + run.length * 1.5);
    }
  }

  return bits;
}

/** Below this a stolen vault file could realistically be guessed open. */
const MIN_GUESS_BITS = 44;

/** Strength hint for a new master password. Level 2 and up is accepted. */
export function passwordStrength(password: string): { label: string; level: number } {
  if (!password) return { label: "", level: 0 };
  const bits = guessBits(password);
  // "aaaaaaaaaaaaaaaa" is long but trivial to guess.
  if (new Set(password).size < 6 || unpredictableLength(password) < 9 || bits < MIN_GUESS_BITS) {
    return { label: "Too easy to guess", level: 1 };
  }
  if (bits < 55) return { label: "Fair", level: 2 };
  return bits < 70 ? { label: "Good", level: 3 } : { label: "Strong", level: 4 };
}

const MIN_PASSWORD_LENGTH = 12;

/** Why a new master password can't be used, or null if it is fine. */
export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use a master password with at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (passwordStrength(password).level < 2) {
    return "That master password is too easy to guess. Use at least four unrelated words, such as river lamp orbit tin, but choose your own. Names, places, years and sequences like 1234 are easy to guess.";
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
  if (file.size > MAX_VAULT_FILE_BYTES) {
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
