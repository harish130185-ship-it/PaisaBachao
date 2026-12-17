# PaisaBachao V4 (Voice-First Upgrade) — Setup, Security & Deployment Guide

> **Tagline**: *Bas Bolo, Hisaab Ho Gaya!*
> **Rollback point**: Git tag `rollback-before-voice-first-upgrade` (`07d2678`) on branch `fix/v3-audit-fixes`.

---

## 1. Database Migrations (Supabase — Backward Compatible)

Run migrations in strict order on your Supabase SQL Editor (additive only; zero tables dropped, zero data deleted):

1. `supabase/migrations/0001_core_schema.sql`
2. `supabase/migrations/0002_...` through `0004_table_grants.sql`
3. `supabase/migrations/0005_v3_features.sql`
4. **`supabase/migrations/0006_v4_voice_udhar_accounts_backup.sql`** *(NEW)*:
   - Extends `profiles.preferred_language` check constraint to include `'gu'` (Gujarati).
   - Adds optional columns: `simple_mode`, `quick_voice_save`, `favorite_categories`, `dashboard_prefs`.
   - Extends `expenses.transaction_type` to include `'loan_given'`, `'loan_received'`, `'loan_repayment'`, `'interest'`, `'cc_payment'`.
   - Creates `finance_accounts`, `udhar_entries`, `recurring_rules`, `backup_connections`, `backup_logs`, and **`backup_oauth_tokens` (strictly `service_role` only — zero client policies!)**.
   - Adds missing `family_members_update_owner` RLS policy, restricts `shopping_items_write` so `viewer`/`restricted` members cannot mutate shared lists, and fixes `accept_family_invite` RPC to honor the invited role.

> The frontend gracefully falls back to user-scoped local preferences if migration `0006` has not yet been applied.

---

## 2. Environment Variables (`.env.example`)

Copy `.env.example` to `.env` (client-safe vars ONLY in `VITE_*`; NEVER put secrets in `VITE_*`):

- **Supabase Frontend**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- **Public App Origin (Android App Links & Auth)**: `VITE_PUBLIC_APP_URL`, `APP_LINK_HOST`
- **Server (`server/`)**: `PORT`, `CORS_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
- **Google Drive Backup OAuth (Server-side ONLY)**:
  - `GOOGLE_DRIVE_CLIENT_ID`
  - `GOOGLE_DRIVE_CLIENT_SECRET`
  - `GOOGLE_DRIVE_REDIRECT_URI` (e.g. `https://paisabachao.railplus.in/api/backup/callback`)
  - `BACKUP_TOKEN_ENCRYPTION_KEY` (32+ random chars; used for AES-256-GCM encryption of refresh tokens stored in `backup_oauth_tokens`)

---

## 3. Google Cloud Console & Google Drive API v3 Setup

1. Create or open a Google Cloud project.
2. Enable **Google Drive API** (`drive.googleapis.com`).
3. Configure **OAuth Consent Screen** (External or Testing) with ONLY:
   - `openid`
   - `email`
   - `https://www.googleapis.com/auth/drive.file` *(minimum scope: visible app-created files only under `My Drive/PaisaBachao/Backups/{Daily,Weekly,Monthly,Manual}`)*
4. Create an **OAuth 2.0 Web Client ID**:
   - Add authorized redirect URI matching `GOOGLE_DRIVE_REDIRECT_URI`.
   - Copy Client ID and Client Secret into server environment variables (never frontend `.env`!).
5. Until those credentials are set, the app **honestly reports** Google Drive OAuth as unconfigured while **offline AES-256-GCM encrypted `.pbbackup` export & cross-device restore** work immediately!

---

## 4. Backup & Restore Security Model

- Encryption: **AES-256-GCM** with **PBKDF2-SHA256** (210,000 iterations, random 16-byte salt & 12-byte IV) + **SHA-256 integrity checksum**.
- **Cross-device recovery**: Uses the user's recovery passphrase (minimum 8 chars) — never a device-only key. Losing the passphrase makes decryption impossible.
- **Zero secrets in backups**: Recursive sanitizer strips `password`, `token`, `refreshToken`, `accessToken`, `apiKey`, `secret`, `serviceRole`, and `passphrase` fields before encryption.
- **Retention**: Defaults to last 7 daily, 4 weekly, 12 monthly backups; **manual backups are never auto-pruned**. Pruning runs only after a newer backup is verified.
- **Safe restore**: Always downloads a pre-restore safety snapshot before Merge or Replace, supports atomic rollback, and prevents duplicate entries by ID / `clientMutationId`.

---

## 5. Android Permissions & APK/AAB Build

Permissions declared in `android/app/src/main/AndroidManifest.xml`:
- `android.permission.INTERNET`
- `android.permission.RECORD_AUDIO` *(requested ONLY at runtime when user explicitly taps the microphone; never background listens, never stores raw audio)*
- Opt-in `NotificationListenerService` *(OFF by default; requires explicit disclosure consent, allowlisted payment/bank apps including **Bank of Baroda**, and system Notification Access permission)*
- **Zero SMS, Contacts, or Location permissions requested.**

Build debug APK (PowerShell on Windows with JDK 17):
```powershell
npm.cmd run build
node scripts/sync-android-assets.mjs
$env:JAVA_HOME = "C:\Users\Haris\.jdks\temurin-17"
& "C:\Users\Haris\.gradle\wrapper\dists\gradle-8.11.1-bin\bpt9gzteqjrbo1mjrsomdt32c\gradle-8.11.1\bin\gradle.bat" -p android testDebugUnitTest assembleDebug --offline
```
For Play Store AAB release: configure release keystore signing in `android/app/build.gradle.kts`, update `public/.well-known/assetlinks.json` with your real release SHA-256 fingerprint (never a placeholder), and run `bundleRelease`.

---

## 6. Estimated External API Costs

| Capability | Provider / Technology | Cost |
|---|---|---|
| Voice Parsing (EN/HI/HG/GU) | Deterministic local parser (`voiceParser.ts` + `voiceCommands.ts`) | **₹0** |
| Speech Recognition | Android `SpeechRecognizer` (on-device preferred) / Web Speech API | **₹0** |
| Receipt OCR | Tesseract.js (on-device browser OCR) | **₹0** |
| Encrypted Backups | Web Crypto AES-256-GCM + Google Drive API v3 (`drive.file`) | **₹0** (uses user's own Drive quota) |
| XLSX / CSV / JSON / PDF Export | Built-in zero-dependency writers + browser Print PDF | **₹0** |
| Cloud Auth & DB | Supabase Free Tier (up to 500MB DB / 50k MAU) | **₹0** (scales on Pro tier if needed) |

---

## 7. Rollback Instructions

To restore the repository cleanly to the pre-upgrade state (keeping `main` untouched at `424e438`):
```bash
git checkout rollback-before-voice-first-upgrade
```
Or inspect differences per commit on branch `feat/paisabachao-voice-first`.
Database migration `0006` is strictly additive and does not break V3 clients.
