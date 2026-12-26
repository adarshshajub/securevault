import { useState } from "react";

interface Props {
  busy: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

/** Shown when the copy in Google Drive is locked with a different master password. */
export function RemotePasswordPrompt({ busy, onSubmit, onCancel }: Props) {
  const [password, setPassword] = useState("");

  return (
    <section className="panel">
      <form
        className="form-panel compact"
        onSubmit={(e) => {
          e.preventDefault();
          if (password && !busy) onSubmit(password);
        }}
      >
        <h3>Enter the other device's master password</h3>
        <p>
          The copy in Google Drive has a different master password, usually because you changed it on another device.
          Enter that password to combine it with this device's vault. If you didn't change it, choose Not now.
        </p>
        <label htmlFor="remote-password">Master password of the Google copy</label>
        <input
          id="remote-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="off"
          autoFocus
        />
        <div className="form-actions">
          <button type="button" onClick={onCancel}>
            Not now
          </button>
          <button type="submit" className="primary-button" disabled={busy || !password}>
            {busy ? "Syncing…" : "Sync"}
          </button>
        </div>
      </form>
    </section>
  );
}
