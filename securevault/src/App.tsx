import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";

import {
  buildEncryptedVault,
  createVaultEncryption,
  decryptVaultData,
  exportVaultKey,
  generateVaultKey,
  isAuthenticated,
  openVaultFile,
  unwrapVaultKey,
  type EncryptedVault,
} from "./crypto/vaultCrypto";
import { loadEncryptedVault, saveEncryptedVault } from "./storage/vaultStorage";
import { createEmptyVault, type Card, type CollectionKey, type Emi, type Loan, type Payment, type VaultData } from "./types/vault";
import { loadSettings, saveSettings, type Settings } from "./lib/settings";
import { SessionLock } from "./lib/sessionLock";
import { encryptedBackupFile, newPasswordProblem, readEncryptedBackup } from "./lib/utils";
import { onAppBackground } from "./platform";
import { saveTextFile } from "./platform/files";
import { mergeVaults } from "./lib/merge";
import {
  connectDrive,
  disconnectDrive,
  downloadVault,
  driveConfigured,
  isDriveConnected,
  uploadVault,
} from "./sync/googleDrive";
import { syncVault, VaultKeyMismatchError, withoutRetiredKeys } from "./sync/syncVault";

import { AuthScreen } from "./components/AuthScreen";
import { Dashboard } from "./components/Dashboard";
import { ItemSection } from "./components/ItemSection";
import { PasswordPrompt } from "./components/PasswordPrompt";
import { SecurityView } from "./components/SecurityView";
import { SECTIONS, type AnyItem, type SectionKey } from "./components/sections";
import { CardDetails, EmiDetails, EmiSummary, LoanDetails, LoanSummary } from "./components/Trackers";
import { emiStatus, loanStatus } from "./lib/money";
import { withBillPaid, withBillUnpaid } from "./lib/cardBills";

type Page = "dashboard" | SectionKey | "security";

interface NavItem {
  page: Page;
  icon: string;
  label: string;
  short: string;
}

/** Always visible, including on the phone's bottom bar. */
const PRIMARY_NAV: NavItem[] = [
  { page: "dashboard", icon: "🏠", label: "Dashboard", short: "Home" },
  { page: "cards", icon: "💳", label: "Cards", short: "Cards" },
  { page: "emis", icon: "📅", label: "EMIs", short: "EMIs" },
  { page: "loans", icon: "🤝", label: "Money Lent", short: "Lent" },
];

/** Behind "More" on phones. */
const SECONDARY_NAV: NavItem[] = [
  { page: "bankAccounts", icon: "🏦", label: "Bank Accounts", short: "Banks" },
  { page: "credentials", icon: "🔑", label: "Banking Logins", short: "Logins" },
  { page: "secureNotes", icon: "📝", label: "Secure Notes", short: "Notes" },
  { page: "security", icon: "⚙️", label: "Security", short: "Security" },
];

const NAV = [...PRIMARY_NAV, ...SECONDARY_NAV];

/** Events that count as "the user is still here" for auto-lock. */
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "wheel"];

const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

function requestPersistentStorage() {
  // Asks the browser not to evict the vault (important on iOS/Android).
  navigator.storage?.persist?.().catch(() => undefined);
}

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [encrypted, setEncrypted] = useState<EncryptedVault | null>(null);
  const [vault, setVault] = useState<VaultData | null>(null);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const [page, setPage] = useState<Page>("dashboard");
  const [moreOpen, setMoreOpen] = useState(false);
  /** Signed in during setup, but that Google account has no vault yet. */
  const [newGoogleAccount, setNewGoogleAccount] = useState(false);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [driveConnected, setDriveConnected] = useState(false);
  /** Drive's copy has another master password; ask for it. */
  const [askRemotePassword, setAskRemotePassword] = useState(false);

  /** A copy from Drive or a file, waiting for its password before it is used. */
  const [replacement, setReplacement] = useState<{ vault: EncryptedVault; from: "drive" | "backup" } | null>(null);

  // Refs mirror the latest state for async work (sync, timers).
  const encryptedRef = useRef<EncryptedVault | null>(null);
  const vaultRef = useRef<VaultData | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);
  const settingsRef = useRef(settings);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const syncInFlight = useRef(false);
  const [sessionLock] = useState(() => new SessionLock(Date.now()));
  /** Goes up at every lock, so work that was in progress can't unlock again. */
  const lockEpoch = useRef(0);
  /** The last queued change to the stored vault; see `exclusive`. */
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());
  /** Lets runSync queue a follow-up sync without a circular dependency. */
  const scheduleSyncRef = useRef<() => void>(() => undefined);

  const commit = useCallback(
    (enc: EncryptedVault | null, data: VaultData | null, key: CryptoKey | null) => {
      encryptedRef.current = enc;
      vaultRef.current = data;
      keyRef.current = key;
      setEncrypted(enc);
      setVault(data);
      setVaultKey(key);
    },
    []
  );

  /**
   * Run changes to the stored vault one at a time, so none is based on (or
   * overwrites) a half-finished other one. Never wait for the network inside.
   */
  const exclusive = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const run = writeQueue.current.then(work);
    writeQueue.current = run.catch(() => undefined);
    return run;
  }, []);

  const notify = useCallback((message: string) => {
    setNotice(message);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    saveSettings(next);
    setSettings(next);
  }, []);

  /* ---------------- Load ---------------- */

  useEffect(() => {
    loadEncryptedVault()
      .then((existing) => {
        encryptedRef.current = existing;
        setEncrypted(existing);
      })
      .catch((err) => {
        console.error(err);
        setError("Unable to open this browser's storage. Private browsing may block it.");
      })
      .finally(() => setLoaded(true));
  }, []);

  /* ---------------- Locking ---------------- */

  const lockVault = useCallback(() => {
    lockEpoch.current++;
    // Nothing to close, but an unlock in progress is now cancelled.
    if (!keyRef.current) return;
    clearTimeout(syncTimer.current);
    commit(encryptedRef.current, null, null);
    setPage("dashboard");
    setMoreOpen(false);
    setAskRemotePassword(false);
    setReplacement(null);
    setError("");
  }, [commit]);

  const idleMs = settings.autoLockMinutes * 60_000;
  const unlocked = vaultKey !== null;

  // Leaving the app. Also active while locked, to cancel an unlock in progress.
  useEffect(() => {
    const onHidden = () => {
      if (sessionLock.hidden(Date.now())) lockVault();
    };
    const onReturn = () => {
      if (sessionLock.activity(Date.now(), idleMs)) lockVault();
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? onHidden() : onReturn());

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHidden);
    window.addEventListener("focus", onReturn);

    // Android: the native pause event (switching apps, screen off).
    let removeBackground: () => void = () => undefined;
    let disposed = false;
    onAppBackground(onHidden, onReturn).then((remove) => {
      if (disposed) remove();
      else removeBackground = remove;
    });

    return () => {
      disposed = true;
      removeBackground();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHidden);
      window.removeEventListener("focus", onReturn);
    };
  }, [sessionLock, idleMs, lockVault]);

  useEffect(() => {
    if (unlocked) sessionLock.start(Date.now());
  }, [unlocked, sessionLock]);

  // Inactivity.
  useEffect(() => {
    if (!unlocked) return;

    // Activity after the deadline (say, waking the laptop) locks too.
    const onActivity = () => {
      if (sessionLock.activity(Date.now(), idleMs)) lockVault();
    };
    const timer = setInterval(() => {
      if (sessionLock.expired(Date.now(), idleMs)) lockVault();
    }, 5_000);

    // Capture phase: lock before the click or key reaches the vault.
    const options = { passive: true, capture: true };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, options));
    return () => {
      clearInterval(timer);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity, options));
    };
  }, [unlocked, sessionLock, idleMs, lockVault]);

  const pauseHiddenLock = useCallback(
    (ms = 120_000) => sessionLock.pauseHidden(Date.now(), ms),
    [sessionLock]
  );

  function beforeFilePicker(input: HTMLInputElement | null) {
    pauseHiddenLock();
    input?.addEventListener("cancel", () => pauseHiddenLock(2_000), { once: true });
  }

  /* ---------------- Google Drive sync ---------------- */

  const runSync = useCallback(
    async (manual: boolean, remotePassword?: string) => {
      const enc = encryptedRef.current;
      const data = vaultRef.current;
      const key = keyRef.current;
      if (!enc || !data || !key || syncInFlight.current) return;
      if (!isDriveConnected()) {
        setDriveConnected(false);
        if (manual) setError("Please sign in with Google again to continue syncing.");
        return;
      }

      const epoch = lockEpoch.current;
      let resync = false;
      syncInFlight.current = true;
      setSyncing(true);
      try {
        const result = await syncVault(enc, data, key, remotePassword);

        const applied = await exclusive(async () => {
          const now = encryptedRef.current;
          // The password was changed, or another vault or a locked-in edit
          // replaced ours, while we were syncing: this result is out of date.
          if (
            now?.keyEncryption.wrappedVaultKey !== enc.keyEncryption.wrappedVaultKey ||
            (lockEpoch.current !== epoch && now !== enc)
          ) {
            return false;
          }

          let finalData = result.data;
          let finalEnc = result.encrypted;
          // The user edited while we were syncing: fold those edits in.
          const latest = vaultRef.current;
          if (latest !== null && latest !== data) {
            finalData = withoutRetiredKeys(mergeVaults(latest, result.data));
            finalEnc = await buildEncryptedVault(finalData, result.vaultKey, result.encrypted);
            resync = true;
          }

          await saveEncryptedVault(finalEnc);
          // If the vault was locked during sync, keep it locked.
          if (keyRef.current) commit(finalEnc, finalData, result.vaultKey);
          else commit(finalEnc, null, null);
          return true;
        });

        if (!applied) {
          resync = true;
          if (manual) notify("Your vault changed during the sync. Sync again to finish.");
          return;
        }

        setAskRemotePassword(false);
        updateSettings({ lastDriveSync: new Date().toISOString() });

        if (result.passwordChanged) {
          notify("Synced. Your master password was changed on another device — use the new one next time.");
        } else if (manual || result.pulled) {
          notify(result.pulled ? "Synced — changes from your other device were added." : "Synced with Google Drive.");
        }
      } catch (err) {
        console.error(err);
        if (!isDriveConnected()) setDriveConnected(false);
        if (err instanceof VaultKeyMismatchError) {
          if (keyRef.current) setAskRemotePassword(true);
          if (err.wrongPassword) setError(err.message);
        } else {
          setError(errorMessage(err, "Sync with Google Drive failed."));
        }
      } finally {
        syncInFlight.current = false;
        setSyncing(false);
        if (resync) scheduleSyncRef.current();
      }
    },
    [commit, exclusive, notify, updateSettings]
  );

  const scheduleSync = useCallback(() => {
    if (!settingsRef.current.driveAutoSync || !isDriveConnected()) return;
    clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => runSync(false), 1500);
  }, [runSync]);

  // runSync needs to reschedule itself; a ref breaks the cycle.
  useEffect(() => {
    scheduleSyncRef.current = scheduleSync;
  }, [scheduleSync]);

  async function signIn() {
    await connectDrive();
    setDriveConnected(true);
    // First time on this device: signing in is all it takes to stay in sync.
    if (!settingsRef.current.lastDriveSync) updateSettings({ driveAutoSync: true });
  }

  async function handleDriveConnect() {
    setError("");
    pauseHiddenLock();
    try {
      await signIn();
      await runSync(true);
    } catch (err) {
      setError(errorMessage(err, "Could not sign in with Google."));
    } finally {
      pauseHiddenLock(2_000);
    }
  }

  function handleDriveDisconnect() {
    disconnectDrive();
    setDriveConnected(false);
    notify("Signed out of Google. Your vault is still on this device.");
  }

  async function handleDriveOverwrite() {
    const enc = encryptedRef.current;
    if (!enc || syncInFlight.current) return;
    if (!window.confirm("Replace the vault in Google Drive with this device's vault? Anything only in Drive will be lost.")) return;
    syncInFlight.current = true;
    setSyncing(true);
    try {
      await uploadVault(enc);
      updateSettings({ lastDriveSync: new Date().toISOString() });
      notify("Google Drive now holds this device's vault.");
      setAskRemotePassword(false);
    } catch (err) {
      setError(errorMessage(err, "Upload failed."));
    } finally {
      syncInFlight.current = false;
      setSyncing(false);
    }
  }

  /**
   * Replace this device's vault with the waiting copy, but only after its
   * password opens it: a damaged or tampered copy must not destroy a good vault.
   */
  async function openReplacement(password: string) {
    if (!replacement) return;
    const epoch = lockEpoch.current;
    setError("");
    setBusy(true);
    try {
      let opened: Awaited<ReturnType<typeof openVaultFile>>;
      try {
        opened = await openVaultFile(replacement.vault, password);
      } catch {
        setError(
          "That password doesn't open this copy, or the copy is damaged." +
            (encryptedRef.current ? " This device's vault has not been changed." : "")
        );
        return;
      }

      const { encrypted: next, data, key } = opened;
      const replaced = await exclusive(async () => {
        // Hidden or locked meanwhile: leave everything as it was.
        if (lockEpoch.current !== epoch) return false;
        await saveEncryptedVault(next);
        const hidden = lockEpoch.current !== epoch;
        // Counts as a lock, so a sync of the old vault can't write it back.
        lockVault();
        if (hidden) commit(next, null, null);
        else commit(next, data, key);
        return true;
      });
      if (!replaced) return;

      setReplacement(null);
      requestPersistentStorage();
      notify(replacement.from === "drive" ? "Vault restored from Google Drive." : "Backup imported.");
      scheduleSync();
    } catch (err) {
      setError(errorMessage(err, "Could not save the vault on this device."));
    } finally {
      setBusy(false);
    }
  }

  /** Fetch Drive's copy to replace this device's vault, once its password is given. */
  async function restoreFromDrive(confirmFirst: boolean) {
    setError("");
    if (
      confirmFirst &&
      !window.confirm("Replace this device's vault with the copy in Google Drive? Anything only on this device will be lost.")
    ) {
      return;
    }

    setBusy(true);
    pauseHiddenLock();
    try {
      await signIn();
      const remote = await downloadVault();
      if (!remote) {
        if (encryptedRef.current) setError("There is no SecureVault data in this Google account yet.");
        else setNewGoogleAccount(true);
        return;
      }
      setAskRemotePassword(false);
      setReplacement({ vault: remote, from: "drive" });
    } catch (err) {
      setError(errorMessage(err, "Could not restore from Google Drive."));
    } finally {
      setBusy(false);
      pauseHiddenLock(2_000);
    }
  }

  /* ---------------- Vault lifecycle ---------------- */

  async function createVault(password: string, confirm: string) {
    setError("");
    const problem = newPasswordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }

    const epoch = lockEpoch.current;
    setBusy(true);
    try {
      const data = createEmptyVault();
      const key = await generateVaultKey();
      const meta = await createVaultEncryption(password, key);
      const enc = await buildEncryptedVault(data, key, meta);
      await exclusive(() => saveEncryptedVault(enc));
      requestPersistentStorage();
      // The app was hidden meanwhile: the vault exists, but stays locked.
      if (lockEpoch.current !== epoch) {
        commit(enc, null, null);
        return;
      }
      commit(enc, data, key);
      // Only when they signed in here and that account was empty.
      if (newGoogleAccount && isDriveConnected()) setTimeout(() => runSync(false), 0);
    } catch (err) {
      console.error(err);
      setError("Unable to create the vault.");
    } finally {
      setBusy(false);
    }
  }

  async function unlockVault(password: string) {
    const enc = encryptedRef.current;
    if (!enc || !password) return;
    const epoch = lockEpoch.current;
    setError("");
    setBusy(true);

    let key: CryptoKey;
    try {
      key = await unwrapVaultKey(enc, password);
    } catch {
      setError("Incorrect master password.");
      setBusy(false);
      return;
    }

    try {
      const data = await decryptVaultData(enc, key);
      const current = isAuthenticated(enc) ? enc : await upgradeVault(enc, data, key);
      // Hidden or replaced while the password was being checked: stay locked.
      if (lockEpoch.current !== epoch) return;
      commit(current, data, key);
      requestPersistentStorage();
      if (settingsRef.current.driveAutoSync && isDriveConnected()) {
        setTimeout(() => runSync(false), 0);
      }
    } catch (err) {
      console.error(err);
      setError("The vault data is damaged or from an unsupported version.");
    } finally {
      setBusy(false);
    }
  }

  /** Save a vault from an older app version in the current format. */
  function upgradeVault(enc: EncryptedVault, data: VaultData, key: CryptoKey): Promise<EncryptedVault> {
    return exclusive(async () => {
      if (encryptedRef.current !== enc) return enc;
      const upgraded = await buildEncryptedVault(data, key, enc);
      await saveEncryptedVault(upgraded);
      encryptedRef.current = upgraded;
      setEncrypted(upgraded);
      return upgraded;
    });
  }

  /** Change, encrypt, store and (optionally) sync the vault. */
  function persist(change: (current: VaultData) => VaultData): Promise<void> {
    const epoch = lockEpoch.current;
    return exclusive(async () => {
      const key = keyRef.current;
      const enc = encryptedRef.current;
      const current = vaultRef.current;
      if (!key || !enc || !current || lockEpoch.current !== epoch) throw new Error("Vault is locked.");

      const data = change(current);
      const next = await buildEncryptedVault(data, key, enc);
      await saveEncryptedVault(next);
      // Locked while saving: keep the change, but stay locked.
      if (lockEpoch.current !== epoch) {
        commit(next, null, null);
        return;
      }
      commit(next, data, key);
      scheduleSync();
    });
  }

  async function saveItem(
    collection: CollectionKey,
    item: Record<string, string> & { id: string },
    message: string
  ) {
    const now = new Date().toISOString();
    const stamped = { ...item, updatedAt: now };

    setBusy(true);
    try {
      await persist((current) => {
        const list = current[collection] as unknown as Record<string, string>[];
        const exists = list.some((i) => i.id === item.id);
        const updated = exists ? list.map((i) => (i.id === item.id ? stamped : i)) : [...list, stamped];
        return { ...current, [collection]: updated, updatedAt: now };
      });
      notify(message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(collection: CollectionKey, id: string, message: string) {
    const now = new Date().toISOString();
    const withoutItem = (current: VaultData): VaultData => {
      // Deleting an EMI or loan also deletes the payments recorded on it.
      const removed = new Set([id, ...current.payments.filter((p) => p.parentId === id).map((p) => p.id)]);
      const next: VaultData = {
        ...current,
        [collection]: (current[collection] as { id: string }[]).filter((i) => i.id !== id),
        tombstones: [
          ...current.tombstones.filter((t) => !removed.has(t.id)),
          ...[...removed].map((r) => ({ id: r, deletedAt: now })),
        ],
        updatedAt: now,
      };
      next.payments = next.payments.filter((p) => !removed.has(p.id));
      return next;
    };

    setBusy(true);
    try {
      await persist(withoutItem);
      notify(message);
    } catch (err) {
      setError(errorMessage(err, "Unable to delete."));
    } finally {
      setBusy(false);
    }
  }

  async function updateBill(change: (current: VaultData, now: string) => VaultData, message: string) {
    setBusy(true);
    try {
      await persist((current) => change(current, new Date().toISOString()));
      notify(message);
    } catch (err) {
      setError(errorMessage(err, "Could not save. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(current: string, next: string, confirm: string): Promise<boolean> {
    setError("");
    const problem = newPasswordProblem(next, confirm);
    if (problem) {
      setError(problem);
      return false;
    }

    const epoch = lockEpoch.current;
    setBusy(true);
    try {
      return await exclusive(async () => {
        const enc = encryptedRef.current;
        const key = keyRef.current;
        const data = vaultRef.current;
        if (!enc || !key || !data || lockEpoch.current !== epoch) return false;

        try {
          await unwrapVaultKey(enc, current);
        } catch {
          setError("The current password is incorrect.");
          return false;
        }

        // A new Vault Key, so an old backup plus the old password can't open
        // anything saved from now on. Drive's copy uses an older key until the
        // next sync, so remember the ones it might have.
        const newKey = await generateVaultKey();
        const newData = { ...data, retiredVaultKeys: [...(data.retiredVaultKeys ?? []), await exportVaultKey(key)] };
        const meta = await createVaultEncryption(next, newKey, enc.keyEncryption.updatedAt);
        const updated = await buildEncryptedVault(newData, newKey, meta);
        await saveEncryptedVault(updated);
        // Locked meanwhile: the new password is set, but stay locked.
        if (lockEpoch.current !== epoch) commit(updated, null, null);
        else commit(updated, newData, newKey);
        scheduleSync();
        notify("Master password changed.");
        return true;
      });
    } catch (err) {
      console.error(err);
      setError("Unable to change the master password.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function importBackup(file: File) {
    setError("");
    pauseHiddenLock(2_000);
    try {
      const backup = await readEncryptedBackup(file);
      if (
        encryptedRef.current &&
        !window.confirm("Replace this device's vault with the backup file? The current vault on this device will be overwritten.")
      ) {
        return;
      }
      setAskRemotePassword(false);
      setReplacement({ vault: backup, from: "backup" });
    } catch (err) {
      setError(errorMessage(err, "Could not import that file."));
    }
  }

  async function exportBackup() {
    if (!encryptedRef.current) return;
    const file = encryptedBackupFile(encryptedRef.current);
    // The save dialog / share sheet may hide the app briefly.
    pauseHiddenLock();
    try {
      const where = await saveTextFile(file.name, file.contents);
      if (where) notify(`${where}.`);
    } catch (err) {
      setError(errorMessage(err, "Could not save the backup."));
    } finally {
      pauseHiddenLock(2_000);
    }
  }

  /* ---------------- Render ---------------- */

  const banners = (
    <>
      {notice && (
        <div className="notice-banner" role="status">
          {notice}
        </div>
      )}
    </>
  );

  if (!loaded) {
    return <main className="auth-container" aria-busy="true" />;
  }

  const replacementPrompt = replacement && (
    <PasswordPrompt
      title={replacement.from === "drive" ? "Open the copy from Google Drive" : "Open the backup"}
      message={
        (replacement.from === "drive"
          ? "Enter the master password you use on your other device."
          : "Enter the master password the backup was made with.") +
        (encrypted ? " This device's vault is replaced only if the password opens the copy." : "")
      }
      submitLabel={encrypted ? "Replace this device's vault" : "Open"}
      busyLabel="Opening…"
      cancelLabel="Cancel"
      busy={busy}
      onSubmit={openReplacement}
      onCancel={() => {
        setReplacement(null);
        setError("");
      }}
    />
  );

  // First use of this device: nothing is stored until the copy opens.
  if (replacementPrompt && !encrypted) {
    return (
      <>
        {banners}
        <main className="auth-container">
          <div>
            {replacementPrompt}
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
          </div>
        </main>
      </>
    );
  }

  if (!vault || !vaultKey) {
    return (
      <>
        {banners}
        <AuthScreen
          key={encrypted ? "unlock" : "setup"}
          mode={encrypted ? "unlock" : "setup"}
          busy={busy}
          error={error}
          driveAvailable={driveConfigured}
          onCreate={createVault}
          onUnlock={unlockVault}
          onImportFile={importBackup}
          newGoogleAccount={newGoogleAccount}
          onRestoreFromDrive={() => restoreFromDrive(false)}
          beforeFilePicker={beforeFilePicker}
        />
      </>
    );
  }

  const current = NAV.find((n) => n.page === page)!;
  const connected = driveConnected && isDriveConnected();

  const navButton = (item: NavItem) => {
    const count = item.page !== "dashboard" && item.page !== "security" ? vault[item.page].length : null;
    return (
      <button
        key={item.page}
        className={page === item.page ? "nav-item active" : "nav-item"}
        aria-current={page === item.page ? "page" : undefined}
        aria-label={count !== null ? `${item.label} (${count})` : item.label}
        onClick={() => {
          setPage(item.page);
          setMoreOpen(false);
          setError("");
        }}
      >
        <span className="nav-icon">{item.icon}</span>
        <span className="nav-label">{item.label}</span>
        <span className="nav-short">{item.short}</span>
        {count !== null && <span className="nav-count">{count}</span>}
      </button>
    );
  };

  const tracker = {
    payments: vault.payments,
    busy,
    onAddPayment: (payment: Payment) =>
      saveItem("payments", payment as unknown as Record<string, string> & { id: string }, "Payment recorded."),
    onRemovePayment: (id: string) => deleteItem("payments", id, "Payment removed."),
  };

  /** Payment tracking added to the Cards, EMI and Money Lent pages. */
  const trackerProps = (key: SectionKey) => {
    if (key === "cards") {
      return {
        renderDetails: (i: AnyItem) => (
          <CardDetails
            card={i as Card}
            payments={vault.payments}
            busy={busy}
            onPaid={(id, month) => updateBill((v, now) => withBillPaid(v, id, month, now), "Bill marked as paid.")}
            onUndo={(id) => updateBill((v, now) => withBillUnpaid(v, id, now), "Payment removed.")}
          />
        ),
      };
    }
    if (key === "emis") {
      // Soonest due first, finished ones last.
      const order = (i: AnyItem) => emiStatus(i as Emi, vault.payments).next?.dueDate ?? "9999";
      return {
        summary: <EmiSummary emis={vault.emis} payments={vault.payments} />,
        renderDetails: (i: AnyItem) => <EmiDetails emi={i as Emi} {...tracker} />,
        compare: (a: AnyItem, b: AnyItem) => order(a).localeCompare(order(b)),
      };
    }
    if (key === "loans") {
      const order = (i: AnyItem) =>
        loanStatus(i as Loan, vault.payments).settled ? "9999" : (i as Loan).dueDate || "9998";
      return {
        summary: <LoanSummary loans={vault.loans} payments={vault.payments} />,
        renderDetails: (i: AnyItem) => <LoanDetails loan={i as Loan} {...tracker} />,
        compare: (a: AnyItem, b: AnyItem) => order(a).localeCompare(order(b)),
      };
    }
    return {};
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          🔐 <span>SecureVault</span>
        </div>

        <nav aria-label="Main">
          {PRIMARY_NAV.map(navButton)}
          <button
            className={moreOpen || SECONDARY_NAV.some((n) => n.page === page) ? "nav-item nav-more active" : "nav-item nav-more"}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
          >
            <span className="nav-icon">☰</span>
            <span className="nav-short">More</span>
          </button>
          <div className={moreOpen ? "nav-secondary open" : "nav-secondary"}>{SECONDARY_NAV.map(navButton)}</div>
        </nav>

        <button className="lock-button" onClick={lockVault}>
          🔒 Lock Vault
        </button>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{current.label}</h1>
            <p>
              Stored on this device, encrypted.
            </p>
          </div>
          <div className="topbar-actions">
            {driveConfigured && (
              <button
                className="lock-small"
                disabled={syncing}
                onClick={connected ? () => runSync(true) : handleDriveConnect}
              >
                {syncing ? "☁️ Syncing…" : connected ? "☁️ Sync now" : "☁️ Sign in to sync"}
              </button>
            )}
            <button className="lock-small" onClick={lockVault}>
              🔒 Lock
            </button>
          </div>
        </header>

        {banners}
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button className="icon-button" aria-label="Dismiss" onClick={() => setError("")}>
              ✕
            </button>
          </div>
        )}

        {replacementPrompt}

        {askRemotePassword && !replacement && (
          <PasswordPrompt
            title="Enter the other device's master password"
            message={
              "The copy in Google Drive has a different master password, usually because you changed it on another " +
              "device. Enter that password to combine it with this device's vault. If you didn't change it, choose Not now."
            }
            submitLabel="Sync"
            busyLabel="Syncing…"
            cancelLabel="Not now"
            busy={syncing}
            onSubmit={(password) => {
              setError("");
              void runSync(true, password);
            }}
            onCancel={() => setAskRemotePassword(false)}
          />
        )}

        {page === "dashboard" && <Dashboard vault={vault} onOpen={setPage} />}

        {SECTIONS.filter((s) => s.key === page).map((section) => (
          <ItemSection
            key={section.key}
            section={section}
            items={vault[section.key]}
            busy={busy}
            clipboardClearSeconds={settings.clipboardClearSeconds}
            onSave={(item) => saveItem(section.key, item, `${section.singular} saved.`)}
            onDelete={(id) => deleteItem(section.key, id, `${section.singular} deleted.`)}
            notify={notify}
            {...trackerProps(section.key)}
          />
        ))}

        {page === "security" && (
          <SecurityView
            settings={settings}
            busy={busy}
            driveConfigured={driveConfigured}
            driveConnected={connected}
            syncing={syncing}
            onSettings={updateSettings}
            onChangePassword={changePassword}
            onExport={exportBackup}
            onImportFile={importBackup}
            beforeFilePicker={beforeFilePicker}
            onDriveConnect={handleDriveConnect}
            onDriveDisconnect={handleDriveDisconnect}
            onDriveSync={() => runSync(true)}
            onDriveOverwrite={handleDriveOverwrite}
            onDriveRestore={() => restoreFromDrive(true)}
            onLock={lockVault}
          />
        )}
      </main>
    </div>
  );
}
