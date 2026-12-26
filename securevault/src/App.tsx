import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";

import {
  buildEncryptedVault,
  createVaultEncryption,
  decryptVaultData,
  generateVaultKey,
  unwrapVaultKey,
  type EncryptedVault,
} from "./crypto/vaultCrypto";
import { loadEncryptedVault, saveEncryptedVault } from "./storage/vaultStorage";
import { createEmptyVault, type CollectionKey, type Emi, type Loan, type Payment, type VaultData } from "./types/vault";
import { loadSettings, saveSettings, type Settings } from "./lib/settings";
import { encryptedBackupFile, readEncryptedBackup } from "./lib/utils";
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
import { syncVault } from "./sync/syncVault";

import { AuthScreen } from "./components/AuthScreen";
import { Dashboard } from "./components/Dashboard";
import { ItemSection } from "./components/ItemSection";
import { SecurityView } from "./components/SecurityView";
import { SECTIONS, type AnyItem, type SectionKey } from "./components/sections";
import { EmiDetails, EmiSummary, LoanDetails, LoanSummary } from "./components/Trackers";
import { emiStatus, loanStatus } from "./lib/money";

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

const MIN_PASSWORD_LENGTH = 12;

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

  // Refs mirror the latest state for async work (sync, timers).
  const encryptedRef = useRef<EncryptedVault | null>(null);
  const vaultRef = useRef<VaultData | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);
  const settingsRef = useRef(settings);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const syncInFlight = useRef(false);
  /** While a Google popup or file picker is open, hiding the page must not lock. */
  const hiddenLockPausedUntil = useRef(0);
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
    clearTimeout(syncTimer.current);
    commit(encryptedRef.current, null, null);
    setPage("dashboard");
    setMoreOpen(false);
    setError("");
  }, [commit]);

  useEffect(() => {
    if (!vaultKey) return;

    let lastActivity = Date.now();
    const onActivity = () => {
      lastActivity = Date.now();
    };

    // Checking a timestamp (rather than one long setTimeout) still
    // locks correctly after the laptop sleeps or the tab is throttled.
    const timer = setInterval(() => {
      if (Date.now() - lastActivity >= settings.autoLockMinutes * 60_000) lockVault();
    }, 5_000);

    const onVisibility = () => {
      if (document.visibilityState === "hidden" && Date.now() > hiddenLockPausedUntil.current) {
        lockVault();
      }
    };
    const onPageHide = () => {
      if (Date.now() > hiddenLockPausedUntil.current) lockVault();
    };

    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    // Android: the native pause event (switching apps, screen off).
    let removeBackground: () => void = () => undefined;
    let disposed = false;
    onAppBackground(onPageHide).then((remove) => {
      if (disposed) remove();
      else removeBackground = remove;
    });

    return () => {
      disposed = true;
      removeBackground();
      clearInterval(timer);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [vaultKey, settings.autoLockMinutes, lockVault]);

  const pauseHiddenLock = useCallback((ms = 120_000) => {
    hiddenLockPausedUntil.current = Date.now() + ms;
  }, []);

  /* ---------------- Google Drive sync ---------------- */

  const runSync = useCallback(
    async (manual: boolean) => {
      const enc = encryptedRef.current;
      const data = vaultRef.current;
      const key = keyRef.current;
      if (!enc || !data || !key || syncInFlight.current) return;
      if (!isDriveConnected()) {
        setDriveConnected(false);
        if (manual) setError("Please sign in with Google again to continue syncing.");
        return;
      }

      syncInFlight.current = true;
      setSyncing(true);
      try {
        const result = await syncVault(enc, data, key);
        let finalData = result.data;
        let finalEnc = result.encrypted;

        // The user edited while we were syncing: fold those edits in.
        const latest = vaultRef.current;
        const editedMeanwhile = latest !== null && latest !== data;
        if (editedMeanwhile) {
          finalData = mergeVaults(latest, result.data);
          finalEnc = await buildEncryptedVault(finalData, key, result.encrypted);
        }

        await saveEncryptedVault(finalEnc);
        // If the vault was locked during sync, keep it locked.
        commit(finalEnc, keyRef.current ? finalData : null, keyRef.current);
        updateSettings({ lastDriveSync: new Date().toISOString() });

        if (result.passwordChanged) {
          notify("Synced. Your master password was changed on another device — use the new one next time.");
        } else if (manual || result.pulled) {
          notify(result.pulled ? "Synced — changes from your other device were added." : "Synced with Google Drive.");
        }

        if (editedMeanwhile) scheduleSyncRef.current();
      } catch (err) {
        console.error(err);
        if (!isDriveConnected()) setDriveConnected(false);
        setError(errorMessage(err, "Sync with Google Drive failed."));
      } finally {
        syncInFlight.current = false;
        setSyncing(false);
      }
    },
    [commit, notify, updateSettings]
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
    if (!enc) return;
    if (!window.confirm("Replace the vault in Google Drive with this device's vault? Anything only in Drive will be lost.")) return;
    setSyncing(true);
    try {
      await uploadVault(enc);
      updateSettings({ lastDriveSync: new Date().toISOString() });
      notify("Google Drive now holds this device's vault.");
    } catch (err) {
      setError(errorMessage(err, "Upload failed."));
    } finally {
      setSyncing(false);
    }
  }

  /** Replace this device's vault with Drive's copy, then ask to unlock it. */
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
      await saveEncryptedVault(remote);
      lockVault();
      commit(remote, null, null);
      requestPersistentStorage();
      notify("Vault restored from Google Drive. Unlock it with the master password you use on your other device.");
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
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use a master password with at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const data = createEmptyVault();
      const key = await generateVaultKey();
      const meta = await createVaultEncryption(password, key);
      const enc = await buildEncryptedVault(data, key, meta);
      await saveEncryptedVault(enc);
      commit(enc, data, key);
      requestPersistentStorage();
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
      commit(enc, data, key);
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

  /** Encrypt, store and (optionally) sync a new version of the vault. */
  async function persist(data: VaultData) {
    const key = keyRef.current;
    const enc = encryptedRef.current;
    if (!key || !enc) throw new Error("Vault is locked.");

    const next = await buildEncryptedVault(data, key, enc);
    await saveEncryptedVault(next);
    commit(next, data, key);
    scheduleSync();
  }

  async function saveItem(
    collection: CollectionKey,
    item: Record<string, string> & { id: string },
    message: string
  ) {
    const current = vaultRef.current;
    if (!current) throw new Error("Vault is locked.");

    const now = new Date().toISOString();
    const stamped = { ...item, updatedAt: now };
    const list = current[collection] as unknown as Record<string, string>[];
    const exists = list.some((i) => i.id === item.id);
    const updated = exists ? list.map((i) => (i.id === item.id ? stamped : i)) : [...list, stamped];

    setBusy(true);
    try {
      await persist({ ...current, [collection]: updated, updatedAt: now });
      notify(message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(collection: CollectionKey, id: string, message: string) {
    const current = vaultRef.current;
    if (!current) return;

    const now = new Date().toISOString();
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

    setBusy(true);
    try {
      await persist(next);
      notify(message);
    } catch (err) {
      setError(errorMessage(err, "Unable to delete."));
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(current: string, next: string, confirm: string): Promise<boolean> {
    setError("");
    const enc = encryptedRef.current;
    const key = keyRef.current;
    const data = vaultRef.current;
    if (!enc || !key || !data) return false;

    if (next.length < MIN_PASSWORD_LENGTH) {
      setError(`The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
      return false;
    }
    if (next !== confirm) {
      setError("The new passwords do not match.");
      return false;
    }

    setBusy(true);
    try {
      try {
        await unwrapVaultKey(enc, current);
      } catch {
        setError("The current password is incorrect.");
        return false;
      }
      const meta = await createVaultEncryption(next, key);
      const updated = await buildEncryptedVault(data, key, meta);
      await saveEncryptedVault(updated);
      commit(updated, data, key);
      scheduleSync();
      notify("Master password changed.");
      return true;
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
      await saveEncryptedVault(backup);
      lockVault();
      commit(backup, null, null);
      requestPersistentStorage();
      notify("Backup imported. Unlock it with the master password it was created with.");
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
          beforeFilePicker={() => pauseHiddenLock()}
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

  /** Payment tracking added to the EMI and Money Lent pages. */
  const trackerProps = (key: SectionKey) => {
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
            beforeFilePicker={() => pauseHiddenLock()}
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
