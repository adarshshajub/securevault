import { useRef, useState } from "react";
import { AUTO_LOCK_OPTIONS, type AutoLockMinutes, type Settings } from "../lib/settings";
import { formatDateTime } from "../lib/utils";
import { platform } from "../platform";
import { GoogleButton } from "./GoogleButton";

interface Props {
  settings: Settings;
  busy: boolean;
  driveConfigured: boolean;
  driveConnected: boolean;
  syncing: boolean;
  onSettings: (patch: Partial<Settings>) => void;
  onChangePassword: (current: string, next: string, confirm: string) => Promise<boolean>;
  onExport: () => void;
  onImportFile: (file: File) => void;
  beforeFilePicker: (input: HTMLInputElement | null) => void;
  onDriveConnect: () => void;
  onDriveDisconnect: () => void;
  onDriveSync: () => void;
  onDriveOverwrite: () => void;
  onDriveRestore: () => void;
  onLock: () => void;
}

export function SecurityView(props: Props) {
  const { settings } = props;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function changePassword() {
    const ok = await props.onChangePassword(current, next, confirm);
    if (ok) {
      setCurrent("");
      setNext("");
      setConfirm("");
    }
  }

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Sync with Google</h2>
            <p>
              Sign in with the same Google account on your computer and phone to see the same vault on both. Google only
              stores a locked copy that it can't read.
            </p>
          </div>
        </div>

        {!props.driveConfigured ? (
          <div className="security-warning">
            <strong>Not available in this version</strong>
            <p>
              This copy of SecureVault was built without Google sign-in. You can still move your vault between devices
              with a backup file, below.
            </p>
          </div>
        ) : (
          <div className="security-settings">
            <div className="setting-row">
              <div>
                <strong>{props.driveConnected ? "✓ Signed in" : "Not signed in"}</strong>
                <p>Last synced: {formatDateTime(settings.lastDriveSync)}</p>
              </div>
              {props.driveConnected ? (
                <div className="button-row">
                  <button className="primary-button" onClick={props.onDriveSync} disabled={props.syncing}>
                    {props.syncing ? "Syncing…" : "Sync now"}
                  </button>
                  <button className="secondary-button" onClick={props.onDriveDisconnect}>
                    Sign out
                  </button>
                </div>
              ) : (
                <GoogleButton label="Sign in with Google" onClick={props.onDriveConnect} disabled={props.syncing} />
              )}
            </div>

            <div className="setting-row">
              <div>
                <strong>Sync automatically</strong>
                <p>While signed in, sync whenever you change something or unlock.</p>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  aria-label="Sync automatically"
                  checked={settings.driveAutoSync}
                  onChange={(e) => props.onSettings({ driveAutoSync: e.target.checked })}
                />
                <span />
              </label>
            </div>

            {props.driveConnected && (
              <div className="setting-row">
                <div>
                  <strong>Two different vaults?</strong>
                  <p>Only if SecureVault says your devices have different vaults. Choose the one to keep; the other is replaced.</p>
                </div>
                <div className="button-row">
                  <button className="secondary-button" onClick={props.onDriveRestore} disabled={props.syncing}>
                    Keep the Google one
                  </button>
                  <button className="danger-outline" onClick={props.onDriveOverwrite} disabled={props.syncing}>
                    Keep this device's
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Session</h2>
            <p>Control how SecureVault protects your unlocked session.</p>
          </div>
        </div>

        <div className="security-settings">
          <div className="setting-row">
            <div>
              <strong>Auto-lock</strong>
              <p>Lock the vault after this long without mouse, keyboard, touch or scroll activity.</p>
            </div>
            <select
              value={settings.autoLockMinutes}
              onChange={(e) => props.onSettings({ autoLockMinutes: Number(e.target.value) as AutoLockMinutes })}
            >
              {AUTO_LOCK_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} minute{m === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </div>

          <div className="setting-row">
            <div>
              <strong>Clear clipboard</strong>
              <p>Wipe copied numbers and passwords from the clipboard after this delay.</p>
              {platform === "android" && (
                <p>
                  ⚠️ Your keyboard may keep its own copy, which SecureVault can't erase. To stop that, turn off
                  clipboard history in your keyboard's settings.
                </p>
              )}
            </div>
            <select
              value={settings.clipboardClearSeconds}
              onChange={(e) => props.onSettings({ clipboardClearSeconds: Number(e.target.value) })}
            >
              {[15, 30, 60, 120].map((s) => (
                <option key={s} value={s}>
                  {s} seconds
                </option>
              ))}
            </select>
          </div>

          <div className="setting-row">
            <div>
              <strong>Lock when hidden</strong>
              <p>Locks when you minimise SecureVault or leave the app on your phone. Choosing a file or signing in to Google allows up to two minutes.</p>
            </div>
            <span className="enabled-badge">Always on</span>
          </div>

          <div className="setting-row">
            <div>
              <strong>Lock now</strong>
              <p>The Vault Key is held only in memory while unlocked.</p>
            </div>
            <button className="primary-button" onClick={props.onLock}>
              🔒 Lock Vault
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Change master password</h2>
            <p>Re-encrypts your vault with a new key. Your other devices will ask for the new password when they next sync. Backups you exported earlier still open with the old password.</p>
          </div>
        </div>

        <form
          className="form-panel compact"
          onSubmit={(e) => {
            e.preventDefault();
            changePassword();
          }}
        >
          <input type="text" name="username" value="SecureVault" autoComplete="username" readOnly hidden />
          <div className="form-grid">
            <div className="full">
              <label htmlFor="current-password">Current password</label>
              <input id="current-password" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
            </div>
            <div>
              <label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" placeholder="Minimum 12 characters" />
            </div>
            <div>
              <label htmlFor="confirm-new-password">Confirm new password</label>
              <input id="confirm-new-password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={props.busy || !current || !next}>
              {props.busy ? "Working…" : "Change password"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Encrypted backup</h2>
            <p>A backup file is just as encrypted as the vault. Keep one somewhere safe in case you lose this device.</p>
          </div>
        </div>

        <div className="security-settings">
          <div className="setting-row">
            <div>
              <strong>Export</strong>
              <p>Download the encrypted vault as a .json file. You need your master password to open it.</p>
            </div>
            <button className="primary-button" onClick={props.onExport}>
              ⬇️ Export backup
            </button>
          </div>

          <div className="setting-row">
            <div>
              <strong>Import</strong>
              <p>Replace this device's vault with a backup file. The current vault on this device is overwritten.</p>
            </div>
            <button
              className="danger-outline"
              onClick={() => {
                props.beforeFilePicker(fileInput.current);
                fileInput.current?.click();
              }}
            >
              ⬆️ Import backup
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) props.onImportFile(file);
              }}
            />
          </div>
        </div>

        <div className="security-warning">
          <strong>🔐 Security reminder</strong>
          <p>Never share your master password. SecureVault does not store it and cannot recover it.</p>
        </div>
      </section>
    </>
  );
}
