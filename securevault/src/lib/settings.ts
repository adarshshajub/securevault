/**
 * Non-secret preferences, kept in localStorage so they survive
 * reloads. Nothing sensitive ever goes here.
 */
export type AutoLockMinutes = 1 | 5 | 10 | 15 | 30;

export const AUTO_LOCK_OPTIONS: AutoLockMinutes[] = [1, 5, 10, 15, 30];

export interface Settings {
  autoLockMinutes: AutoLockMinutes;
  /** Seconds before a copied secret is wiped from the clipboard. */
  clipboardClearSeconds: number;
  /** Sync with Google Drive automatically after each change. */
  driveAutoSync: boolean;
  /** Last successful Drive sync (ISO time). */
  lastDriveSync?: string;
}

const KEY = "securevault.settings";

export const DEFAULT_SETTINGS: Settings = {
  autoLockMinutes: 5,
  clipboardClearSeconds: 30,
  driveAutoSync: false,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;

    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      autoLockMinutes: AUTO_LOCK_OPTIONS.includes(parsed.autoLockMinutes as AutoLockMinutes)
        ? (parsed.autoLockMinutes as AutoLockMinutes)
        : DEFAULT_SETTINGS.autoLockMinutes,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode or blocked storage: settings just won't persist.
  }
}
