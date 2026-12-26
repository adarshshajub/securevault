import { describe, expect, it } from "vitest";
import { mergeVaults, newestKeyMetadata, sameContents } from "./merge";
import { createEmptyVault, normalizeVault, type SecureNote, type VaultData } from "../types/vault";
import type { EncryptedVault } from "../crypto/vaultCrypto";

const note = (id: string, content: string, updatedAt: string): SecureNote => ({
  id,
  title: id,
  content,
  updatedAt,
});

const vault = (patch: Partial<VaultData>): VaultData => ({ ...createEmptyVault(), ...patch });

describe("mergeVaults", () => {
  it("keeps items that exist on only one side", () => {
    const merged = mergeVaults(
      vault({ secureNotes: [note("a", "laptop", "2026-01-01")] }),
      vault({ secureNotes: [note("b", "phone", "2026-01-01")] })
    );
    expect(merged.secureNotes.map((n) => n.id).sort()).toEqual(["a", "b"]);
  });

  it("takes the most recently edited version of an item", () => {
    const merged = mergeVaults(
      vault({ secureNotes: [note("a", "old", "2026-01-01")] }),
      vault({ secureNotes: [note("a", "new", "2026-01-02")] })
    );
    expect(merged.secureNotes[0].content).toBe("new");
  });

  it("respects deletions from the other device", () => {
    const merged = mergeVaults(
      vault({ secureNotes: [note("a", "x", "2026-01-01")] }),
      vault({ tombstones: [{ id: "a", deletedAt: "2026-01-05" }] })
    );
    expect(merged.secureNotes).toHaveLength(0);
    expect(merged.tombstones).toHaveLength(1);
  });

  it("keeps an item edited after it was deleted elsewhere", () => {
    const merged = mergeVaults(
      vault({ secureNotes: [note("a", "edited later", "2026-01-09")] }),
      vault({ tombstones: [{ id: "a", deletedAt: "2026-01-05" }] })
    );
    expect(merged.secureNotes[0].content).toBe("edited later");
  });

  it("keeps kinds of entry that only a newer app version knows", () => {
    const newerVersion = normalizeVault({
      ...createEmptyVault(),
      policies: [note("p1", "insurance", "2026-01-01"), note("p2", "deleted", "2026-01-01")],
    } as Partial<VaultData>);
    const older = vault({ tombstones: [{ id: "p2", deletedAt: "2026-01-05" }] });

    for (const merged of [mergeVaults(older, newerVersion), mergeVaults(newerVersion, older)]) {
      const { policies } = merged as unknown as { policies: SecureNote[] };
      expect(policies.map((p) => p.id)).toEqual(["p1"]);
      expect(sameContents(merged, older)).toBe(false);
    }
  });

  it("is order-independent in content", () => {
    const a = vault({ secureNotes: [note("a", "1", "2026-01-01"), note("b", "2", "2026-01-03")] });
    const b = vault({ secureNotes: [note("b", "3", "2026-01-02"), note("c", "4", "2026-01-01")] });
    expect(sameContents(mergeVaults(a, b), mergeVaults(b, a))).toBe(true);
  });
});

describe("newestKeyMetadata", () => {
  const enc = (updatedAt: string, wrapped: string) =>
    ({ kdf: {}, keyEncryption: { updatedAt, wrappedVaultKey: wrapped } }) as unknown as EncryptedVault;

  it("adopts a password change made on the other device", () => {
    const meta = newestKeyMetadata(enc("2026-01-01", "old"), enc("2026-03-01", "new"));
    expect(meta.keyEncryption.wrappedVaultKey).toBe("new");
  });
});
