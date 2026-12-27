import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildEncryptedVault,
  createVaultEncryption,
  decryptVaultData,
  exportVaultKey,
  generateVaultKey,
  unwrapVaultKey,
  type EncryptedVault,
} from "../crypto/vaultCrypto";
import { createEmptyVault, type VaultData } from "../types/vault";
import { syncVault, VaultKeyMismatchError } from "./syncVault";

let drive: EncryptedVault | null = null;

vi.mock("./googleDrive", () => ({
  downloadVault: async () => structuredClone(drive),
  uploadVault: async (vault: EncryptedVault) => {
    drive = structuredClone(vault);
  },
}));

const OLD = "old password 123";
const NEW = "new password 456";
const FUTURE = "2099-01-01T00:00:00.000Z";

const withNote = (id: string): VaultData => ({
  ...createEmptyVault(),
  secureNotes: [{ id, title: id, content: id, updatedAt: "2026-01-01T00:00:00.000Z" }],
});

async function make(password: string, data = createEmptyVault(), previous?: string) {
  const key = await generateVaultKey();
  const enc = await buildEncryptedVault(data, key, await createVaultEncryption(password, key, previous));
  return { key, enc, data };
}

/** What App.changePassword does. */
async function changePassword(from: Awaited<ReturnType<typeof make>>, password: string) {
  const data = { ...from.data, retiredVaultKeys: [...(from.data.retiredVaultKeys ?? []), await exportVaultKey(from.key)] };
  return make(password, data, from.enc.keyEncryption.updatedAt);
}

const ids = (data: VaultData) => data.secureNotes.map((n) => n.id).sort();

beforeEach(() => {
  drive = null;
});

describe("tampered Drive files", () => {
  it("rejects altered password details and leaves Drive alone", async () => {
    const local = await make(NEW);
    const old = await createVaultEncryption(OLD, local.key);
    const attacks: EncryptedVault[] = [
      { ...local.enc, keyEncryption: { ...local.enc.keyEncryption, wrappedVaultKey: btoa("x".repeat(48)), updatedAt: FUTURE } },
      { ...local.enc, kdf: old.kdf, keyEncryption: { ...old.keyEncryption, updatedAt: FUTURE } },
    ];
    for (const attack of attacks) {
      drive = attack;
      await expect(syncVault(local.enc, local.data, local.key)).rejects.toThrow(VaultKeyMismatchError);
      expect(drive).toBe(attack);
    }
  });

  it("never adopts password details from an old-format file", async () => {
    const local = await make(NEW, withNote("local"));
    const old = await createVaultEncryption(OLD, local.key);
    // A genuine format 2 file: same key, no additional data.
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      local.key,
      new TextEncoder().encode(JSON.stringify(withNote("remote")))
    );
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
    drive = {
      version: 2,
      kdf: old.kdf,
      keyEncryption: { ...old.keyEncryption, updatedAt: FUTURE },
      vaultEncryption: { algorithm: "AES-256-GCM", iv: b64(iv), ciphertext: b64(new Uint8Array(ciphertext)) },
    };

    const result = await syncVault(local.enc, local.data, local.key);
    expect(ids(result.data)).toEqual(["local", "remote"]);
    await unwrapVaultKey(result.encrypted, NEW);
    await expect(unwrapVaultKey(result.encrypted, OLD)).rejects.toThrow();
    expect(drive!.version).toBe(3);
  });
});

describe("changing the master password", () => {
  it("reaches Drive, locks out the old key and forgets it", async () => {
    const before = await make(OLD, withNote("a"));
    drive = before.enc;
    const after = await changePassword(before, NEW);

    const result = await syncVault(after.enc, after.data, after.key);
    expect(result.data.retiredVaultKeys).toBeUndefined();
    await unwrapVaultKey(drive!, NEW);
    await expect(decryptVaultData(drive!, before.key)).rejects.toThrow();
    const uploaded = await decryptVaultData(drive!, after.key);
    expect(ids(uploaded)).toEqual(["a"]);
    expect(uploaded.retiredVaultKeys).toBeUndefined();
  });

  it("still works after two changes between syncs", async () => {
    const before = await make(OLD, withNote("a"));
    drive = before.enc;
    const between = await changePassword(before, "in between 789");
    const after = await changePassword(between, NEW);
    // Drive may hold either older key, e.g. if a sync was cut short.
    for (const copy of [before.enc, between.enc]) {
      drive = copy;
      await syncVault(after.enc, after.data, after.key);
      await unwrapVaultKey(drive!, NEW);
    }
  });

  it("asks another device for the new password, then merges and adopts it", async () => {
    const phone = await make(OLD, withNote("phone"));
    drive = phone.enc;
    const laptop = await changePassword({ ...phone, data: withNote("laptop") }, NEW);
    await syncVault(laptop.enc, laptop.data, laptop.key);

    await expect(syncVault(phone.enc, phone.data, phone.key)).rejects.toMatchObject({ wrongPassword: false });
    await expect(syncVault(phone.enc, phone.data, phone.key, OLD)).rejects.toMatchObject({ wrongPassword: true });

    const result = await syncVault(phone.enc, phone.data, phone.key, NEW);
    expect(result.passwordChanged).toBe(true);
    expect(ids(result.data)).toEqual(["laptop", "phone"]);
    const key = await unwrapVaultKey(result.encrypted, NEW);
    expect(ids(await decryptVaultData(result.encrypted, key))).toEqual(["laptop", "phone"]);
    await decryptVaultData(result.encrypted, result.vaultKey);
  });

  it("does not go back to a retired key, even if its file claims to be newer", async () => {
    const before = await make(OLD);
    const after = await changePassword(before, NEW);
    drive = await buildEncryptedVault(before.data, before.key, await createVaultEncryption(OLD, before.key, FUTURE));

    const result = await syncVault(after.enc, after.data, after.key);
    await unwrapVaultKey(result.encrypted, NEW);
    await unwrapVaultKey(drive!, NEW);
  });
});
