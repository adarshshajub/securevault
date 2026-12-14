import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { formatCardNumber, generatePassword, maskNumber } from "./utils";
import { loadEncryptedVault, saveEncryptedVault } from "../storage/vaultStorage";
import type { EncryptedVault } from "../crypto/vaultCrypto";

describe("generatePassword", () => {
  it("has the requested length and every character class", () => {
    for (let i = 0; i < 50; i++) {
      const p = generatePassword(20);
      expect(p).toHaveLength(20);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/\d/);
      expect(p).toMatch(/[^A-Za-z0-9]/);
    }
  });

  it("does not repeat", () => {
    expect(new Set(Array.from({ length: 100 }, () => generatePassword())).size).toBe(100);
  });
});

describe("number formatting", () => {
  it("masks all but the last four digits", () => {
    expect(maskNumber("4111111111111111")).toBe("••••••••••••1111");
  });

  it("groups card numbers in fours", () => {
    expect(formatCardNumber("4111111111111111")).toBe("4111 1111 1111 1111");
  });
});

describe("IndexedDB storage", () => {
  it("saves and loads the encrypted vault", async () => {
    expect(await loadEncryptedVault()).toBeNull();

    const fake = { version: 2, kdf: { salt: "abc" } } as unknown as EncryptedVault;
    await saveEncryptedVault(fake);

    expect(await loadEncryptedVault()).toEqual(fake);
  });
});
