import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAndroidBridgeStatus } from '@/lib/androidBridge';
import {
  clearNativeGoogleCredentialState,
  isNativeGoogleAuthBridgeAvailable,
  requestNativeGoogleIdToken,
  resetNativeGoogleAuthBridgeStateForTests,
  toReadableNativeGoogleSupabaseError,
} from '@/lib/nativeGoogleAuth';

interface MockPort {
  postMessage: (msg: string) => void;
  onmessage: ((ev: { data?: unknown }) => void) | null;
}

describe('nativeGoogleAuth WebMessageListener bridge', () => {
  afterEach(() => {
    resetNativeGoogleAuthBridgeStateForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns clear error when native auth bridge is unavailable', async () => {
    vi.stubGlobal('window', {
      setTimeout,
      clearTimeout,
    });
    expect(isNativeGoogleAuthBridgeAvailable()).toBe(false);
    const res = await requestNativeGoogleIdToken();
    expect(res.status).toBe('error');
    if (res.status === 'error') {
      expect(res.code).toBe('bridge_unavailable');
    }
    expect(await clearNativeGoogleCredentialState()).toBe(false);
  });

  it('resolves ID token + nonce only for matching requestId and ignores stale replies', async () => {
    const sent: Array<{ type: string; requestId: string }> = [];
    const unrelatedEvents: unknown[] = [];

    const port: MockPort = {
      onmessage: (ev) => {
        unrelatedEvents.push(ev.data);
      },
      postMessage: (raw) => {
        const msg = JSON.parse(raw) as { type: string; requestId: string };
        sent.push(msg);
      },
    };

    vi.stubGlobal('window', {
      PaisaBachaoAuth: port,
      setTimeout,
      clearTimeout,
    });

    const promise = requestNativeGoogleIdToken();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.type).toBe('google_sign_in');
    expect(sent[0]?.requestId).toMatch(/^[0-9a-f]{32}$/);

    // Duplicate concurrent tap must return busy without posting a second request
    const duplicate = await requestNativeGoogleIdToken();
    expect(duplicate.status).toBe('busy');
    expect(sent).toHaveLength(1);

    // Mismatched requestId is ignored and forwarded to previous listener safely
    port.onmessage?.({
      data: JSON.stringify({
        type: 'google_sign_in_result',
        requestId: 'stale-request-id-0000',
        status: 'success',
        idToken: 'wrong-token',
        nonce: 'wrong-nonce',
      }),
    });
    expect(unrelatedEvents).toHaveLength(1);

    // Matching reply resolves cleanly
    port.onmessage?.({
      data: JSON.stringify({
        type: 'google_sign_in_result',
        requestId: sent[0]?.requestId,
        status: 'success',
        idToken: 'header.payload.sig',
        nonce: 'raw-nonce-hex',
      }),
    });

    const result = await promise;
    expect(result).toEqual({
      status: 'success',
      idToken: 'header.payload.sig',
      nonce: 'raw-nonce-hex',
    });
  });

  it('handles cancellation, missing token/nonce, and timeout cleanly', async () => {
    vi.useFakeTimers();
    const sent: Array<{ type: string; requestId: string }> = [];
    const port: MockPort = {
      onmessage: null,
      postMessage: (raw) => {
        sent.push(JSON.parse(raw) as { type: string; requestId: string });
      },
    };
    vi.stubGlobal('window', {
      PaisaBachaoAuth: port,
      setTimeout,
      clearTimeout,
    });

    // Cancellation
    const cancelPromise = requestNativeGoogleIdToken();
    port.onmessage?.({
      data: JSON.stringify({
        type: 'google_sign_in_result',
        requestId: sent[0]?.requestId,
        status: 'cancelled',
        message: 'Google sign-in was cancelled.',
      }),
    });
    expect(await cancelPromise).toEqual({
      status: 'cancelled',
      message: 'Google sign-in was cancelled.',
    });

    // Missing nonce must fail closed
    const badSuccessPromise = requestNativeGoogleIdToken();
    port.onmessage?.({
      data: JSON.stringify({
        type: 'google_sign_in_result',
        requestId: sent[1]?.requestId,
        status: 'success',
        idToken: 'header.payload.sig',
        nonce: '',
      }),
    });
    const badSuccess = await badSuccessPromise;
    expect(badSuccess.status).toBe('error');

    // Timeout
    const timeoutPromise = requestNativeGoogleIdToken({ timeoutMs: 500 });
    vi.advanceTimersByTime(500);
    const timedOut = await timeoutPromise;
    expect(timedOut.status).toBe('error');
    if (timedOut.status === 'error') {
      expect(timedOut.code).toBe('timeout');
    }
  });

  it('sends google_sign_out and parses nativeGoogleAuth metadata in getAndroidBridgeStatus', async () => {
    const port: MockPort = {
      onmessage: null,
      postMessage: (raw) => {
        const msg = JSON.parse(raw) as { type: string; requestId: string };
        queueMicrotask(() => {
          port.onmessage?.({
            data: JSON.stringify({
              type: 'google_sign_out_result',
              requestId: msg.requestId,
              status: 'success',
            }),
          });
        });
      },
    };

    vi.stubGlobal('window', {
      PaisaBachaoAuth: port,
      PaisaBachaoAndroid: {
        getBridgeInfo: () =>
          JSON.stringify({
            platform: 'android',
            version: 4,
            hostedOrigin: 'https://paisabachao.railplus.in',
            nativeGoogleAuthAvailable: true,
            nativeGoogleAuthConfigured: false,
            notificationAccessGranted: false,
            disclosureConsented: false,
            listenerEnabled: false,
            selectedSourceIds: [],
            pendingCount: 0,
          }),
      },
      setTimeout,
      clearTimeout,
    });

    const status = getAndroidBridgeStatus();
    expect(status?.nativeGoogleAuthAvailable).toBe(true);
    expect(status?.nativeGoogleAuthConfigured).toBe(false);
    expect(await clearNativeGoogleCredentialState()).toBe(true);
  });

  it('maps Supabase signInWithIdToken errors cleanly without leaking raw details', () => {
    expect(toReadableNativeGoogleSupabaseError('Nonce mismatch detected')).toContain('nonce');
    expect(toReadableNativeGoogleSupabaseError('Invalid audience in ID token')).toContain(
      'configuration',
    );
    expect(toReadableNativeGoogleSupabaseError('Provider google is disabled')).toContain('disabled');
    expect(toReadableNativeGoogleSupabaseError('Failed to fetch')).toContain('internet');
    const fallback = toReadableNativeGoogleSupabaseError('Weird error eyJhbGciOi.secret');
    expect(fallback).not.toContain('eyJ');
  });
});
