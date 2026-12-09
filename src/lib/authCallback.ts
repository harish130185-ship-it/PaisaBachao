import type { Session } from '@supabase/supabase-js';

export interface ParsedCallbackParams {
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
  code: string | null;
  type: string | null;
  accessToken: string | null;
  refreshToken: string | null;
}

export type AuthCallbackOutcome =
  | { status: 'authenticated'; redirectTo: '/app' | '/reset-password'; session: Session }
  | { status: 'error'; message: string };

export interface AuthCallbackClient {
  getSession: () => Promise<{ data: { session: Session | null }; error: { message: string } | null }>;
  exchangeCodeForSession?: (
    code: string,
  ) => Promise<{ data: { session: Session | null }; error: { message: string } | null }>;
  setSession?: (tokens: {
    access_token: string;
    refresh_token: string;
  }) => Promise<{ data: { session: Session | null }; error: { message: string } | null }>;
}

export function parseAuthCallbackParams(search: string, hash: string): ParsedCallbackParams {
  const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashClean = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashClean);

  const pick = (key: string): string | null => {
    const val = queryParams.get(key) ?? hashParams.get(key);
    return val && val.trim() ? val.trim() : null;
  };

  return {
    error: pick('error'),
    errorCode: pick('error_code'),
    errorDescription: pick('error_description'),
    code: pick('code'),
    type: pick('type'),
    accessToken: pick('access_token'),
    refreshToken: pick('refresh_token'),
  };
}

export function hasOAuthCallbackParams(search: string, hash: string): boolean {
  const parsed = parseAuthCallbackParams(search, hash);
  return Boolean(
    parsed.code ||
      parsed.error ||
      parsed.errorCode ||
      parsed.errorDescription ||
      parsed.accessToken,
  );
}

export function toReadableAuthError(raw?: string | null, code?: string | null): string {
  const combined = `${code || ''} ${raw || ''}`.toLowerCase();

  if (combined.includes('access_denied') || combined.includes('denied access')) {
    return 'Google sign-in was cancelled. Tap Retry to try again or continue as Guest.';
  }
  if (combined.includes('otp_expired') || combined.includes('expired')) {
    return 'This sign-in link has expired. Please go back to Login and try again.';
  }
  if (combined.includes('redirect_uri') || combined.includes('redirect')) {
    return 'Sign-in redirect configuration did not match. Please try again or continue as Guest.';
  }
  if (combined.includes('pkce') || combined.includes('code verifier')) {
    return 'Sign-in session expired in this browser tab. Tap Retry or start a fresh Google sign-in.';
  }

  const cleaned = (raw || '').trim();
  if (cleaned) {
    return cleaned.replace(/\+/g, ' ');
  }
  return 'Could not complete sign-in. Please tap Retry or continue as Guest.';
}

export async function resolveAuthCallback(params: {
  client: AuthCallbackClient | null;
  search: string;
  hash: string;
}): Promise<AuthCallbackOutcome> {
  const parsed = parseAuthCallbackParams(params.search, params.hash);

  if (parsed.error || parsed.errorDescription || parsed.errorCode) {
    return {
      status: 'error',
      message: toReadableAuthError(
        parsed.errorDescription || parsed.error,
        parsed.errorCode || parsed.error,
      ),
    };
  }

  if (!params.client) {
    return {
      status: 'error',
      message: 'Cloud sign-in is currently unavailable. Please retry or continue as Guest.',
    };
  }

  const redirectTo: '/app' | '/reset-password' =
    parsed.type === 'recovery' ? '/reset-password' : '/app';

  try {
    const first = await params.client.getSession();
    if (first.error) {
      return {
        status: 'error',
        message: toReadableAuthError(first.error.message),
      };
    }

    if (first.data.session) {
      return {
        status: 'authenticated',
        redirectTo,
        session: first.data.session,
      };
    }

    if (parsed.code && params.client.exchangeCodeForSession) {
      const exchanged = await params.client.exchangeCodeForSession(parsed.code);
      if (exchanged.error) {
        return {
          status: 'error',
          message: toReadableAuthError(exchanged.error.message),
        };
      }
      if (exchanged.data.session) {
        return {
          status: 'authenticated',
          redirectTo,
          session: exchanged.data.session,
        };
      }
    }

    if (parsed.accessToken && parsed.refreshToken && params.client.setSession) {
      const restored = await params.client.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (restored.error) {
        return {
          status: 'error',
          message: toReadableAuthError(restored.error.message),
        };
      }
      if (restored.data.session) {
        return {
          status: 'authenticated',
          redirectTo,
          session: restored.data.session,
        };
      }
    }

    return {
      status: 'error',
      message: 'Sign-in session could not be verified. Please tap Retry or sign in again.',
    };
  } catch (err) {
    return {
      status: 'error',
      message: toReadableAuthError(err instanceof Error ? err.message : null),
    };
  }
}
