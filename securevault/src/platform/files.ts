/**
 * Save the encrypted backup file in the way each platform supports.
 * The content is the already-encrypted vault JSON.
 */
import { platform } from "./index";

/** Returns a short description of where the file went, or null if cancelled. */
export async function saveTextFile(fileName: string, contents: string): Promise<string | null> {
  if (platform === "desktop") {
    const { invoke } = await import("@tauri-apps/api/core");
    // Native "Save as" dialog; the Rust side writes only the chosen file.
    const path = await invoke<string | null>("save_text_file", { suggestedName: fileName, contents });
    return path ? `Saved to ${path}` : null;
  }

  if (platform === "android") {
    const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");

    // Write to the app's private cache, then let the user choose where
    // to send it (Files, Drive, email…) with the system share sheet.
    const written = await Filesystem.writeFile({
      // The only folder shared through file_paths.xml.
      path: "backups/securevault-backup.json",
      recursive: true,
      data: contents,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });

    // The copy stays in the private cache (ciphertext only) because the
    // receiving app may read it after the share sheet closes; the next
    // export overwrites it and Android clears the cache when needed.
    await Share.share({ title: "SecureVault encrypted backup", url: written.uri });
    return "Backup shared";
  }

  const blob = new Blob([contents], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "Backup downloaded";
}
