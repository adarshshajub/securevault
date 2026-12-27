# SecureVault

A personal, zero-knowledge vault for confidential financial information —
cards, bank accounts, banking logins and secure notes — as a **Windows
desktop app** and an **Android app**, kept in sync through your own Google
Drive. There is no server and nothing is hosted on the internet.

Everything is encrypted on the device with a key derived from your master
password. Only ciphertext is ever written to storage, to backup files or to
Google Drive.

```
 Windows app (Tauri)                               Android app (Capacitor)
 bundled UI, no web server                         bundled UI, installed APK
        │                                                    │
        └────►  Google Drive · hidden app folder  ◄──────────┘
                (encrypted vault file only)
```

> **Status:** Phase 3 — desktop and Android apps. iOS is planned for a later phase.

---

## Features

**Vault & encryption**
- Master password (minimum 12 characters, easily guessed ones rejected, confirmed).
- **Argon2id** (64 MiB, 3 iterations, parallelism 1) derives a Key Encryption
  Key; the KDF settings are stored with the vault and validated on import.
- A random **256-bit Vault Key** encrypts the data with **AES-256-GCM**
  (fresh 12-byte IV per save). The KEK only wraps the Vault Key.
- **Change master password** — re-encrypts the vault with a new Vault Key, so an
  old backup plus the old password can't open anything saved later. Other
  devices ask for the new password at their next sync.
- The KDF settings, wrapped key and password date are authenticated with the
  data (vault format 3), so a tampered Drive file is rejected. Format 2 vaults
  are upgraded when unlocked; **update the app on every device**, because older
  versions can't read format 3.
- Derived and raw key bytes are zeroed after use; the master password is
  never stored and there is no recovery.

**Vault items**
- **Cards**, **bank accounts**, **banking logins** (with a random password
  generator) and **secure notes**. Card number and expiry are optional; CVVs are
  deliberately not stored.
- Masked by default, Show/Hide, search, edit, delete with confirm.
- **Copy to clipboard** with automatic clipboard wipe (15–120 s), done in native
  code so it works while you are in another app. On Windows, copies also stay out
  of clipboard history (Win+V). Some phone keyboards keep their own history,
  which Android does not let other apps clear.
- Dashboard: item counts, unpaid card bills and EMIs that are overdue or due
  in the next 30 days, cards expiring soon.

**EMI tracker**
- Loan amount, rate, number of EMIs and first EMI date; the monthly EMI is
  calculated if you leave it blank (reducing balance).
- One tap marks the next EMI as paid (with undo). Shows progress, amount left,
  and what is due or overdue.

**Credit card bills**
- For credit cards with a payment due day: one tap marks this month's bill as
  paid (with undo). Shows pending, paid or overdue; the amount is cleared for the
  next bill.

**Money lent tracker**
- Who has your money, how much, since when and when it is due back.
- Record part repayments; the pending balance updates itself. Interest is not
  calculated.

Card bills, EMIs and money due back also appear on the dashboard. Each payment is stored as
its own encrypted item, so payments recorded on two devices are both kept.

**Locking**
- Auto-lock after 1 / 5 / 10 / 15 / 30 minutes of inactivity.
- Locks immediately when the app is minimised (desktop), sent to the
  background (Android) or closed. Settings persist across restarts.

**Backup & sync**
- **Export / import encrypted backup** (`.json`; needs the master password).
  A backup or Drive copy replaces the vault only after its password opens it.
  Desktop uses a native *Save as* dialog; Android uses the share sheet.
- **Google Drive sync** in the hidden `appDataFolder` (`drive.appdata` scope):
  download → decrypt → **merge item-by-item on the device** (newest edit wins,
  deletions tracked) → re-encrypt → upload.
- **Sign in with Google** is all a user does: on a new device it finds and
  restores the vault, and after the first sign-in changes sync automatically.
- Google sign-in is per session; the access token lives in memory only.

**Platform hardening**
- **Desktop:** UI bundled in the executable (no localhost server), strict
  Content Security Policy, only core Tauri permissions exposed to the UI.
  Google sign-in uses the system browser with PKCE and a one-time
  `127.0.0.1` callback that closes immediately.
  The window is hidden from screenshots and screen sharing, and WebView2
  autofill is off.
- **Android:** screenshots and screen recording blocked (`FLAG_SECURE`),
  hidden in the recent-apps view, excluded from Android cloud backup and
  device transfer, WebView debugging off, strict Content Security Policy,
  Android autofill turned off, native Google sign-in.

---

## Tech stack

| Technology | Purpose |
|---|---|
| React 19 + TypeScript + Vite 8 | Shared app for all platforms |
| Tauri 2 (Rust, WebView2) | Windows desktop app |
| Capacitor 9 | Android app |
| Argon2id (`hash-wasm`) + AES-256-GCM (Web Crypto) | Encryption |
| IndexedDB | Local encrypted storage (inside each app) |
| Google Drive REST API | Encrypted sync |
| Vitest, Oxlint, ESLint | Tests and linting |

---

## Prerequisites (one time)

| For | Install |
|---|---|
| Everything | Node.js 22.12+ |
| Desktop app | Rust (`rustup`, MSVC toolchain), Visual Studio C++ Build Tools, WebView2 (built into Windows 11) |
| Android app | **Current Android Studio** (bundles JDK 21), then *SDK Manager → Android SDK Platform 37* |

```bash
cd securevault
npm install
```

---

## Google Cloud setup (for Drive sync)

**Only the person who builds the apps does this, once.** Google requires every
app that offers "Sign in with Google" to be registered. The result is built into
the installer and APK, so people using the apps just click the button and never
see a key or a setting. If it is skipped, the apps work but have no Google sign-in,
and the build prints a warning.

All client IDs must be in the **same Google Cloud project** — Drive's hidden
app folder is shared only within one project, which is how the laptop and
phone see the same vault.

1. [Google Cloud Console](https://console.cloud.google.com/) → create a project
   → **APIs & Services → Library → Google Drive API → Enable**.
2. **OAuth consent screen**: External; add yourself as a **test user**; add the
   scope `https://www.googleapis.com/auth/drive.appdata`.
3. **Credentials → Create credentials → OAuth client ID**, three times:

   | Type | Settings | Used by |
   |---|---|---|
   | **Web application** | Authorized JavaScript origin: `http://localhost:5173` | Browser dev mode **and** the Android app (as `webClientId`) |
   | **Desktop app** | — | Windows app |
   | **Android** | Package name `com.securevault.app`; SHA-1 of your release key (see below) | Android app |

4. Copy `securevault/.env.example` to `securevault/.env.local` and fill in the
   Web client ID and the Desktop client ID + secret. Rebuild the apps after
   changing it — the values are compiled in.

Get the Android SHA-1 from your release key:

```powershell
keytool -list -v -keystore securevault\android\securevault-release-2.jks -alias securevault
```

**Letting other people sign in:** while the project is in *Testing*, only the
test users you listed can sign in. To open it to anyone, use **Publish app** on
the consent screen (Audience) page. SecureVault asks only for its own hidden
Drive folder, not the user's files.

---

## Windows desktop app

```bash
npm run desktop:dev     # development window with hot reload
npm run desktop:build   # installer
```

Installers are written to `securevault/src-tauri/target/release/bundle/`:
`msi/SecureVault_1.3.1_x64_en-US.msi` and `nsis/SecureVault_1.3.1_x64-setup.exe`.
Run either one; SecureVault then appears in the Start menu. The installer is
not code-signed, so Windows SmartScreen shows "unknown publisher" the first
time (More info → Run anyway).

---

## Android app

**Signing key:** `android/securevault-release-2.jks` and `android/keystore.properties`
hold the release key and its password. They are git-ignored — **back both up
somewhere safe**. Every update must be signed with the same key, or Android
refuses to install it over the old version.

```bash
npm run android:apk     # build web files, sync, and build a signed release APK
npm run android:open    # or open the project in Android Studio
```

The APK is `securevault/android/app/build/outputs/apk/release/app-release.apk`.

Install it on the phone:
1. Copy the APK to the phone (USB, or upload it to your own Google Drive and open it there).
2. Open it → allow **Install unknown apps** for that app when asked → Install.
3. Or with USB debugging on: `adb install -r app\build\outputs\apk\release\app-release.apk`.

To update later, build a new APK and install it over the old one — the vault
stays on the phone.

---

## Moving your existing vault

The browser vault you used at `localhost:5173` lives in that browser's
storage; the apps have their own. Move it once with either:
- **Drive:** in the browser, Security → Sign in with Google; then in
  each app, *Sign in with Google* and unlock with the same password.
- **Backup file:** browser → Security → Export backup; app → *Open a backup file*.

---

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Shared UI in the browser at `localhost:5173` |
| `npm test` | Unit tests (crypto, merge, storage, utilities) |
| `npm run lint` | Oxlint, then ESLint |
| `npm run build` | Browser build (with service worker) |
| `npm run build:native` / `build:android` | Build packaged into the Windows / Android app |
| `npm run desktop:dev` / `desktop:build` | Windows app |
| `npm run android:sync` / `android:apk` / `android:open` | Android app |
| `npm run icons` | Regenerate app icons |

CI (`.github/workflows/ci.yml`) runs lint, tests and builds on push. Nothing is
deployed or published.

---

## How to test

### 1. Automated

```bash
cd securevault
npm test && npm run lint && npm run build:native
```

### 2. Desktop app

| # | Do this | Expect |
|---|---|---|
| 1 | Install and open SecureVault, create a vault | Dashboard appears |
| 2 | Add a card, a bank account, a login (**Generate**) and a note | Saved and masked; search works |
| 3 | **📋 copy** a value, switch to another app, wait for the clipboard delay, paste | Clipboard is empty |
| 4 | Minimise the window, restore it | Vault is locked |
| 5 | Security → Auto-lock 1 minute, leave it idle | Locks within ~1 minute |
| 6 | Security → Export backup | Native *Save as* dialog; file contains only ciphertext |
| 7 | Close and reopen the app; try a wrong password | "Incorrect master password", then the right one unlocks |
| 8 | Security → Change master password, reopen | Only the new password works |
| 9 | Click **Sign in to sync** at the top | Browser opens Google; after approving, "Synced with Google Drive" |

### 3. Android app

| # | Do this | Expect |
|---|---|---|
| 1 | Install the APK, open SecureVault | Padlock icon and splash |
| 2 | On the first screen choose **Sign in with Google** | Native Google account picker, then Drive permission; vault downloads |
| 3 | Unlock with the same master password as the laptop | Laptop's items appear |
| 4 | Try a screenshot; open the recent-apps view | Screenshot blocked; preview blank |
| 5 | Switch to another app and back | Vault is locked |
| 6 | Add an item on mobile data | On the laptop, *Sync now* shows it |
| 7 | Delete an item on the laptop and sync; sync the phone | It disappears on the phone |
| 8 | Security → Export backup | Share sheet opens with the `.json` |
| 9 | Copy a password, switch to another app, wait for the delay, long-press → Paste | Nothing to paste |
| 10 | Add an EMI, mark it paid; add money lent, record a part repayment | Progress and balance update; both sync to the laptop |

---

## Project layout

```
.github/workflows/ci.yml       Lint, test and build checks (no deploy)
securevault/
  src/                         Shared React app
    platform/                  Per-platform pieces: Google sign-in, files, lock hooks
    crypto/ storage/ sync/ lib/ components/ types/
  src-tauri/                   Windows desktop app (Rust)
    src/lib.rs                 Commands: Google sign-in, Save as; lock on minimise
    src/oauth.rs               Google OAuth for installed apps (PKCE + loopback)
    tauri.conf.json            Window, CSP, installer settings
  android/                     Android app (Capacitor project)
    app/src/main/java/.../MainActivity.java   FLAG_SECURE + Google sign-in hook
  capacitor.config.ts          Android app settings
  scripts/generate-icons.mjs   App icons for all platforms
```

---

## Security model

- **Trust boundary is the device.** Plaintext and keys exist only in memory
  while unlocked; locking drops them.
- **Nothing readable leaves the device.** Local storage, backup files and Google
  Drive only hold the encrypted vault plus non-secret parameters.
- **No hosted code.** The UI is packaged inside each app, so it changes only
  when you install a new build — nobody can alter it on a server.
- **Google access is minimal.** `drive.appdata` sees only SecureVault's own
  hidden file. Tokens last about an hour, in memory only.
- **Forgotten master password = lost vault.** Keep a backup and remember the password.
- Out of scope: a compromised device or OS, or someone using the unlocked app.

---

## Next phases

- iOS app.
- Optional "remember Google sign-in" using Windows Credential Manager / Android Keystore.
- Biometric unlock.
