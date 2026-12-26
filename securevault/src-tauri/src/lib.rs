//! SecureVault desktop shell.
//!
//! The React app is bundled into the executable and served from Tauri's
//! internal origin — there is no local web server. The backend only adds:
//!
//! * `google_sign_in` — Google OAuth for installed apps: opens the system
//!   browser and receives the result on a one-time 127.0.0.1 port (PKCE).
//!   The access token is returned to the app's memory and never stored.
//! * `save_text_file` — native "Save as" dialog for encrypted backups.
//! * `copy_secret` — copy, then wipe the clipboard after a delay.
//! * Locking when the window is minimised.

mod clipboard;
mod oauth;

use std::time::Duration;
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
async fn google_sign_in(
    app: tauri::AppHandle,
    client_id: String,
    client_secret: String,
    scope: String,
) -> Result<oauth::TokenResult, String> {
    let result = oauth::sign_in(&app, &client_id, &client_secret, &scope).await;

    // Bring SecureVault back in front of the browser.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    result
}

#[tauri::command]
async fn save_text_file(
    app: tauri::AppHandle,
    suggested_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    let chosen = app
        .dialog()
        .file()
        .set_title("Save encrypted backup")
        .set_file_name(&suggested_name)
        .add_filter("SecureVault backup", &["json"])
        .blocking_save_file();

    let Some(path) = chosen else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, contents).map_err(|e| format!("Could not write the file: {e}"))?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
fn copy_secret(value: String, clear_after_seconds: u64) -> Result<(), String> {
    clipboard::copy_secret(&value, Duration::from_secs(clear_after_seconds.min(600)))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![google_sign_in, save_text_file, copy_secret])
        .on_window_event(|window, event| {
            // Minimising counts as leaving the app: tell the UI to lock.
            if let WindowEvent::Resized(_) = event {
                if window.is_minimized().unwrap_or(false) {
                    if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
                        let _ = webview.eval("window.dispatchEvent(new Event('securevault-background'))");
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running SecureVault")
        .run(|_, event| {
            // The timer dies with the app, so wipe a copied secret on the way out.
            if let RunEvent::Exit = event {
                clipboard::clear_pending();
            }
        });
}
