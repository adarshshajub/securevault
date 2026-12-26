import {
  COLLECTION_KEYS,
  type Tombstone,
  type VaultData,
  type VaultItemBase,
} from "../types/vault";
import type { EncryptedVault, KeyMetadata } from "../crypto/vaultCrypto";

const newer = (a?: string, b?: string) => (a ?? "") >= (b ?? "");

function mergeTombstones(a: Tombstone[], b: Tombstone[]): Tombstone[] {
  const byId = new Map<string, Tombstone>();

  for (const t of [...a, ...b]) {
    const existing = byId.get(t.id);
    if (!existing || newer(t.deletedAt, existing.deletedAt)) {
      byId.set(t.id, t);
    }
  }

  return [...byId.values()];
}

function mergeItems<T extends VaultItemBase>(
  local: T[],
  remote: T[],
  tombstones: Map<string, string>
): T[] {
  const byId = new Map<string, T>();

  for (const item of [...remote, ...local]) {
    const existing = byId.get(item.id);
    // Local wins ties, so iterate remote first.
    if (!existing || newer(item.updatedAt, existing.updatedAt)) {
      byId.set(item.id, item);
    }
  }

  return [...byId.values()].filter((item) => {
    const deletedAt = tombstones.get(item.id);
    // An edit made after the deletion brings the item back.
    return !deletedAt || (item.updatedAt ?? "") > deletedAt;
  });
}

type Collections = Record<string, VaultItemBase[] | undefined>;

/**
 * Every item list in either vault, including kinds that a newer app
 * version added and this one doesn't know, so syncing keeps them.
 */
function collectionKeys(a: VaultData, b: VaultData): string[] {
  const unknown = [a, b].flatMap((v) =>
    Object.entries(v)
      .filter(([key, value]) => key !== "tombstones" && Array.isArray(value))
      .map(([key]) => key)
  );
  return [...new Set<string>([...COLLECTION_KEYS, ...unknown])].sort();
}

/**
 * Merge two decrypted copies of the same vault item-by-item.
 * The most recently updated version of each item wins, and
 * deletions (tombstones) are respected on both sides.
 */
export function mergeVaults(local: VaultData, remote: VaultData): VaultData {
  const tombstones = mergeTombstones(local.tombstones, remote.tombstones);
  const deleted = new Map(tombstones.map((t) => [t.id, t.deletedAt]));

  const merged: VaultData = {
    ...remote,
    ...local,
    createdAt: local.createdAt < remote.createdAt ? local.createdAt : remote.createdAt,
    updatedAt: newer(local.updatedAt, remote.updatedAt) ? local.updatedAt : remote.updatedAt,
    tombstones,
  };

  // Each collection holds a different item type; the merge is generic.
  const [l, r, m] = [local, remote, merged] as unknown as Collections[];
  for (const key of collectionKeys(local, remote)) {
    m[key] = mergeItems(l[key] ?? [], r[key] ?? [], deleted);
  }

  return merged;
}

/** Pick whichever side changed its master password most recently. */
export function newestKeyMetadata(
  local: EncryptedVault,
  remote: EncryptedVault
): KeyMetadata {
  const pick = newer(local.keyEncryption.updatedAt, remote.keyEncryption.updatedAt)
    ? local
    : remote;

  return { kdf: pick.kdf, keyEncryption: pick.keyEncryption };
}

/** True when both vaults hold identical items (ignoring order). */
export function sameContents(a: VaultData, b: VaultData): boolean {
  const keys = collectionKeys(a, b);
  const canon = (v: VaultData) =>
    JSON.stringify(
      [...keys.map((k) => [...((v as unknown as Collections)[k] ?? [])].sort((x, y) => x.id.localeCompare(y.id))),
        [...v.tombstones].sort((x, y) => x.id.localeCompare(y.id))]
    );

  return canon(a) === canon(b);
}
