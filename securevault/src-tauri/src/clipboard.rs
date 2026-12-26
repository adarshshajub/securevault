//! Copy secrets natively and wipe them after a delay, even while another
//! app has focus. Copies are kept out of Windows clipboard history (Win+V)
//! and cloud clipboard. The clipboard is only wiped if it still holds the
//! copied secret, so anything copied since is left alone.

use arboard::Clipboard;
#[cfg(windows)]
use arboard::SetExtWindows;
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::Duration;

type Hash = [u8; 32];

struct Pending {
    generation: u64,
    /// Only a hash is kept, not the secret itself.
    hash: Option<Hash>,
}

static PENDING: Mutex<Pending> = Mutex::new(Pending { generation: 0, hash: None });

/// Another program can hold the clipboard open for a moment.
const ATTEMPTS: u32 = 10;
const RETRY_DELAY: Duration = Duration::from_millis(200);

fn hash(text: &str) -> Hash {
    Sha256::digest(text.as_bytes()).into()
}

fn write(value: &str) -> Result<(), arboard::Error> {
    let mut clipboard = Clipboard::new()?;
    let set = clipboard.set();
    #[cfg(windows)]
    let set = set.exclude_from_history().exclude_from_cloud().exclude_from_monitoring();
    set.text(value)
}

pub fn copy_secret(value: &str, clear_after: Duration) -> Result<(), String> {
    let mut pending = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    write(value).map_err(|e| format!("Could not copy: {e}"))?;
    pending.generation += 1;
    pending.hash = Some(hash(value));
    let generation = pending.generation;
    drop(pending);

    std::thread::spawn(move || {
        std::thread::sleep(clear_after);
        clear_if(Some(generation));
    });
    Ok(())
}

/// Wipe a copied secret now, e.g. because the app is closing.
pub fn clear_pending() {
    clear_if(None);
}

fn clear_if(generation: Option<u64>) {
    let mut pending = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    // A newer copy has its own timer.
    if generation.is_some_and(|g| g != pending.generation) {
        return;
    }
    let Some(expected) = pending.hash.take() else {
        return;
    };

    for _ in 0..ATTEMPTS {
        match try_clear(&expected) {
            Ok(()) => return,
            Err(_) => std::thread::sleep(RETRY_DELAY),
        }
    }
}

fn try_clear(expected: &Hash) -> Result<(), arboard::Error> {
    let mut clipboard = Clipboard::new()?;
    match clipboard.get_text() {
        Ok(text) if hash(&text) == *expected => clipboard.clear(),
        // Something else was copied since, or it is already empty.
        Ok(_) | Err(arboard::Error::ContentNotAvailable) => Ok(()),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Uses the real clipboard, so it only runs on request:
    /// `cargo test -- --ignored`
    #[test]
    #[ignore]
    fn wipes_only_its_own_secret() {
        let read = || Clipboard::new().unwrap().get_text().ok();

        copy_secret("test-secret-1", Duration::from_secs(1)).unwrap();
        assert_eq!(read().as_deref(), Some("test-secret-1"));
        std::thread::sleep(Duration::from_secs(2));
        assert_eq!(read(), None);

        // A second copy restarts the delay.
        copy_secret("test-secret-2", Duration::from_secs(1)).unwrap();
        copy_secret("test-secret-3", Duration::from_secs(3)).unwrap();
        std::thread::sleep(Duration::from_secs(2));
        assert_eq!(read().as_deref(), Some("test-secret-3"));

        // Something copied elsewhere is left alone.
        Clipboard::new().unwrap().set_text("unrelated").unwrap();
        std::thread::sleep(Duration::from_secs(2));
        assert_eq!(read().as_deref(), Some("unrelated"));

        // Closing the app wipes at once.
        copy_secret("test-secret-4", Duration::from_secs(60)).unwrap();
        clear_pending();
        assert_eq!(read(), None);
    }
}
