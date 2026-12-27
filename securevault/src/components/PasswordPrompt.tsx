import { useState } from "react";

interface Props {
  title: string;
  /** What the password is for and what happens next. */
  message: string;
  submitLabel: string;
  busyLabel: string;
  cancelLabel: string;
  busy: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

/** Asks for the master password of a vault other than the open one. */
export function PasswordPrompt(props: Props) {
  const { busy, onSubmit, onCancel } = props;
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
        <h3>{props.title}</h3>
        <p>{props.message}</p>
        <label htmlFor="other-password">Master password of that copy</label>
        <input
          id="other-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="off"
          autoFocus
        />
        <div className="form-actions">
          <button type="button" onClick={onCancel} disabled={busy}>
            {props.cancelLabel}
          </button>
          <button type="submit" className="primary-button" disabled={busy || !password}>
            {busy ? props.busyLabel : props.submitLabel}
          </button>
        </div>
      </form>
    </section>
  );
}
