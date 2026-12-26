import {
  buildEncryptedVault,
  decryptVaultData,
  importVaultKey,
  isAuthenticated,
  unwrapVaultKey,
  type EncryptedVault,
} from "../crypto/vaultCrypto";
import { mergeVaults, sameContents } from "../lib/merge";
import type { VaultData } from "../types/vault";
import { downloadVault, uploadVault } from "./googleDrive";

/** Drive's copy can't be opened with this device's key: its password is needed. */
export class VaultKeyMismatchError extends Error {
  readonly wrongPassword: boolean;

  constructor(wrongPassword: boolean) {
    super(
      wrongPassword
        ? "That password doesn't open the copy in Google Drive."
        : "The copy in Google Drive has a different master password."
    );
    this.wrongPassword = wrongPassword;
  }
}

export interface SyncResult {
  encrypted: EncryptedVault;
  data: VaultData;
  /** The key `encrypted` uses; differs from the input after a password change elsewhere. */
  vaultKey: CryptoKey;
  /** Local data changed because of items pulled from Drive. */
  pulled: boolean;
  /** The master password was changed on another device. */
  passwordChanged: boolean;
}

interface OpenedRemote {
  data: VaultData;
  key: CryptoKey;
  /** Opened only with a key this device has already replaced. */
  retired: boolean;
}

async function openRemote(
  remote: EncryptedVault,
  localData: VaultData,
  vaultKey: CryptoKey,
  remotePassword?: string
): Promise<OpenedRemote> {
  try {
    return { data: await decryptVaultData(remote, vaultKey), key: vaultKey, retired: false };
  } catch {
    // Not this key; try the others.
  }

  for (const retiredKey of localData.retiredVaultKeys ?? []) {
    try {
      const key = await importVaultKey(retiredKey);
      return { data: await decryptVaultData(remote, key), key, retired: true };
    } catch {
      // Not this one either.
    }
  }

  if (!remotePassword) throw new VaultKeyMismatchError(false);
  try {
    const key = await unwrapVaultKey(remote, remotePassword);
    return { data: await decryptVaultData(remote, key), key, retired: false };
  } catch {
    throw new VaultKeyMismatchError(true);
  }
}

/**
 * Two-way sync: download Drive's copy, decrypt it locally, merge
 * item-by-item, then upload the merged ciphertext. Plaintext never
 * leaves the device.
 *
 * Drive's password details are adopted only when they are newer AND
 * authenticated by a key that is still trusted; otherwise anyone able to
 * write the Drive file could lock the user out or bring back an old password.
 */
export async function syncVault(
  localEncrypted: EncryptedVault,
  localData: VaultData,
  vaultKey: CryptoKey,
  remotePassword?: string
): Promise<SyncResult> {
  const remote = await downloadVault();

  if (!remote) {
    const data = withoutRetiredKeys(localData);
    const encrypted = await buildEncryptedVault(data, vaultKey, localEncrypted);
    await uploadVault(encrypted);
    return { encrypted, data, vaultKey, pulled: false, passwordChanged: false };
  }

  const opened = await openRemote(remote, localData, vaultKey, remotePassword);

  const adoptRemote =
    !opened.retired &&
    isAuthenticated(remote) &&
    (remote.keyEncryption.updatedAt ?? "") > (localEncrypted.keyEncryption.updatedAt ?? "");
  const winner = adoptRemote ? remote : localEncrypted;
  const winnerKey = adoptRemote ? opened.key : vaultKey;
  const sameWrap = remote.keyEncryption.wrappedVaultKey === localEncrypted.keyEncryption.wrappedVaultKey;

  // From here on Drive uses the current key, so the retired ones can go.
  const merged = withoutRetiredKeys(mergeVaults(localData, opened.data));
  const encrypted = await buildEncryptedVault(merged, winnerKey, winner);

  if (
    !sameContents(merged, opened.data) ||
    (!adoptRemote && !sameWrap) ||
    !isAuthenticated(remote) ||
    opened.data.retiredVaultKeys
  ) {
    await uploadVault(encrypted);
  }

  return {
    encrypted,
    data: merged,
    vaultKey: winnerKey,
    pulled: !sameContents(merged, localData),
    passwordChanged: adoptRemote && !sameWrap,
  };
}

export function withoutRetiredKeys(data: VaultData): VaultData {
  const copy = { ...data };
  delete copy.retiredVaultKeys;
  return copy;
}
