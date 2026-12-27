import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { formatCardNumber, generatePassword, maskNumber, newPasswordProblem } from "./utils";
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

describe("newPasswordProblem", () => {
  it("accepts passphrases and mixed passwords", () => {
    for (const p of ["correct horse battery staple", "river-lamp-orbit-tin", "correcthorsebatterystaple", "vT9#kq2LmX4!zR"]) expect(newPasswordProblem(p, p)).toBeNull();
  });

  it("accepts passwords from a generator", () => {
    for (let i = 0; i < 100; i++) {
      const p = generatePassword(20);
      expect(newPasswordProblem(p, p), p).toBeNull();
    }
  });

  it("rejects names and places it has no list of", () => {
    for (const p of [
      "Priyasharma1",
      "Priya@Sharma#1",
      "PriyaSharmaPunjab",
      "Bangalore-Mumbai",
      "B@ngal0re-Mumb@i",
      "Ludhiana-Punjab-7",
      "Tr1cky-Enough",
      "hello hello hello hello",
    ]) {
      expect(newPasswordProblem(p, p), p).not.toBeNull();
    }
  });

  it("rejects short, simple, repetitive or mismatched ones", () => {
    for (const p of ["Sh0rt!", "password1234", "Password1234", "P@ssw0rd@2026", "Welcome@12345", "Qwerty123456!", "aaaaaaaaaaaaaaaaaaaa"]) expect(newPasswordProblem(p, p)).not.toBeNull();
    expect(newPasswordProblem("correct horse battery staple", "other")).toBe("Passwords do not match.");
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
