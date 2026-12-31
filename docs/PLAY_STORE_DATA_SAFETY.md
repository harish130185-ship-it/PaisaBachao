# PaisaBachao — Google Play Policy, User Data & Data Safety Audit

Reference policy: [Google Play User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311)

This document maps the **actual implemented behavior** of PaisaBachao's Android wrapper (`android/`) and Web/PWA codebase (`src/`, `server/`, `supabase/`) to Google Play Console requirements. It does **not** certify Play Store approval; items requiring live hosting, Play Console inputs, backend deployment, or physical-device verification are explicitly marked **PENDING**.

---

## 1. Android Manifest & Runtime Permissions Summary

File: `android/app/src/main/AndroidManifest.xml` (verified with `targetSdk = 36`, `compileSdk = 36`, `minSdk = 24`, `applicationId = in.paisabachao.app`)

- **Requested permissions**:
  - `android.permission.INTERNET` (normal permission — Supabase Auth/DB/Storage, Google Fonts, Tesseract OCR language assets when scanning bills, optional backend APIs)
  - `android.permission.RECORD_AUDIO` (dangerous runtime permission — requested only when the user taps the microphone action in `VoiceEntrySheet`)
  - `android.permission.POST_NOTIFICATIONS` (runtime permission on Android 13+ / API 33+ — requested only when the user enables mobile reminders/alerts in Settings or Bills; used solely for local on-device bill, budget, wishlist, and optional payment draft notifications)
  - `android.permission.RECEIVE_BOOT_COMPLETED` (normal permission — restores locally scheduled bill reminder alarms after device reboot; no exact alarm permission requested)
  - Merged automatically from `androidx.core:1.15.0`: `in.paisabachao.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (signature-level internal permission)
- **Package visibility (`<queries>`)**:
  - `android.speech.RecognitionService` (required on Android 11+ / API 30+ to detect device speech recognition availability)
- **Special access service**:
  - `PaymentNotificationListenerService` bound with `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE` (OFF by default; user enables manually in Android Settings)
- **Sensitive permissions NOT requested**:
  - No `READ_SMS`, `RECEIVE_SMS`, `READ_CONTACTS`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `CAMERA` (bill scanner uses `<input type="file" capture="environment">`), `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, or `READ_MEDIA_IMAGES`.
- **Backup, transport & WebView hardening**:
  - `android:allowBackup="false"`
  - `android:dataExtractionRules="@xml/data_extraction_rules"` and `android:fullBackupContent="@xml/backup_rules"` exclude `sharedpref` and `database`. Note: WebView `localStorage`/IndexedDB data lives under app storage (`app_webview/`), not `sharedpref`/`database`, so confirm Android 12+ device-to-device transfer behavior on a real device if local guest/cache exclusion is required.
  - `android:usesCleartextTraffic="false"`
  - `WebView.setWebContentsDebuggingEnabled(isDebuggable)` (`false` in release builds)
  - WebView sets `allowFileAccess = false`, `allowContentAccess = false`, `mixedContentMode = MIXED_CONTENT_NEVER_ALLOW`, `setSupportMultipleWindows(false)`, and routes external URLs outside the JS bridge to the system browser.

---

## 2. Prominent In-App Disclosures

### A. Optional Payment Notification Access (`NotificationListenerService`)
Implemented in `src/components/settings/NotificationAccessSettingsCard.tsx` (shown **only** inside the native Android wrapper; hidden in web/PWA browsers):

- **Default state**: Strictly **OFF** (`disclosure_consented = false`, `listener_enabled = false`, `selected_sources = empty`).
- **Timing & consent**: Displayed inside the app **before** recording consent or opening `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`. Requires tapping **"I Agree & Open Android Settings"**. Tapping **"Not Now"**, dismissing, or pressing Back does not record consent or open system settings.
- **Supported payment/bank apps (12 in `SupportedPaymentSources.kt`)**: Google Pay, PhonePe, Paytm, BHIM UPI, Amazon Pay, CRED, HDFC Bank, ICICI Bank, SBI, Axis Bank, Kotak Bank, Bank of Baroda.
- **Data accessed & exclusions**: Notifications strictly from user-selected payment/bank apps (including while closed), parsed on-device in memory only. OTPs, verification codes, SMS/chat apps, incoming credits, refunds, failed/pending alerts, and payment requests are ignored. Raw notification text, OTPs, account/card numbers, and full UPI IDs are never stored, logged, or uploaded. Only a 24-hex-char (96-bit) one-way SHA-256 digest prefix of a verified payment reference (e.g., UTR) is stored locally for duplicate merging.
- **Minor UI wording note**: `NotificationAccessSettingsCard.tsx` mentions "one-way SHA-256 hash", whereas the code stores a 24-hex-char SHA-256 digest prefix (accurately described in `/privacy`).

### B. Microphone / Voice Entry (`RECORD_AUDIO`)
Implemented in `src/components/voice/VoiceEntrySheet.tsx` (native Android `SpeechRecognizer` + optional `TextToSpeech`) and `src/components/expenses/QuickExpenseSheet.tsx` (Web Speech API fallback when exposed by browser):

- `VoiceEntrySheet.tsx` displays localized EN/HI/HG/GU disclosures explaining that on-device recognition is **preferred, not guaranteed** (audio may be sent to the device's speech recognition provider if an offline pack is unavailable) and that PaisaBachao does not store raw audio.
- **Audit finding 1**: Opening the mic button from `AppShell.tsx` passes `autoStartListening`, so Android's `RECORD_AUDIO` prompt triggers immediately as the sheet opens rather than after an explicit pre-prompt button tap inside the sheet. Consider showing the disclosure before requesting `RECORD_AUDIO` if Play reviewers request a separate pre-permission confirmation.
- **Audit finding 2**: `QuickExpenseSheet.tsx` shows its browser speech disclosure only *after* tapping Speak (`setVoiceDisclosed(true)` alongside `rec.start()`), and does not route through the native Android bridge.

---

## 3. Actual Data Collection & Data Safety Form Mapping

| Data Type | Collected Off-Device? | Shared with Third Parties? | Storage / Ephemeral Details | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Account Info — Name, Email, Auth ID, Optional Avatar URL** | **Optional** (Supabase Auth via Google OAuth or email/password; Guest Mode requires none) | No (processed by Supabase as backend infrastructure; Google if using Google Sign-In) | Encrypted in transit (HTTPS/TLS). Stored in `auth.users` & `public.profiles` protected by RLS. | Account management & sync |
| **Optional Profile Details — City, 6-digit PIN code, Language, Currency, Timezone, Budget & UI preferences** | **Optional** (when signed into Supabase; local-only in Guest Mode) | No | Protected by RLS in `public.profiles`. | App functionality & store filtering |
| **Financial Info — Expenses, Incomes, Savings Goals, Finance Accounts, Udhar Ledger, Recurring Rules, Bill Reminders & History** | **Optional** (when signed into Supabase; Guest Mode stays local-only in `localStorage`) | No (shared only within a user-created Family Group if user selects Family visibility) | Encrypted in transit (HTTPS/TLS). User-deletable or removable via account deletion (`ON DELETE CASCADE`). | Personal budgeting, tracking & sync |
| **Shopping & Reference Data — Lists, Items, Price Quotes, Price History, Saved Comparisons, Wishlist, Recharge Plans, Offers** | **Optional** (when signed into Supabase; local-only in Guest Mode) | No | Protected by RLS; cascades on account deletion. | App functionality |
| **Raw Notification Text (Selected Payment/Bank Apps)** | **No** (on-device memory only; discarded immediately after parsing) | No | Never stored, logged, or uploaded. Only approved expense entries sync to Supabase. | Opt-in expense suggestions |
| **Sanitized Pending Suggestions (Amount, safe merchant, source app, time, category, 24-char SHA-256 refHash prefix)** | **No** while pending (device-local `SharedPreferences` / `localStorage`, scoped per profile/guest) | No | Authenticated drafts cleared on sign-out; cleared on user action. | App functionality |
| **Voice Audio / Speech Recognition** | **Not to PaisaBachao servers**; **may be sent to device speech provider** if offline pack is unavailable | Only to the user's Android/browser speech provider when online recognition is invoked | `SpeechRecognizer` requests `EXTRA_PREFER_OFFLINE = true` (preferred, not guaranteed). PaisaBachao stores no raw audio; only parsed transaction drafts/entries may be saved. | Voice expense entry |
| **Photos / Files — Bill Scan Images** | **Optional** (OCR runs in WebView/browser via Tesseract.js; image uploaded only if user explicitly checks opt-in toggle) | No (note: Tesseract.js may fetch OCR language/worker files over HTTPS from its CDN if not self-hosted) | Private Supabase Storage bucket `bill-uploads/<user_id>/...`; deleted on account deletion (edge function deletes up to default list page size — 100 files). | Local OCR & optional private bill backup |
| **Encrypted Backups & Google Drive Metadata** | **Optional** (AES-256-GCM `.pbbackup` encrypted client-side; optional server Google Drive OAuth uses `drive.file` scope) | Google Drive only when user explicitly connects Drive | When server OAuth is configured, `backup_oauth_tokens` stores server-encrypted refresh token (no client RLS policies) and `backup_connections` stores connected Google email. Currently **not configured** in default `.env` keys. | Backup & restore |
| **Public Contact Form — Name, Email, Subject, Message** | **Optional** (only if user submits `/contact`) | No | Stored in `public.contact_messages` via `POST /api/contact`. `user_id` uses `ON DELETE SET NULL` — message/email rows remain unless purged manually. | Customer support |
| **External Web Metadata (Fonts)** | Standard HTTP request metadata (IP/User-Agent) sent to `fonts.googleapis.com` / `fonts.gstatic.com` | Google Fonts | Loaded by `index.html`. | Typography |
| **Ads / Analytics / Crash SDKs** | **None present** in `package.json` or `android/app/build.gradle.kts` | No | No ad SDKs, no tracking pixels, no third-party analytics SDKs. | N/A |

### Security Practices Assertions
- **Data encrypted in transit**: Yes (HTTPS / TLS; `android:usesCleartextTraffic="false"`).
- **No selling of user data / no ad SDKs**.
- **Verify Play Console answers carefully**: Disclose Google/Supabase infrastructure roles, speech provider processing when offline pack is unavailable, optional Drive backup, and optional bill image upload accurately in the Play Data Safety questionnaire.

---

## 4. Account Deletion Audit (In-App & Public Web)

- **In-app deletion**: **IMPLEMENTED** — `Settings → Delete My Account` (`src/pages/app/SettingsPage.tsx` → `AuthContext.deleteAccount()`) calls `DELETE /api/account` (`server/src/lib/deleteAccount.ts`) with fallback to Supabase Edge Function `delete-account` (`supabase/functions/delete-account/index.ts`). Both now recursively purge `bill-uploads/<user_id>/` using 100-object pagination (including subfolders), delete `public.contact_messages` rows tied to `user_id`, and delete `auth.users` (cascading to `profiles` and user-owned tables).
  - **Guest reset**: `clearGuestLocalData()` now removes `paisabachao-v2-guest`, `paisabachao-v3-ui-prefs:guest`, `paisabachao-v3-review-drafts:guest`, `paisabachao-v3-review-approved-refs:guest`, notification dedupe keys, and Android native pending drafts.
  - **Synthetic test verified**: `src/tests/accountDeletion.test.ts` tests >100 paginated files (237 files across root + subfolder), cross-user isolation, `contact_messages` cleanup, and honest error handling with synthetic data only.
  - **Audit gap A (Backend deployment)**: Live deployment/verification of `delete-account` Edge Function or `DELETE /api/account` (`SUPABASE_SECRET_KEY`) on production is **PENDING** (production Supabase was not modified).
- **Public web account deletion URL**: **IMPLEMENTED IN CODE** — `/delete-account` (`src/pages/public/DeleteAccountPage.tsx`, linked from `/privacy`, footer, and Settings) is publicly reachable without signing in, explains instant in-app deletion, and submits unauthenticated requests to `public.contact_messages` (via `POST /api/contact`, falling back to Supabase publishable-key insert if `/api/contact` is unavailable on static SPA hosting).
  - **PENDING (live ops)**: Hosting/deploying `/delete-account`, confirming live human monitoring/SLA for `contact_messages` (or setting `VITE_SUPPORT_EMAIL` to a monitored inbox), and entering `https://paisabachao.railplus.in/delete-account` in Play Console.

---

## 5. Privacy Policy (`/privacy`) Audit

File: `src/pages/public/StaticPages.tsx`

Updated December 31, 2026 to cover:
1. Expanded **Data Collected** list across all actual tables and features.
2. **Microphone / Voice Entry** disclosure (`RECORD_AUDIO`, offline preferred not guaranteed, device speech provider, optional `TextToSpeech`).
3. **Optional Mobile & Browser Notifications** disclosure (`POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, lock-screen `VISIBILITY_PRIVATE` + generic public text by default, `Hide financial amounts`, pause/sign-out/account-switch clearing, per-device OS permissions).
4. **Optional Encrypted Backups & Google Drive (`drive.file`)** disclosure.
5. **Third-party service providers** (Supabase, Google OAuth/Fonts/optional Drive, device speech provider, Tesseract.js CDN assets) and zero ads/analytics/crash SDKs.
6. **Data retention, export, and public deletion instructions** linking directly to `/delete-account` and `/contact`.
7. `NotificationAccessSettingsCard.tsx` updated to accurately state `"24-character one-way SHA-256 digest prefix"`.

- **PENDING (owner confirmation)**: Confirm final legal entity / data controller name and monitored support email (`VITE_SUPPORT_EMAIL`) before publishing.

---

## 6. Financial Features Declaration (Play Console)

- **Actual features**: Personal/household expense tracking, budgeting, savings goals, bill/EMI reminders (tracking only), personal informal Udhar ledger (manual tracking only), grocery comparison, bill OCR, optional family expense sharing.
- **Not provided**: No bank account linking, no UPI/card payment processing, no lending/loan origination, no credit scoring, no investments/brokerage, no crypto, no insurance, no remittance, no stored-value wallet.
- **Action (PENDING)**: Complete **Play Console → App content → Financial features** using the exact categories shown in Play Console at submission time, matching the budgeting/tracking-only behavior above.

---

## 7. Android 16 & Play Release Gate Checklist

- [x] `applicationId = in.paisabachao.app`, `compileSdk = 36`, `targetSdk = 36`
- [x] Edge-to-edge UI (`enableEdgeToEdge()`, system bar/cutout/IME inset handling with `WindowInsetsCompat.CONSUMED`, no deprecated `android:statusBarColor` in `themes.xml`)
- [x] 16 KB page size check: pure Kotlin/Java WebView wrapper — verify 0 `.so` native libraries in release APK/AAB
- [x] No orientation lock (`screenOrientation` / `resizeableActivity="false"` absent)
- [ ] **PENDING**: Upload keystore / signing environment variables (`android/keystore.properties` or `PAISABACHAO_*` env vars) for signed release AAB
- [ ] **PENDING**: Public `https://paisabachao.railplus.in/.well-known/assetlinks.json` with real Play App Signing SHA-256 certificate fingerprint
- [ ] **PENDING**: Supabase Auth redirect allowlist (`https://paisabachao.railplus.in/auth/callback` & `/reset-password`) — requires owner approval
- [ ] **PENDING**: Physical Android device E2E test (login, Google OAuth, password reset, App Links, voice Save/Undo, expense calculator, notification consent/review + demo video for Play Console, Web–Mobile sync, offline retry, keyboard/edge-to-edge)
- [ ] **PENDING**: Deploy updated `/delete-account` & `/privacy` pages, deploy `delete-account` Edge Function / backend, confirm live monitoring of `contact_messages` (or set `VITE_SUPPORT_EMAIL`), Play Data Safety form, Financial Features declaration, and Notification Access sensitive-permission justification video
