/**
 * Decides when an unlocked vault must lock. Kept free of timers and
 * DOM events so the rules can be tested; App.tsx feeds it both.
 */
export class SessionLock {
  private lastActivity: number;
  private pausedUntil = 0;
  private away = false;

  constructor(now: number) {
    this.lastActivity = now;
  }

  /** The vault was just unlocked. */
  start(now: number): void {
    this.lastActivity = now;
  }

  /** While a file picker or Google window is open, being hidden must not lock. */
  pauseHidden(now: number, ms: number): void {
    this.pausedUntil = now + ms;
  }

  /** The app was hidden. Returns true if it must lock now. */
  hidden(now: number): boolean {
    this.away = true;
    return now > this.pausedUntil;
  }

  /** Too long idle, or still hidden after the pause ran out. */
  expired(now: number, idleMs: number): boolean {
    return now - this.lastActivity >= idleMs || (this.away && now > this.pausedUntil);
  }

  /**
   * The user did something or came back to the app. Returns true if the
   * session had already expired (e.g. the laptop slept): the activity
   * must then lock the vault instead of extending the session.
   */
  activity(now: number, idleMs: number): boolean {
    const expired = this.expired(now, idleMs);
    // Back either way, so the next unlock starts afresh.
    this.away = false;
    if (expired) return true;
    this.lastActivity = now;
    return false;
  }
}
