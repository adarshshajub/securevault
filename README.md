# SecureVault

A personal, zero-knowledge vault for confidential financial information —
card details, bank accounts and (later) banking credentials and notes —
usable from a laptop and a phone **without any backend server holding your data**.

Everything is encrypted in the browser with a key derived from your master
password. Only ciphertext is ever written to storage, and the planned Google
Drive sync will only ever see that ciphertext.

> **Status:** early development (Phase 1). Works locally in a desktop browser.
> Mobile access and Google Drive sync are not built yet — see [Roadmap](#roadmap).

---

## Features

### Done

**Vault & encryption**
- Create a vault with a master password (minimum 12 characters, confirmed).
- **Argon2id** (64 MiB memory, 3 iterations, parallelism 1) derives a
  Key Encryption Key from the master password and a random 16-byte salt.
- A random **256-bit Vault Key** encrypts the data; the KEK only wraps the
  Vault Key. This allows a future master-password change without
  re-encrypting the vault.
- Vault data is encrypted with **AES-256-GCM** (random 12-byte IV per save)
  via the Web Crypto API.
- The master password is never stored. The Vault Key lives only in memory
  while unlocked.

**Storage**
- The encrypted vault is stored locally in **IndexedDB** (`securevault` →
  `vault` → `current`). No network calls.

**Locking**
- Unlock with the master password; clear error on a wrong password.
- Manual lock from the sidebar, top bar and Security page.
- **Auto-lock after inactivity** — 1 / 5 / 10 / 15 / 30 minutes, reset by
  mouse, keyboard, touch and scroll activity.
- **Lock when the tab is hidden.**
- Locking clears the decrypted vault, the Vault Key, typed passwords and any
  revealed numbers from state.

**Cards & bank accounts**
- Add and edit cards: name, bank, cardholder, number, expiry, credit/debit,
  credit limit, billing date, payment due date, notes.
- Add and edit bank accounts: bank, holder, account number, IFSC, type,
  branch, UPI ID, notes.
- Numbers are masked by default and revealed per item.

**UI**
- Dashboard with totals, Cards, Bank Accounts and Security views.

### Not done yet

| Item | Notes |
|---|---|
| Mobile access | See [Mobile plan](#mobile-plan) |
| Google Drive encrypted backup & sync | Not started |
| Persisted auto-lock setting | Resets to 5 minutes on reload |
| Banking credentials & confidential notes | Future vault item types |
| Change master password | Supported by the key design, no UI yet |
| Export / import encrypted backup file | Not started |
| Automated tests | None yet |
| Oxlint | Project currently uses ESLint |

---

## Tech stack

| Technology | Purpose |
|---|---|
| React 19 + TypeScript | Frontend application |
| Vite | Dev server and build |
| CSS | UI styling |
| Argon2id (`hash-wasm`) | Password-based key derivation |
| AES-256-GCM (Web Crypto API) | Data and key encryption |
| IndexedDB | Local encrypted storage |
| ESLint | Linting |
| Google Drive API | *Planned* — encrypted sync |

---

## Getting started

Requires Node.js 22.12+ (Vite 8).

```bash
cd securevault
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
npm run lint
```

> Web Crypto only works in a **secure context** (HTTPS or `localhost`).
> Opening the dev server from a phone via `http://<your-LAN-IP>:5173` will
> not work — see the mobile plan below.

---

## Project layout

```
securevault/            Vite + React app
  src/
    App.tsx             UI, vault state, auto-lock
    crypto/vaultCrypto.ts   Argon2id, key wrapping, AES-GCM
    storage/vaultStorage.ts IndexedDB persistence
    types/vault.ts      Vault data model
apps/                   Reserved for future apps
```

---

## Security model

- **Trust boundary is the device.** Plaintext and keys exist only in browser
  memory while the vault is unlocked.
- **Nothing readable leaves the device.** Storage and (future) sync only
  handle the encrypted vault blob plus non-secret KDF parameters (salt,
  Argon2 settings, IVs).
- **Forgotten master password = lost vault.** There is no recovery by design.
- Out of scope: a compromised device, malicious browser extensions, or
  someone with access to the unlocked app.

---

## Roadmap

### Mobile plan

**Approach: ship SecureVault as an installable Progressive Web App (PWA)**,
not a separate native app. The same codebase runs on laptop and phone, and
the crypto, storage and UI all already work in mobile browsers.

1. **Responsive UI** — make the sidebar layout collapse to a bottom/tab nav,
   check forms and tables at phone widths (~375 px).
2. **PWA shell** — add a web app manifest, icons and a service worker
   (e.g. `vite-plugin-pwa`) so the app is installable to the home screen and
   works fully offline.
3. **Static HTTPS hosting** — host only the built static files (e.g. GitHub
   Pages, Cloudflare Pages, Netlify). This is required for Web Crypto on a
   phone. The host never sees vault data — it only serves code; data stays
   in each device's IndexedDB.
4. **Durable storage** — call `navigator.storage.persist()` and encourage
   installing to the home screen, since mobile Safari may evict site data
   for sites not used recently.
5. **Mobile tuning** — verify Argon2id (64 MiB) unlock time on a mid-range
   phone; lock on `pagehide` as well as `visibilitychange`; avoid browser
   autofill/caching of sensitive fields.

Each device has its **own local vault** until sync exists — step 6 connects them.

### Google Drive sync

6. **Encrypted sync via Google Drive** — sign in with Google, store the
   already-encrypted vault blob in the app's hidden `appDataFolder`
   (`drive.appdata` scope). Drive never receives plaintext or keys.
   Handle conflicts when both devices edit while offline (e.g. per-item
   `updatedAt` merge after decrypting locally).
7. Manual encrypted export/import as a fallback backup.

### Later

- Banking credentials and secure notes item types.
- Change master password.
- Persist the auto-lock setting.
- Search, sorting and tags.
- Automated tests for the crypto and storage layers.
- Optional native wrapper (e.g. Capacitor) only if a PWA limitation
  (biometrics, storage eviction) becomes a real problem.
