import { argon2id } from "hash-wasm";
import { normalizeVault, type VaultData } from "../types/vault";

/**
 * Version 3 authenticates the password details (KDF settings and wrapped key)
 * together with the data. Version 2 files, which did not, can still be read
 * and are upgraded when they are next saved.
 */
const VAULT_VERSION = 3;
const LEGACY_VERSION = 2;

const ARGON2_MEMORY_KIB = 64 * 1024;
const ARGON2_ITERATIONS = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_LENGTH = 32;

/** Refuse KDF settings weaker than this when reading a vault file. */
const MIN_MEMORY_KIB = 19 * 1024;
const MIN_ITERATIONS = 2;
/**
 * And stronger than this: a crafted file could otherwise exhaust the memory
 * or hang the app. Leaves room to double the settings above.
 */
const MAX_MEMORY_KIB = 128 * 1024;
const MAX_ITERATIONS = 6;
const MAX_PARALLELISM = 4;

/** Vault files larger than this are refused. */
export const MAX_VAULT_FILE_BYTES = 20 * 1024 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Everything stored on disk or in Google Drive.
 * Only ciphertext and non-secret parameters (salt, IVs,
 * Argon2 settings) appear here — never a key or plaintext.
 */
export interface EncryptedVault {
  version: number;

  kdf: {
    algorithm: "Argon2id";
    salt: string;
    memoryKiB: number;
    iterations: number;
    parallelism: number;
  };

  keyEncryption: {
    algorithm: "AES-256-GCM";
    iv: string;
    wrappedVaultKey: string;
    /** When the master password last changed (used by sync). */
    updatedAt?: string;
  };

  vaultEncryption: {
    algorithm: "AES-256-GCM";
    iv: string;
    ciphertext: string;
  };
}

export type KeyMetadata = Pick<EncryptedVault, "kdf" | "keyEncryption">;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

/**
 * Derive the Key Encryption Key (KEK) from the master password
 * using the Argon2id parameters stored with the vault.
 */
async function deriveKeyEncryptionKey(
  password: string,
  kdf: EncryptedVault["kdf"]
): Promise<CryptoKey> {
  // hash-wasm returns a freshly allocated Uint8Array backed by a
  // plain ArrayBuffer; narrow the type instead of copying the key.
  const derivedKey = (await argon2id({
    password,
    salt: base64ToBytes(kdf.salt),
    parallelism: kdf.parallelism,
    iterations: kdf.iterations,
    memorySize: kdf.memoryKiB,
    hashLength: ARGON2_HASH_LENGTH,
    outputType: "binary",
  })) as Uint8Array<ArrayBuffer>;

  try {
    return await crypto.subtle.importKey(
      "raw",
      derivedKey,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );
  } finally {
    derivedKey.fill(0);
  }
}

/** Generate a random 256-bit Vault Key. */
export async function generateVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}

/** The raw Vault Key as base64. Only ever stored inside the encrypted vault. */
export async function exportVaultKey(vaultKey: CryptoKey): Promise<string> {
  return bytesToBase64(new Uint8Array(await crypto.subtle.exportKey("raw", vaultKey)));
}

export async function importVaultKey(base64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", base64ToBytes(base64), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
}

/**
 * Wrap the Vault Key with a KEK derived from `password`:
 *
 *   Master Password → Argon2id → KEK → AES-256-GCM → Wrapped Vault Key
 *
 * Used when creating a vault and when changing the master password.
 * `previous` is the date of the password being replaced: the new one is
 * always dated later, even if this device's clock is behind.
 */
export async function createVaultEncryption(
  password: string,
  vaultKey: CryptoKey,
  previous?: string
): Promise<KeyMetadata> {
  const after = previous ? Date.parse(previous) + 1 : NaN;
  const updatedAt = new Date(Number.isNaN(after) ? Date.now() : Math.max(Date.now(), after)).toISOString();

  const kdf: EncryptedVault["kdf"] = {
    algorithm: "Argon2id",
    salt: bytesToBase64(crypto.getRandomValues(new Uint8Array(16))),
    memoryKiB: ARGON2_MEMORY_KIB,
    iterations: ARGON2_ITERATIONS,
    parallelism: ARGON2_PARALLELISM,
  };

  const kek = await deriveKeyEncryptionKey(password, kdf);
  const rawVaultKey = new Uint8Array(
    await crypto.subtle.exportKey("raw", vaultKey)
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));

  try {
    const wrapped = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      kek,
      rawVaultKey
    );

    return {
      kdf,
      keyEncryption: {
        algorithm: "AES-256-GCM",
        iv: bytesToBase64(iv),
        wrappedVaultKey: bytesToBase64(new Uint8Array(wrapped)),
        updatedAt,
      },
    };
  } finally {
    rawVaultKey.fill(0);
  }
}

/**
 * Unwrap the Vault Key using the master password.
 * Throws if the password is wrong (AES-GCM authentication fails).
 */
export async function unwrapVaultKey(
  encryptedVault: KeyMetadata,
  password: string
): Promise<CryptoKey> {
  const kek = await deriveKeyEncryptionKey(password, encryptedVault.kdf);

  const rawVaultKey = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(encryptedVault.keyEncryption.iv) },
      kek,
      base64ToBytes(encryptedVault.keyEncryption.wrappedVaultKey)
    )
  );

  try {
    return await crypto.subtle.importKey(
      "raw",
      rawVaultKey,
      { name: "AES-GCM" },
      true,
      ["encrypt", "decrypt"]
    );
  } finally {
    rawVaultKey.fill(0);
  }
}

/**
 * The password details in a fixed order, passed to AES-GCM as additional
 * data. Changing any of them makes the vault fail to decrypt.
 */
function authenticatedData({ kdf, keyEncryption }: KeyMetadata): Uint8Array<ArrayBuffer> {
  return encoder.encode(
    JSON.stringify([
      "securevault",
      VAULT_VERSION,
      kdf.algorithm,
      kdf.salt,
      kdf.memoryKiB,
      kdf.iterations,
      kdf.parallelism,
      keyEncryption.algorithm,
      keyEncryption.iv,
      keyEncryption.wrappedVaultKey,
      keyEncryption.updatedAt ?? null,
    ])
  );
}

/** True if the file's password details are covered by its encryption. */
export function isAuthenticated(vault: EncryptedVault): boolean {
  return vault.version === VAULT_VERSION;
}

/** Encrypt VaultData with the unwrapped Vault Key. */
async function encryptVaultData(
  vault: VaultData,
  vaultKey: CryptoKey,
  keyMetadata: KeyMetadata
): Promise<EncryptedVault["vaultEncryption"]> {
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: authenticatedData(keyMetadata) },
    vaultKey,
    encoder.encode(JSON.stringify(vault))
  );

  return {
    algorithm: "AES-256-GCM",
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

/** Decrypt VaultData with the Vault Key. */
export async function decryptVaultData(
  encryptedVault: EncryptedVault,
  vaultKey: CryptoKey
): Promise<VaultData> {
  if (encryptedVault.version !== VAULT_VERSION && encryptedVault.version !== LEGACY_VERSION) {
    throw new Error("Unsupported vault version.");
  }

  const iv = base64ToBytes(encryptedVault.vaultEncryption.iv);

  const plaintext = await crypto.subtle.decrypt(
    isAuthenticated(encryptedVault)
      ? { name: "AES-GCM", iv, additionalData: authenticatedData(encryptedVault) }
      : { name: "AES-GCM", iv },
    vaultKey,
    base64ToBytes(encryptedVault.vaultEncryption.ciphertext)
  );

  return normalizeVault(JSON.parse(decoder.decode(plaintext)));
}

/**
 * Open a vault file with its master password and return it in the current
 * format. Throws if the password is wrong or the file is damaged, so call
 * this before letting a file replace a working vault.
 */
export async function openVaultFile(
  file: EncryptedVault,
  password: string
): Promise<{ encrypted: EncryptedVault; data: VaultData; key: CryptoKey }> {
  const key = await unwrapVaultKey(file, password);
  const data = await decryptVaultData(file, key);
  return { encrypted: isAuthenticated(file) ? file : await buildEncryptedVault(data, key, file), data, key };
}

/** Build the complete encrypted vault object. */
export async function buildEncryptedVault(
  vault: VaultData,
  vaultKey: CryptoKey,
  keyMetadata: KeyMetadata
): Promise<EncryptedVault> {
  return {
    version: VAULT_VERSION,
    kdf: keyMetadata.kdf,
    keyEncryption: keyMetadata.keyEncryption,
    vaultEncryption: await encryptVaultData(vault, vaultKey, keyMetadata),
  };
}

/**
 * Check that untrusted JSON (an imported backup or a file
 * downloaded from Google Drive) looks like an encrypted vault
 * with sane KDF settings before we try to use it.
 */
export function isEncryptedVault(value: unknown): value is EncryptedVault {
  if (!value || typeof value !== "object") return false;

  const v = value as Partial<EncryptedVault>;
  const isString = (s: unknown) => typeof s === "string" && s.length > 0;
  /** Base64 of exactly this many bytes. */
  const isBytes = (s: unknown, length: number) =>
    typeof s === "string" && s.length === Math.ceil(length / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

  return (
    (v.version === VAULT_VERSION || v.version === LEGACY_VERSION) &&
    v.kdf?.algorithm === "Argon2id" &&
    isBytes(v.kdf.salt, 16) &&
    Number.isInteger(v.kdf.memoryKiB) &&
    v.kdf.memoryKiB >= MIN_MEMORY_KIB &&
    v.kdf.memoryKiB <= MAX_MEMORY_KIB &&
    Number.isInteger(v.kdf.iterations) &&
    v.kdf.iterations >= MIN_ITERATIONS &&
    v.kdf.iterations <= MAX_ITERATIONS &&
    Number.isInteger(v.kdf.parallelism) &&
    v.kdf.parallelism >= 1 &&
    v.kdf.parallelism <= MAX_PARALLELISM &&
    v.keyEncryption?.algorithm === "AES-256-GCM" &&
    isBytes(v.keyEncryption.iv, 12) &&
    isBytes(v.keyEncryption.wrappedVaultKey, 48) &&
    v.vaultEncryption?.algorithm === "AES-256-GCM" &&
    isBytes(v.vaultEncryption.iv, 12) &&
    isString(v.vaultEncryption.ciphertext)
  );
}
