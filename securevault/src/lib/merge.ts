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

/**
 * Merge two decrypted copies of the same vault item-by-item.
 * The most recently updated version of each item wins, and
 * deletions (tombstones) are respected on both sides.
 */
export function mergeVaults(local: VaultData, remote: VaultData): VaultData {
  const tombstones = mergeTombstones(local.tombstones, remote.tombstones);
  const deleted = new Map(tombstones.map((t) => [t.id, t.deletedAt]));

  const merged: VaultData = {
    ...local,
    createdAt: local.createdAt < remote.createdAt ? local.createdAt : remote.createdAt,
    updatedAt: newer(local.updatedAt, remote.updatedAt) ? local.updatedAt : remote.updatedAt,
    tombstones,
  };

  for (const key of COLLECTION_KEYS) {
    // Each collection holds a different item type; the merge is generic.
    (merged[key] as VaultItemBase[]) = mergeItems<VaultItemBase>(
      local[key],
      remote[key],
      deleted
    );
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
  const canon = (v: VaultData) =>
    JSON.stringify(
      [...COLLECTION_KEYS.map((k) => [...v[k]].sort((x, y) => x.id.localeCompare(y.id))),
        [...v.tombstones].sort((x, y) => x.id.localeCompare(y.id))]
    );

  return canon(a) === canon(b);
}
