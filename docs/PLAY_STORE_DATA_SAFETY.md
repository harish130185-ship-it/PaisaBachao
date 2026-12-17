# PaisaBachao V3 — Google Play User Data & Data Safety Disclosures

Reference policy: [Google Play User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311)

This checklist maps the actual implemented behavior of PaisaBachao's Android wrapper (`android/`) and Web/PWA codebase to Google Play Console requirements for a Play Store release.

---

## 1. Prominent In-App Disclosure & Affirmative Consent (`NotificationListenerService`)

Implemented in `src/components/settings/NotificationAccessSettingsCard.tsx` (shown **only** inside the native Android wrapper; web/PWA browsers never display fake access):

- **Default state**: Strictly **OFF** (`disclosure_consented = false`, `listener_enabled = false`, `selected_sources = empty`).
- **Placement & timing**: Displayed inside the app immediately **before** recording consent or opening `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`.
- **What is disclosed clearly**:
  - Data accessed: Notifications strictly from the **user-selected** supported payment/bank apps (Google Pay, PhonePe, Paytm, BHIM UPI, Amazon Pay, CRED, HDFC Bank, ICICI Bank, SBI, Axis Bank, Kotak Bank), including while the app is closed.
  - Purpose: On-device parsing of clear, successful outgoing payments into local pending suggestions under **Expenses → Review Transactions**. Nothing touches budgets, reports, or Supabase until the user explicitly taps **Approve**.
  - Excluded / never stored: OTPs, verification codes, SMS/chat apps, incoming credits, refunds, failed/pending alerts, payment requests, raw notification text, account/card numbers, and full UPI IDs are never stored, logged, or uploaded.
  - Background behavior & revocation: User can pause detection, edit selected apps, clear pending suggestions, or revoke Android Notification Access in system settings at any time.
  - Privacy Policy link: Links directly to `/privacy` inside the disclosure dialog.
- **Affirmative consent**: Requires tapping **"I Agree & Open Android Settings"**. Tapping **"Not Now"**, dismissing, or pressing Back does **not** record consent or open system settings.

---

## 2. Least-Privilege Android Manifest Summary

File: `android/app/src/main/AndroidManifest.xml`

- **Permissions requested**: Only `android.permission.INTERNET`.
- **Sensitive permissions NOT requested**: No `READ_SMS`, `RECEIVE_SMS`, `READ_CONTACTS`, `ACCESS_FINE_LOCATION`, or background location.
- **Service declaration**: `PaymentNotificationListenerService` bound with `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`.
- **Backup & transport hardening**:
  - `android:allowBackup="false"`
  - `android:dataExtractionRules="@xml/data_extraction_rules"` (excludes `sharedpref` and `database` from cloud backup and device transfer)
  - `android:usesCleartextTraffic="false"`
  - WebView disables `allowFileAccess`, `allowContentAccess`, mixed content, and keeps external URLs outside the JS bridge.

---

## 3. Data Safety Form Guidance (Play Console)

| Data Type | Collected off-device? | Shared with third parties? | Ephemeral / Storage Details | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Raw Notification Text (Selected Payment/Bank Apps)** | **No** (parsed strictly on-device, discarded immediately after parsing) | **No** | Processed in memory only; never stored, logged, or uploaded. Verify Play Console nuance: on-device-only processing that never leaves the device is excluded from "collection", whereas approved expense entries uploaded to Supabase are declared below. | App functionality (opt-in expense suggestions) |
| **Sanitized Pending Suggestions (Amount, safe merchant, source app, time, category, SHA-256 refHash prefix)** | **No** while pending (device-local `SharedPreferences` / `localStorage`, scoped per profile/guest) | **No** | Stored locally per active profile until approved, ignored, cleared, or signed out (authenticated drafts cleared on sign-out). | App functionality |
| **Financial Info — User-Approved Expense Entries** | **Optional** (only if signed into Supabase cloud account **and** user taps Approve; Guest Mode stays local-only) | **No** (stored privately in user's Supabase DB protected by RLS; shared only if user explicitly selects Family visibility) | Encrypted in transit (HTTPS) & removable via Delete Expense / Delete Account. | App functionality (budgeting, reports, sync) |
| **Personal Info — Name, Email** | **Optional** (only for Supabase sign-in / contact form; Guest Mode requires none) | **No** | Encrypted in transit (HTTPS); exportable (JSON/CSV) and deletable via **Settings → Delete My Account**. | Account management & app functionality |
| **Photos / Files — Bill Scan Images** | **Optional** (OCR runs locally via Tesseract.js; image uploaded only if user explicitly opts in) | **No** | Private Supabase Storage bucket scoped to `auth.uid()`; deleted on account deletion. | App functionality |

### Security Practices Assertions
- **Data encrypted in transit**: Yes (HTTPS / Supabase TLS, `usesCleartextTraffic="false"`).
- **Users can request data deletion**: Yes — in-app **Settings → Delete My Account** (plus contact page). Note: Google Play also requires a public web URL where signed-in users can request account/data deletion if not inside the app.
- **No ads / no ad-tracking SDKs / no selling of user data**.

---

## 4. Play Console App Content Checklist (Before Release)
1. Host the updated `/privacy` page on your live public HTTPS domain and link it in **Play Console → App content → Privacy policy**.
2. Provide a public account-deletion request URL/instructions matching the in-app **Settings → Delete My Account** flow.
3. Submit the **Notification Access / Sensitive Permission** justification explaining core personal-expense tracking (user-initiated, opt-in, selected payment/bank apps only, local-only parsing, review before saving).
4. Record a short screen-capture video on a physical Android device showing:
   - Feature OFF by default in Settings
   - Prominent In-App Disclosure dialog with Privacy Policy link
   - User tapping **"I Agree & Open Android Settings"** and enabling Notification Access
   - Selecting payment/bank apps
   - Receiving a payment alert → appearing in **Expenses → Review Transactions** (not yet in budget/reports)
   - User tapping **Approve** (or **Ignore**) and toggling feature OFF / revoking access.
5. Re-confirm final Play Console answers directly against the release APK/AAB binary before publishing (note: `android/app/build.gradle.kts` currently has `targetSdk = 35` and `compileSdk = 36`; check the latest Play target API requirement at submission time).

---

## 5. Android App Link Auth Return Prerequisites (Before Release APK)
Google OAuth, email verification, and password reset in the Android wrapper **never** redirect to `appassets.androidplatform.net`. They use the system browser + hosted HTTPS callback + verified Android App Links (`android:autoVerify="true"` on `/auth/callback` and `/reset-password`):

1. Configure `APP_LINK_HOST` (Gradle property, defaults to `paisabachao.railplus.in`) and optionally `VITE_PUBLIC_APP_URL` to match your live HTTPS web origin.
2. Host `https://<APP_LINK_HOST>/.well-known/assetlinks.json` (`Content-Type: application/json`) using the **real** release keystore / Play App Signing SHA-256 fingerprint for package `in.paisabachao.app`. Do **not** commit placeholder fingerprints.
3. Add `https://<APP_LINK_HOST>/auth/callback` and `https://<APP_LINK_HOST>/reset-password` to **Supabase → Authentication → URL Configuration → Redirect URLs**.
4. Verify App Link association on a real Android phone via `adb shell pm get-app-links in.paisabachao.app`.
