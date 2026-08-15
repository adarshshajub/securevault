import { argon2id } from "hash-wasm";
import type { VaultData } from "../types/vault";

const VAULT_VERSION = 1;

const ARGON2_MEMORY_KIB = 64 * 1024;
const ARGON2_ITERATIONS = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_LENGTH = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface EncryptedVault {
  version: number;
  algorithm: "AES-256-GCM";
  kdf: "Argon2id";
  salt: string;
  iv: string;
  ciphertext: string;
}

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

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);

  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

async function deriveEncryptionKey(
  password: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const derivedKey = await argon2id({
    password,
    salt,
    parallelism: ARGON2_PARALLELISM,
    iterations: ARGON2_ITERATIONS,
    memorySize: ARGON2_MEMORY_KIB,
    hashLength: ARGON2_HASH_LENGTH,
    outputType: "binary",
  });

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

export async function encryptVault(
  vault: VaultData,
  password: string
): Promise<EncryptedVault> {
  const salt = crypto.getRandomValues(
    new Uint8Array(16)
  );

  const iv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  const key = await deriveEncryptionKey(
    password,
    salt
  );

  const plaintext = encoder.encode(
    JSON.stringify(vault)
  );

  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    plaintext
  );

  return {
    version: VAULT_VERSION,
    algorithm: "AES-256-GCM",
    kdf: "Argon2id",
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(
      new Uint8Array(ciphertext)
    ),
  };
}

export async function decryptVault(
  encryptedVault: EncryptedVault,
  password: string
): Promise<VaultData> {
  const salt = base64ToBytes(
    encryptedVault.salt
  );

  const iv = base64ToBytes(
    encryptedVault.iv
  );

  const ciphertext = base64ToBytes(
    encryptedVault.ciphertext
  );

  const key = await deriveEncryptionKey(
    password,
    salt
  );

  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    ciphertext
  );

  return JSON.parse(
    decoder.decode(plaintext)
  ) as VaultData;
}