import { describe, expect, it } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import {
  hasOAuthCallbackParams,
  parseAuthCallbackParams,
  resolveAuthCallback,
  type AuthCallbackClient,
} from '@/lib/authCallback';

const fakeSession = {
  access_token: 'tok',
  refresh_token: 'ref',
  user: { id: 'u1', email: 'test@example.com' },
} as unknown as Session;

describe('authCallback resolution', () => {
  it('parses query and hash OAuth parameters and surfaces readable errors', async () => {
    const parsed = parseAuthCallbackParams(
      '?error=access_denied&error_description=User+cancelled',
      '',
    );
    expect(parsed.error).toBe('access_denied');

    const outcome = await resolveAuthCallback({
      client: null,
      search: '?error=access_denied&error_description=User+denied+access',
      hash: '',
    });

    expect(outcome.status).toBe('error');
    if (outcome.status === 'error') {
      expect(outcome.message.toLowerCase()).toContain('cancelled');
    }
  });

  it('never silently fails when client is null or session is missing', async () => {
    const noClient = await resolveAuthCallback({
      client: null,
      search: '',
      hash: '',
    });
    expect(noClient.status).toBe('error');

    const emptySessionClient: AuthCallbackClient = {
      getSession: async () => ({ data: { session: null }, error: null }),
    };
    const noSession = await resolveAuthCallback({
      client: emptySessionClient,
      search: '',
      hash: '',
    });
    expect(noSession.status).toBe('error');
  });

  it('exchanges PKCE code and redirects authenticated users cleanly', async () => {
    const pkceClient: AuthCallbackClient = {
      getSession: async () => ({ data: { session: null }, error: null }),
      exchangeCodeForSession: async (code) => ({
        data: { session: code === 'valid-code' ? fakeSession : null },
        error: code === 'valid-code' ? null : { message: 'Invalid code' },
      }),
    };

    const ok = await resolveAuthCallback({
      client: pkceClient,
      search: '?code=valid-code',
      hash: '',
    });
    expect(ok.status).toBe('authenticated');
    if (ok.status === 'authenticated') {
      expect(ok.redirectTo).toBe('/app');
    }

    const recovery = await resolveAuthCallback({
      client: {
        getSession: async () => ({ data: { session: fakeSession }, error: null }),
      },
      search: '?type=recovery',
      hash: '',
    });
    expect(recovery.status).toBe('authenticated');
    if (recovery.status === 'authenticated') {
      expect(recovery.redirectTo).toBe('/reset-password');
    }
  });

  it('detects root Site URL OAuth fallback parameters so /?code=... forwards to /auth/callback', () => {
    expect(hasOAuthCallbackParams('?code=e730b6cd-ad74-4e99-a02e-ddf2bb8b2f42', '')).toBe(true);
    expect(hasOAuthCallbackParams('?error=access_denied', '')).toBe(true);
    expect(hasOAuthCallbackParams('', '#access_token=abc')).toBe(true);
    expect(hasOAuthCallbackParams('', '')).toBe(false);
  });
});
