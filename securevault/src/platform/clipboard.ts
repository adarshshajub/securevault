/**
 * Copy a secret and wipe it from the clipboard after a delay.
 *
 * The wipe has to happen while the user is in another app, pasting.
 * A page timer can't do that (it is paused, or refused because the page
 * has no focus), so both apps do it in native code:
 *
 *  - desktop: src-tauri/src/clipboard.rs
 *  - android: ClipboardPlugin.java + ClipboardClearService.java
 */
import { registerPlugin } from "@capacitor/core";
import { platform } from "./index";

interface SecretClipboardPlugin {
  copy(options: { value: string; clearAfterSeconds: number }): Promise<void>;
}

const SecretClipboard = registerPlugin<SecretClipboardPlugin>("SecretClipboard");

let clearTimer: ReturnType<typeof setTimeout> | undefined;

export async function copySecret(value: string, clearAfterSeconds: number): Promise<void> {
  if (platform === "desktop") {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("copy_secret", { value, clearAfterSeconds });
    return;
  }

  if (platform === "android") {
    await SecretClipboard.copy({ value, clearAfterSeconds });
    return;
  }

  // Browser (development only): best effort while the page has focus.
  await navigator.clipboard.writeText(value);
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    navigator.clipboard.writeText("").catch(() => undefined);
  }, clearAfterSeconds * 1000);
}
