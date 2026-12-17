# Android App Links, OAuth Return & Release Gate

> **No production change has been made yet.** Hosting `/.well-known/assetlinks.json` and updating Supabase Auth redirect URLs require explicit owner approval before publishing.

## 1. Required Hosted Endpoint

- **Package ID:** `in.paisabachao.app`
- **Hosted origin (default):** `https://paisabachao.railplus.in`
- **Required URL:** `https://paisabachao.railplus.in/.well-known/assetlinks.json`
- **Status in audit:** `404 Not Found` (not yet published — must be published with the **real** release signing SHA-256 before distributing a production APK).
- **Routing:** `vercel.json` already excludes `.json` paths from SPA HTML fallback rewrites (verified by `src/tests/vercelRouting.test.ts`).

### Generate `public/.well-known/assetlinks.json` (real fingerprint only)

Never commit a placeholder or fake SHA-256 fingerprint. Retrieve your actual signing certificate SHA-256 from:
- **Play App Signing:** Google Play Console → *App integrity* → *App signing key certificate* → SHA-256.
- **Local debug APK testing:**
  ```powershell
  & "C:\Users\Haris\.jdks\temurin-17\bin\keytool.exe" -list -v -keystore "$env:USERPROFILE\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
  ```

Then run:
```powershell
node scripts/generate-assetlinks.mjs `
  --pkg in.paisabachao.app `
  --sha256 "<REAL_SHA256_WITH_COLONS>" `
  --out public/.well-known/assetlinks.json
```

Verify the hosted response returns `HTTP 200`, `Content-Type: application/json`, and valid JSON with `delegate_permission/common.handle_all_urls` (no redirect).

## 2. Supabase Auth Redirect Allowlist

In Supabase Dashboard → *Authentication* → *URL Configuration* → *Redirect URLs*, ensure these exact HTTPS URLs are allowlisted (never `appassets.androidplatform.net`):
- `https://paisabachao.railplus.in/auth/callback`
- `https://paisabachao.railplus.in/reset-password`

## 3. Android 11+ Speech Recognition Visibility

`android/app/src/main/AndroidManifest.xml` declares `<queries>` for `android.speech.RecognitionService` so `SpeechRecognizer.isRecognitionAvailable()` works on Android 11+ (API 30+).
- Offline recognition is **preferred when installed**, NOT guaranteed.
- Audio may be processed by the device speech provider if an offline language pack is absent.
- The UI discloses this clearly in EN / HI / HG / GU and keeps the typed fallback prominent when mic permission is denied or unavailable.

## 4. Windows Fresh-Checkout Build Commands

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd run android:sync
cd android
$env:JAVA_HOME = "C:\Users\Haris\.jdks\temurin-17"
$env:ANDROID_HOME = "C:\Users\Haris\AppData\Local\Android\Sdk"
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug
```

## 5. Pending Physical-Device Checks (Require Real Phone + Test Account)

- Google OAuth sign-in → system browser → `https://paisabachao.railplus.in/auth/callback` → APK return
- Email verification link → APK return
- Password reset link → APK return
- Notification Access allow / revoke, logout with Guest Mode OFF (capture paused), account switch isolation
- Foreground eligible bank/UPI alert → live Review list + badge update → approve (synthetic alerts only)
- Real microphone allow / deny, speech recognition accuracy in EN/HI/HG/GU, typed fallback
- Two-device live sync (Web ↔ APK) with same test account after migration `0007` is applied on staging
