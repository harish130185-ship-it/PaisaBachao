export const ANDROID_WEBVIEW_APPASSETS_HOST = 'appassets.androidplatform.net';

export type AuthRedirectUrlsResult =
  | {
      ok: true;
      isNativeAndroid: boolean;
      callbackUrl: string;
      resetPasswordUrl: string;
    }
  | {
      ok: false;
      error: string;
    };

function normalizeHostedHttpsOrigin(raw?: string | null): string | null {
  const value = (raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === ANDROID_WEBVIEW_APPASSETS_HOST || host === 'localhost' || host === '127.0.0.1') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves OAuth, email verification, and password reset return URLs.
 * - Web / PWA browsers keep the existing window.location.origin flow unchanged.
 * - Android APK wrapper strictly uses a verified hosted HTTPS callback origin (for
 *   system browser + Android App Link return) and NEVER sends appassets.androidplatform.net.
 */
export function resolveAuthRedirectUrls(params: {
  isAndroidApp: boolean;
  webOrigin: string;
  hostedAndroidOrigin?: string | null;
  envPublicAppUrl?: string | null;
}): AuthRedirectUrlsResult {
  if (!params.isAndroidApp) {
    const origin = params.webOrigin.replace(/\/+$/, '');
    return {
      ok: true,
      isNativeAndroid: false,
      callbackUrl: `${origin}/auth/callback`,
      resetPasswordUrl: `${origin}/reset-password`,
    };
  }

  const hostedOrigin =
    normalizeHostedHttpsOrigin(params.hostedAndroidOrigin) ??
    normalizeHostedHttpsOrigin(params.envPublicAppUrl);

  if (!hostedOrigin) {
    return {
      ok: false,
      error:
        'Android sign-in return URL is not configured. Configure a hosted HTTPS domain with verified App Links (never appassets.androidplatform.net).',
    };
  }

  return {
    ok: true,
    isNativeAndroid: true,
    callbackUrl: `${hostedOrigin}/auth/callback`,
    resetPasswordUrl: `${hostedOrigin}/reset-password`,
  };
}

/**
 * Validates that an external OAuth/auth URL uses HTTPS before launching the system browser.
 */
export function isSafeExternalAuthUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() !== ANDROID_WEBVIEW_APPASSETS_HOST;
  } catch {
    return false;
  }
}
