import {
  buildEncryptedVault,
  decryptVaultData,
  type EncryptedVault,
} from "../crypto/vaultCrypto";
import { mergeVaults, newestKeyMetadata, sameContents } from "../lib/merge";
import type { VaultData } from "../types/vault";
import { downloadVault, uploadVault } from "./googleDrive";

export class VaultKeyMismatchError extends Error {
  constructor() {
    super(
      "The vault in Google Drive was created separately and uses a different key, so it can't be merged. " +
        "Use “Restore from Drive” to replace this device's vault, or “Overwrite Drive copy” to replace Drive's."
    );
  }
}

export interface SyncResult {
  encrypted: EncryptedVault;
  data: VaultData;
  /** Local data changed because of items pulled from Drive. */
  pulled: boolean;
  /** The master password was changed on another device. */
  passwordChanged: boolean;
}

/**
 * Two-way sync: download Drive's copy, decrypt it locally with the
 * in-memory Vault Key, merge item-by-item, then upload the merged
 * ciphertext. Plaintext never leaves the device.
 */
export async function syncVault(
  localEncrypted: EncryptedVault,
  localData: VaultData,
  vaultKey: CryptoKey
): Promise<SyncResult> {
  const remote = await downloadVault();

  if (!remote) {
    await uploadVault(localEncrypted);
    return { encrypted: localEncrypted, data: localData, pulled: false, passwordChanged: false };
  }

  let remoteData: VaultData;
  try {
    remoteData = await decryptVaultData(remote, vaultKey);
  } catch {
    throw new VaultKeyMismatchError();
  }

  const merged = mergeVaults(localData, remoteData);
  const keyMetadata = newestKeyMetadata(localEncrypted, remote);
  const passwordChanged =
    keyMetadata.keyEncryption.wrappedVaultKey !== localEncrypted.keyEncryption.wrappedVaultKey;
  const remoteKeyOutdated =
    keyMetadata.keyEncryption.wrappedVaultKey !== remote.keyEncryption.wrappedVaultKey;

  const encrypted = await buildEncryptedVault(merged, vaultKey, keyMetadata);

  if (!sameContents(merged, remoteData) || remoteKeyOutdated) {
    await uploadVault(encrypted);
  }

  return {
    encrypted,
    data: merged,
    pulled: !sameContents(merged, localData),
    passwordChanged,
  };
}
