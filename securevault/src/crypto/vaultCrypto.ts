import { argon2id } from "hash-wasm";
import type { VaultData } from "../types/vault";

const VAULT_VERSION = 2;

const ARGON2_MEMORY_KIB = 64 * 1024;
const ARGON2_ITERATIONS = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_LENGTH = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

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
  };

  vaultEncryption: {
    algorithm: "AES-256-GCM";
    iv: string;
    ciphertext: string;
  };
}

/**
 * Convert bytes to Base64.
 */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";

  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    );
  }

  return btoa(binary);
}

/**
 * Convert Base64 to bytes.
 */
function base64ToBytes(
  base64: string
): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);

  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

/**
 * Derive the Key Encryption Key from the
 * user's master password.
 */
async function deriveKeyEncryptionKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>
): Promise<CryptoKey> {
  // hash-wasm returns a freshly allocated Uint8Array
  // backed by a plain ArrayBuffer; narrow the type
  // instead of copying the key material again.
  const derivedKey = (await argon2id({
    password,
    salt,
    parallelism: ARGON2_PARALLELISM,
    iterations: ARGON2_ITERATIONS,
    memorySize: ARGON2_MEMORY_KIB,
    hashLength: ARGON2_HASH_LENGTH,
    outputType: "binary",
  })) as Uint8Array<ArrayBuffer>;

  return crypto.subtle.importKey(
    "raw",
    derivedKey,
    {
      name: "AES-GCM",
    },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Generate a random 256-bit Vault Key.
 */
export async function generateVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    {
      name: "AES-GCM",
      length: 256,
    },
    true,
    ["encrypt", "decrypt"]
  );
}

/**
 * Export a Vault Key.
 */
async function exportVaultKey(
  vaultKey: CryptoKey
): Promise<ArrayBuffer> {
  return crypto.subtle.exportKey(
    "raw",
    vaultKey
  );
}

/**
 * Import a Vault Key.
 */
async function importVaultKey(
  rawKey: ArrayBuffer
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    rawKey,
    {
      name: "AES-GCM",
    },
    true,
    ["encrypt", "decrypt"]
  );
}

/**
 * Create the encrypted vault metadata
 * around a newly generated Vault Key.
 *
 * This creates:
 *
 * Master Password
 *       ↓
 *     Argon2id
 *       ↓
 *      KEK
 *       ↓
 * AES-256-GCM
 *       ↓
 * Wrapped Vault Key
 */
export async function createVaultEncryption(
  password: string,
  vaultKey: CryptoKey
): Promise<{
  kdf: EncryptedVault["kdf"];
  keyEncryption: EncryptedVault["keyEncryption"];
}> {
  const salt = crypto.getRandomValues(
    new Uint8Array(16)
  );

  const kek = await deriveKeyEncryptionKey(
    password,
    salt
  );

  const rawVaultKey =
    await exportVaultKey(vaultKey);

  const keyWrapIv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  const wrappedVaultKey =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: keyWrapIv,
      },
      kek,
      rawVaultKey
    );

  return {
    kdf: {
      algorithm: "Argon2id",
      salt: bytesToBase64(salt),
      memoryKiB: ARGON2_MEMORY_KIB,
      iterations: ARGON2_ITERATIONS,
      parallelism: ARGON2_PARALLELISM,
    },

    keyEncryption: {
      algorithm: "AES-256-GCM",
      iv: bytesToBase64(keyWrapIv),
      wrappedVaultKey: bytesToBase64(
        new Uint8Array(wrappedVaultKey)
      ),
    },
  };
}

/**
 * Unwrap the Vault Key using the master password.
 *
 * The returned CryptoKey is what the application
 * keeps in memory after successful unlock.
 */
export async function unwrapVaultKey(
  encryptedVault: EncryptedVault,
  password: string
): Promise<CryptoKey> {
  const salt = base64ToBytes(
    encryptedVault.kdf.salt
  );

  const kek = await deriveKeyEncryptionKey(
    password,
    salt
  );

  const keyWrapIv = base64ToBytes(
    encryptedVault.keyEncryption.iv
  );

  const wrappedVaultKey =
    base64ToBytes(
      encryptedVault.keyEncryption
        .wrappedVaultKey
    );

  const rawVaultKey =
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: keyWrapIv,
      },
      kek,
      wrappedVaultKey
    );

  return importVaultKey(rawVaultKey);
}

/**
 * Encrypt the VaultData using the already-unwrapped
 * Vault Key.
 */
export async function encryptVaultData(
  vault: VaultData,
  vaultKey: CryptoKey
): Promise<{
  vaultEncryption: EncryptedVault["vaultEncryption"];
}> {
  const vaultIv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  const plaintext = encoder.encode(
    JSON.stringify(vault)
  );

  const ciphertext =
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: vaultIv,
      },
      vaultKey,
      plaintext
    );

  return {
    vaultEncryption: {
      algorithm: "AES-256-GCM",
      iv: bytesToBase64(vaultIv),
      ciphertext: bytesToBase64(
        new Uint8Array(ciphertext)
      ),
    },
  };
}

/**
 * Decrypt VaultData using the Vault Key.
 */
export async function decryptVaultData(
  encryptedVault: EncryptedVault,
  vaultKey: CryptoKey
): Promise<VaultData> {
  if (encryptedVault.version !== VAULT_VERSION) {
    throw new Error(
      "Unsupported vault version."
    );
  }

  const vaultIv = base64ToBytes(
    encryptedVault.vaultEncryption.iv
  );

  const ciphertext =
    base64ToBytes(
      encryptedVault.vaultEncryption
        .ciphertext
    );

  const plaintext =
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: vaultIv,
      },
      vaultKey,
      ciphertext
    );

  return JSON.parse(
    decoder.decode(plaintext)
  ) as VaultData;
}

/**
 * Build the complete encrypted vault object.
 */
export async function buildEncryptedVault(
  vault: VaultData,
  vaultKey: CryptoKey,
  encryptionMetadata: {
    kdf: EncryptedVault["kdf"];
    keyEncryption: EncryptedVault["keyEncryption"];
  }
): Promise<EncryptedVault> {
  const encryptedData =
    await encryptVaultData(
      vault,
      vaultKey
    );

  return {
    version: VAULT_VERSION,

    kdf: encryptionMetadata.kdf,

    keyEncryption:
      encryptionMetadata.keyEncryption,

    vaultEncryption:
      encryptedData.vaultEncryption,
  };
}