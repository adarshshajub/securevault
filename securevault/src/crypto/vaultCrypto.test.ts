import { describe, expect, it } from "vitest";
import {
  buildEncryptedVault,
  createVaultEncryption,
  decryptVaultData,
  generateVaultKey,
  isEncryptedVault,
  openVaultFile,
  unwrapVaultKey,
  type EncryptedVault,
} from "./vaultCrypto";
import { createEmptyVault, normalizeVault, type VaultData } from "../types/vault";

const PASSWORD = "correct horse battery staple";

async function makeVault(data: VaultData = createEmptyVault()) {
  const key = await generateVaultKey();
  const meta = await createVaultEncryption(PASSWORD, key);
  const enc = await buildEncryptedVault(data, key, meta);
  return { key, enc };
}

const sample = (): VaultData => ({
  ...createEmptyVault(),
  cards: [
    {
      id: "c1",
      name: "Test Card",
      bank: "Test Bank",
      cardholder: "A Person",
      cardNumber: "4111111111111111",
      expiryMonth: "12",
      expiryYear: "30",
      cardType: "Credit",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
});

describe("vault encryption", () => {
  it("round-trips data through the master password", async () => {
    const { enc } = await makeVault(sample());

    const key = await unwrapVaultKey(enc, PASSWORD);
    const data = await decryptVaultData(enc, key);

    expect(data.cards[0].cardNumber).toBe("4111111111111111");
  });

  it("never stores plaintext or the password", async () => {
    const { enc } = await makeVault(sample());
    const json = JSON.stringify(enc);

    expect(json).not.toContain("4111111111111111");
    expect(json).not.toContain("Test Bank");
    expect(json).not.toContain(PASSWORD);
  });

  it("rejects a wrong password", async () => {
    const { enc } = await makeVault();
    await expect(unwrapVaultKey(enc, "wrong password!!")).rejects.toThrow();
  });

  it("detects tampered ciphertext", async () => {
    const { key, enc } = await makeVault(sample());
    const bytes = atob(enc.vaultEncryption.ciphertext);
    const flipped = String.fromCharCode(bytes.charCodeAt(0) ^ 1) + bytes.slice(1);
    const tampered: EncryptedVault = {
      ...enc,
      vaultEncryption: { ...enc.vaultEncryption, ciphertext: btoa(flipped) },
    };

    await expect(decryptVaultData(tampered, key)).rejects.toThrow();
  });

  it("uses a fresh IV for every save", async () => {
    const { key, enc } = await makeVault(sample());
    const again = await buildEncryptedVault(sample(), key, enc);
    expect(again.vaultEncryption.iv).not.toBe(enc.vaultEncryption.iv);
  });

  it("can re-wrap the same key with another password", async () => {
    const { key } = await makeVault(sample());

    const newMeta = await createVaultEncryption("a brand new password", key);
    const rewrapped = await buildEncryptedVault(sample(), key, newMeta);

    await expect(unwrapVaultKey(rewrapped, PASSWORD)).rejects.toThrow();
    const newKey = await unwrapVaultKey(rewrapped, "a brand new password");
    const data = await decryptVaultData(rewrapped, newKey);
    expect(data.cards).toHaveLength(1);
  });
});

describe("password details", () => {
  it("cannot be altered without breaking decryption", async () => {
    const { key, enc } = await makeVault(sample());
    const altered: EncryptedVault[] = [
      { ...enc, keyEncryption: { ...enc.keyEncryption, updatedAt: "2099-01-01T00:00:00.000Z" } },
      { ...enc, keyEncryption: { ...enc.keyEncryption, wrappedVaultKey: btoa("x".repeat(48)) } },
      { ...enc, kdf: { ...enc.kdf, iterations: 20 } },
      { ...enc, version: 2 },
    ];
    for (const file of altered) await expect(decryptVaultData(file, key)).rejects.toThrow();
  });

  it("are always dated after the password they replace", async () => {
    const future = "2099-01-01T00:00:00.000Z";
    const meta = await createVaultEncryption(PASSWORD, await generateVaultKey(), future);
    expect(meta.keyEncryption.updatedAt! > future).toBe(true);
  });
});

describe("isEncryptedVault", () => {
  it("accepts a real vault", async () => {
    const { enc } = await makeVault();
    expect(isEncryptedVault(JSON.parse(JSON.stringify(enc)))).toBe(true);
  });

  it("rejects junk and weakened KDF settings", async () => {
    const { enc } = await makeVault();
    expect(isEncryptedVault(null)).toBe(false);
    expect(isEncryptedVault({ hello: "world" })).toBe(false);
    expect(isEncryptedVault({ ...enc, kdf: { ...enc.kdf, memoryKiB: 1024 } })).toBe(false);
    expect(isEncryptedVault({ ...enc, kdf: { ...enc.kdf, iterations: 1 } })).toBe(false);
    expect(isEncryptedVault({ ...enc, version: 1 })).toBe(false);
  });
});

describe("crafted vault files", () => {
  it("refuses settings that would hang or crash the app", async () => {
    const { enc } = await makeVault();
    const withKdf = (kdf: Partial<EncryptedVault["kdf"]>) => ({ ...enc, kdf: { ...enc.kdf, ...kdf } });
    expect(isEncryptedVault(withKdf({ memoryKiB: 1024 * 1024 }))).toBe(false);
    expect(isEncryptedVault(withKdf({ iterations: 20 }))).toBe(false);
    expect(isEncryptedVault(withKdf({ parallelism: 16 }))).toBe(false);
    expect(isEncryptedVault(withKdf({ salt: "A".repeat(4000) }))).toBe(false);
    // Room for stronger settings in a later version.
    expect(isEncryptedVault(withKdf({ memoryKiB: 128 * 1024, iterations: 6 }))).toBe(true);
  });

  it("refuses keys and IVs of the wrong size", async () => {
    const { enc } = await makeVault();
    expect(isEncryptedVault({ ...enc, keyEncryption: { ...enc.keyEncryption, wrappedVaultKey: "AAAA" } })).toBe(false);
    expect(isEncryptedVault({ ...enc, vaultEncryption: { ...enc.vaultEncryption, iv: "AAAA" } })).toBe(false);
  });

  it("are not opened when they only look right", async () => {
    const { enc } = await makeVault(sample());
    const bad = { ...enc, keyEncryption: { ...enc.keyEncryption, wrappedVaultKey: btoa("x".repeat(48)) } };
    expect(isEncryptedVault(bad)).toBe(true);
    await expect(openVaultFile(bad, PASSWORD)).rejects.toThrow();
    await expect(openVaultFile(enc, "wrong password!!")).rejects.toThrow();

    const opened = await openVaultFile(enc, PASSWORD);
    expect(opened.data.cards).toHaveLength(1);
  });
});

describe("normalizeVault", () => {
  it("upgrades vaults saved before credentials and notes existed", () => {
    const old = {
      version: 1 as const,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
      cards: sample().cards.map((c) => ({ ...c, updatedAt: undefined })),
      bankAccounts: [],
    };

    const v = normalizeVault(old);
    expect(v.credentials).toEqual([]);
    expect(v.secureNotes).toEqual([]);
    expect(v.tombstones).toEqual([]);
    expect(v.cards[0].updatedAt).toBe("2026-02-01T00:00:00.000Z");
  });
});
