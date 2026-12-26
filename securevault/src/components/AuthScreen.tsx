import { useRef, useState } from "react";
import { GoogleButton } from "./GoogleButton";

interface Props {
  mode: "setup" | "unlock";
  busy: boolean;
  error: string;
  driveAvailable: boolean;
  /** Signed in with Google, and that account has no vault yet. */
  newGoogleAccount: boolean;
  onCreate: (password: string, confirm: string) => void;
  onUnlock: (password: string) => void;
  onImportFile: (file: File) => void;
  onRestoreFromDrive: () => void;
  beforeFilePicker: () => void;
}

/** Rough strength hint: length plus character variety. */
function strength(password: string): { label: string; level: number } {
  if (!password) return { label: "", level: 0 };
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const score = (password.length >= 12 ? 1 : 0) + (password.length >= 16 ? 1 : 0) + (variety >= 3 ? 1 : 0) + (variety === 4 ? 1 : 0);
  return [
    { label: "Too weak", level: 1 },
    { label: "Weak", level: 1 },
    { label: "Fair", level: 2 },
    { label: "Good", level: 3 },
    { label: "Strong", level: 4 },
  ][score];
}

export function AuthScreen(props: Props) {
  const { mode, busy, error } = props;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const s = strength(password);

  function submit() {
    if (busy) return;
    if (mode === "setup") props.onCreate(password, confirm);
    else props.onUnlock(password);
  }

  return (
    <main className="auth-container">
      <form
        className="auth-card"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="logo">🔐</div>
        <h1>SecureVault</h1>
        <p>{mode === "setup" ? "Create your encrypted local vault" : "Enter your master password to unlock"}</p>

        {mode === "setup" && props.newGoogleAccount && (
          <div className="success-note" role="status">
            ✓ Signed in with Google. No saved vault was found in this account, so choose a master password to start one.
            It will sync automatically.
          </div>
        )}

        {/* Hidden username helps password managers file the entry correctly. */}
        <input type="text" name="username" value="SecureVault" autoComplete="username" readOnly hidden />

        <label htmlFor="master-password">Master password</label>
        <input
          id="master-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === "setup" ? "Minimum 12 characters" : ""}
          autoComplete={mode === "setup" ? "new-password" : "current-password"}
          autoFocus
        />

        {mode === "setup" && (
          <>
            {s.label && (
              <div className={`strength strength-${s.level}`}>
                <span />
                {s.label}
              </div>
            )}

            <label htmlFor="confirm-password">Confirm password</label>
            <input
              id="confirm-password"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Confirm password"
              autoComplete="new-password"
            />
          </>
        )}

        <button type="submit" className="primary-button" disabled={busy}>
          {busy
            ? mode === "setup"
              ? "Working…"
              : "Unlocking…"
            : mode === "setup"
              ? "Create Secure Vault"
              : "Unlock Vault"}
        </button>

        {error && <div className="error">{error}</div>}

        {mode === "setup" && (
          <div className="restore-options">
            <span>Already use SecureVault on another device?</span>

            {props.driveAvailable && !props.newGoogleAccount && (
              <GoogleButton label="Sign in with Google" disabled={busy} onClick={props.onRestoreFromDrive} />
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                props.beforeFilePicker();
                fileInput.current?.click();
              }}
            >
              📂 Open a backup file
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
        )}

        <div className="security-note">
          🔒 {mode === "setup"
            ? "There is no password recovery. If you forget your master password, the vault cannot be opened."
            : "Your vault is stored on this device and encrypted."}
        </div>
      </form>
    </main>
  );
}
