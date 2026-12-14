# SecureVault

A personal, zero-knowledge vault for confidential financial information —
cards, bank accounts, banking logins and secure notes — usable from a laptop
and a phone **without any backend server holding your data**.

Everything is encrypted in the browser with a key derived from your master
password. Only ciphertext is ever written to storage, to backup files or to
Google Drive.

> **Status:** feature-complete for the current requirements (Phase 2).
> Installable as a PWA on laptop and phone, with optional encrypted
> Google Drive sync.

---

## Features

**Vault & encryption**
- Master password (minimum 12 characters, strength meter, confirmed).
- **Argon2id** (64 MiB, 3 iterations, parallelism 1) derives a Key Encryption
  Key; the KDF settings are stored with the vault and validated on import.
- A random **256-bit Vault Key** encrypts the data with **AES-256-GCM**
  (fresh 12-byte IV per save). The KEK only wraps the Vault Key.
- **Change master password** — re-wraps the Vault Key; data is not re-encrypted.
- Derived and raw key bytes are zeroed after use; the master password is
  never stored and there is no recovery.

**Vault items**
- **Cards** — number, expiry, type, limit, billing and due days, notes.
  CVVs are deliberately not stored.
- **Bank accounts** — account number, IFSC, type, branch, UPI ID, notes.
- **Banking logins** — net-banking/app username, password, PIN/MPIN, URL,
  with a cryptographically random password generator.
- **Secure notes** — free-form confidential text.
- Masked by default, per-item Show/Hide, search, edit, delete with confirm.
- **Copy to clipboard** with automatic clipboard wipe (15–120 s).
- Dashboard: item counts, **upcoming credit-card payment days**, cards
  expiring within two months.

**Locking**
- Auto-lock after 1 / 5 / 10 / 15 / 30 minutes of inactivity (survives laptop
  sleep and tab throttling).
- Locks immediately when the tab is hidden, the app is backgrounded or the
  page is closed.
- Settings persist across reloads (non-secret preferences in `localStorage`).

**Storage, backup & sync**
- Encrypted vault in **IndexedDB**; asks the browser for persistent storage.
- **Export / import encrypted backup** (`.json`, still needs the master password).
- **Google Drive sync** in the hidden `appDataFolder` (`drive.appdata` scope):
  downloads Drive's copy, decrypts and **merges item-by-item on the device**
  (newest edit wins, deletions tracked), re-encrypts and uploads. Master-password
  changes propagate to the other device. Drive never receives plaintext or keys.
- **Restore from Google Drive** or from a backup file on a new device.

**Mobile / PWA**
- Responsive layout with a bottom tab bar on phones, safe-area aware.
- Installable (manifest, icons, service worker); works fully offline.
- GitHub Pages deploy workflow for HTTPS hosting.

---

## Tech stack

| Technology | Purpose |
|---|---|
| React 19 + TypeScript | Frontend application |
| Vite 8 + `vite-plugin-pwa` | Dev server, build, service worker & manifest |
| CSS | UI styling |
| Argon2id (`hash-wasm`) | Password-based key derivation |
| AES-256-GCM (Web Crypto API) | Data and key encryption |
| IndexedDB | Local encrypted storage |
| Google Identity Services + Drive REST API | Encrypted sync |
| Vitest + `fake-indexeddb` | Unit tests |
| Oxlint + ESLint | Linting |

---

## Getting started

Requires Node.js 22.12+.

```bash
cd securevault
npm install
npm run dev          # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on `localhost` |
| `npm run dev:phone` | Dev server over **HTTPS on your LAN** (self-signed) for phone testing |
| `npm test` | Unit tests (crypto, merge, storage, utilities) |
| `npm run lint` | Oxlint, then ESLint |
| `npm run build` | Type-check + production build with service worker into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run icons` | Regenerate PWA icons |

> Web Crypto only works in a **secure context** (HTTPS or `localhost`), which
> is why the phone needs `dev:phone` or a hosted HTTPS build.

---

## Google Drive sync setup (optional)

Without this the app works fully; the Drive options are just hidden.

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project
   and **enable the Google Drive API**.
2. **OAuth consent screen**: External, add yourself as a test user, and add
   the scope `https://www.googleapis.com/auth/drive.appdata`.
3. **Credentials → Create OAuth client ID → Web application.** Under
   *Authorized JavaScript origins* add:
   - `http://localhost:5173` (local development)
   - `https://<your-github-username>.github.io` (if you deploy to GitHub Pages)
4. Copy the client ID into `securevault/.env.local`
   (see `securevault/.env.example`):
   ```
   VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
   ```
5. Restart `npm run dev`. For GitHub Pages, add the same value as a repository
   **variable** named `GOOGLE_CLIENT_ID`.

The client ID is public by design; no client secret is used.
Google only allows `localhost` or real HTTPS domains as origins, so Drive sync
on a phone needs the hosted (GitHub Pages) build — not `dev:phone` on a LAN IP.

---

## Deploying (GitHub Pages)

`.github/workflows/deploy.yml` lints, tests, builds and publishes on every push
to `master`. One-time: repo **Settings → Pages → Source: GitHub Actions**.
The app is then at `https://<user>.github.io/securevault/`. GitHub Pages on a
private repository requires a paid GitHub plan.

Only the static app is published. Your vault stays in each device's browser
(and, if you enable it, encrypted in your own Google Drive).

---

## How to test

### 1. Automated checks

```bash
cd securevault
npm test        # 20 tests
npm run lint
npm run build
```

The tests cover: encrypt/decrypt round-trip, wrong password rejected,
tampered ciphertext detected, no plaintext in the stored object, fresh IVs,
password change without re-keying, backup validation (rejects weakened KDF),
upgrade of older vaults, sync merge rules, password generator, IndexedDB.

### 2. Laptop (manual)

Run `npm run dev`, open http://localhost:5173 and use a throwaway password.

| # | Do this | Expect |
|---|---|---|
| 1 | Create a vault with an 11-char password, then mismatched confirm | Clear error each time |
| 2 | Create with a valid password | Dashboard with four zero counts |
| 3 | Add a card (`4111 1111 1111 1111`, due day a few days ahead) | Masked `••••1111`; dashboard shows "in N days" |
| 4 | Add a bank account, a login (use **Generate**), a secure note | Each saved, masked, searchable |
| 5 | **Show**, **📋 copy**, wait for the clipboard delay, paste | Value shown/copied, then clipboard is empty |
| 6 | Edit and delete an item | Changes persist; delete asks first |
| 7 | DevTools → Application → IndexedDB → `securevault` → `vault` | Only `kdf`, `keyEncryption`, `vaultEncryption` — no readable data |
| 8 | Reload the page | Unlock screen; wrong password → "Incorrect master password" |
| 9 | Switch to another tab and back | Vault is locked |
| 10 | Security → Auto-lock 1 minute, leave the mouse idle | Locks within ~1 minute; setting survives reload |
| 11 | Security → Change master password, reload | Only the new password unlocks |
| 12 | Security → Export backup; then in a private window choose **Import encrypted backup** | Unlocks with the same password, same items |

### 3. Phone

1. On the laptop: `npm run dev:phone`. Note the `Network: https://192.168.x.x:5173` URL.
2. Phone on the same Wi-Fi → open that URL → accept the self-signed certificate warning.
3. Repeat the laptop checks; confirm the bottom tab bar, no zoom on input focus,
   and that switching apps locks the vault.
4. For the real install test, use the GitHub Pages URL: **Android Chrome** →
   menu → *Install app*; **iPhone Safari** → Share → *Add to Home Screen*.
   Open it from the home screen, turn on airplane mode — it still works.

### 4. Google Drive sync (after setup above)

1. **Laptop:** Security → *Connect Google Drive* → approve → "Synced with Google Drive".
2. **Phone (hosted build):** on the create-vault screen choose
   *Restore from Google Drive* → unlock with the **same** master password.
3. Turn on *Sync automatically* on both. Add an item on the phone; on the
   laptop press *Sync now* → the item appears. Delete it on the laptop and
   sync the phone → it disappears.
4. Edit the same item on both while offline, then sync both → the most recent edit wins.
5. Change the master password on the laptop, sync, then sync the phone → the
   phone shows a notice and the new password is needed next unlock.
6. Optional: inspect the Drive file via the
   [Drive API explorer](https://developers.google.com/drive/api/reference/rest/v3/files/list)
   with `spaces=appDataFolder` — it is ciphertext only.

---

## Project layout

```
.github/workflows/deploy.yml   Build, test and publish to GitHub Pages
securevault/
  src/
    App.tsx                    Vault state, locking, sync orchestration, layout
    components/                Auth screen, dashboard, item lists, security page
    components/sections.ts     Field definitions for cards/accounts/logins/notes
    crypto/vaultCrypto.ts      Argon2id, key wrapping, AES-GCM, file validation
    storage/vaultStorage.ts    IndexedDB persistence
    sync/googleDrive.ts        Google sign-in + Drive appDataFolder REST calls
    sync/syncVault.ts          Download → decrypt → merge → encrypt → upload
    lib/merge.ts               Item-level merge with tombstones
    lib/settings.ts            Non-secret preferences
    lib/utils.ts               Masking, clipboard, password generator, backups
    types/vault.ts             Data model and upgrades of older vaults
  scripts/generate-icons.mjs   PWA icon generator
```

---

## Security model

- **Trust boundary is the device.** Plaintext and keys exist only in memory
  while unlocked; locking drops them.
- **Nothing readable leaves the device.** IndexedDB, backup files and Google
  Drive only hold the encrypted vault plus non-secret parameters (salt, IVs,
  Argon2 settings).
- **Google access is minimal.** `drive.appdata` sees only SecureVault's own
  hidden file, not the rest of your Drive. The access token lives in memory
  for about an hour and is not written to storage.
- **Forgotten master password = lost vault.** Keep a backup and remember the password.
- Out of scope: a compromised device or browser, malicious extensions, or
  someone using the unlocked app. Auto-lock and lock-on-hide limit the last one.

---

## Possible next steps

- Biometric unlock (WebAuthn PRF) on supported phones.
- Configurable Argon2 strength for low-end devices.
- Attachments (e.g. encrypted scans of documents).
