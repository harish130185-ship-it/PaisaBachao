import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveNativeCaptureScope,
} from '@/lib/androidBridge';
import {
  MAX_ACK_RETRIES,
  REVIEW_DRAFTS_UPDATED_EVENT,
  resetAndroidAckRetryState,
  syncAndroidQueueAndLoadDrafts,
} from '@/lib/androidReviewSync';
import { isSafeExternalAuthUrl, resolveAuthRedirectUrls } from '@/lib/authRedirect';
import { loadReviewDrafts } from '@/lib/reviewTransactionsStore';

function createMemoryStorage(failOnSet = false): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failOnSet) {
        throw new Error('QuotaExceededError');
      }
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('Android OAuth redirect & native notification capture bridge safety', () => {
  afterEach(() => {
    resetAndroidAckRetryState();
    vi.unstubAllGlobals();
  });

  it('keeps web login redirects unchanged and never allows appassets callback on Android APK', () => {
    expect(
      resolveAuthRedirectUrls({
        isAndroidApp: false,
        webOrigin: 'https://paisabachao.example',
        hostedAndroidOrigin: null,
      }),
    ).toEqual({
      ok: true,
      isNativeAndroid: false,
      callbackUrl: 'https://paisabachao.example/auth/callback',
      resetPasswordUrl: 'https://paisabachao.example/reset-password',
    });

    const validAndroid = resolveAuthRedirectUrls({
      isAndroidApp: true,
      webOrigin: 'https://appassets.androidplatform.net',
      hostedAndroidOrigin: 'https://paisabachao.railplus.in',
    });
    expect(validAndroid).toEqual({
      ok: true,
      isNativeAndroid: true,
      callbackUrl: 'https://paisabachao.railplus.in/auth/callback',
      resetPasswordUrl: 'https://paisabachao.railplus.in/reset-password',
    });

    // Reject appassets, http, or localhost on Android
    for (const badOrigin of [
      'https://appassets.androidplatform.net',
      'http://paisabachao.railplus.in',
      'https://localhost:5173',
      '',
    ]) {
      const rejected = resolveAuthRedirectUrls({
        isAndroidApp: true,
        webOrigin: 'https://appassets.androidplatform.net',
        hostedAndroidOrigin: badOrigin,
      });
      expect(rejected.ok, `expected rejection for ${badOrigin}`).toBe(false);
    }

    expect(isSafeExternalAuthUrl('https://accounts.google.com/o/oauth2/v2/auth')).toBe(true);
    expect(isSafeExternalAuthUrl('https://appassets.androidplatform.net/auth/callback')).toBe(false);
    expect(isSafeExternalAuthUrl('http://example.com/auth')).toBe(false);
    expect(isSafeExternalAuthUrl('javascript:alert(1)')).toBe(false);
  });

  it('pauses native capture when logged out with Guest Mode OFF and isolates scopes', () => {
    expect(resolveNativeCaptureScope(null, false)).toBe('');
    expect(resolveNativeCaptureScope('', false)).toBe('');
    expect(resolveNativeCaptureScope(null, true)).toBe('guest');
    expect(resolveNativeCaptureScope('user-123', false)).toBe('user-123');
    expect(resolveNativeCaptureScope('user-123', true)).toBe('user-123');
  });

  it('uses two-phase Peek + Ack so native queue items are removed only after local persistence succeeds', () => {
    const queueItem = {
      id: 'rev-ref-1111222233334444',
      amount: 275.5,
      merchant: 'Swiggy via rahul@okaxis',
      sourceAppId: 'gpay',
      sourceLabel: 'Google Pay',
      mergedSources: ['Google Pay'],
      paymentMethod: 'upi',
      category: 'Food',
      occurredAt: '2026-12-16T10:00:00.000Z',
      date: '2026-12-16',
      dateNeedsConfirmation: false,
      dateSource: 'notification_time',
      refHash: '1111222233334444aaaa',
      mergedRefHashes: ['1111222233334444aaaa'],
      possibleDuplicate: false,
      duplicateGroupId: null,
      duplicateReason: null,
      rawText: 'OTP 999888 should be dropped',
    };

    const ackedCalls: Array<{ scope: string; ids: string[] }> = [];
    const activeScopes: string[] = [];

    vi.stubGlobal('window', {
      dispatchEvent: () => true,
      PaisaBachaoAndroid: {
        getBridgeInfo: () =>
          JSON.stringify({
            platform: 'android',
            version: 2,
            hostedOrigin: 'https://paisabachao.railplus.in',
            notificationAccessGranted: true,
            disclosureConsented: true,
            listenerEnabled: true,
            selectedSourceIds: ['gpay'],
            pendingCount: 1,
          }),
        setActiveProfileScope: (scope: string) => {
          activeScopes.push(scope);
          return true;
        },
        peekPendingSuggestions: (scope: string) =>
          scope === 'user-a' ? JSON.stringify([queueItem]) : '[]',
        ackPendingSuggestions: (scope: string, idsJson: string) => {
          ackedCalls.push({ scope, ids: JSON.parse(idsJson) });
          return true;
        },
      },
    });

    // Logged out with Guest Mode OFF -> pauses native capture and does NOT peek/ack
    const loggedOut = syncAndroidQueueAndLoadDrafts({
      userId: null,
      isGuest: false,
      existingExpenses: [],
      storage: createMemoryStorage(),
    });
    expect(activeScopes[activeScopes.length - 1]).toBe('');
    expect(loggedOut.ackedIds).toEqual([]);
    expect(ackedCalls).toHaveLength(0);

    // Local persistence failure -> MUST NOT ack native queue
    const failStorage = createMemoryStorage(true);
    const failedPersist = syncAndroidQueueAndLoadDrafts({
      userId: 'user-a',
      isGuest: false,
      existingExpenses: [],
      storage: failStorage,
    });
    expect(failedPersist.persisted).toBe(false);
    expect(failedPersist.ackedIds).toEqual([]);
    expect(ackedCalls).toHaveLength(0);

    // Local persistence succeeds -> acks exact IDs for user-a and strips rawText / UPI ID
    const okStorage = createMemoryStorage(false);
    const okPersist = syncAndroidQueueAndLoadDrafts({
      userId: 'user-a',
      isGuest: false,
      existingExpenses: [],
      storage: okStorage,
    });
    expect(okPersist.persisted).toBe(true);
    expect(okPersist.ackedIds).toEqual(['rev-ref-1111222233334444']);
    expect(ackedCalls).toEqual([{ scope: 'user-a', ids: ['rev-ref-1111222233334444'] }]);

    const saved = loadReviewDrafts('user-a', okStorage);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.merchant).toBe('Swiggy');
    expect(JSON.stringify(saved)).not.toContain('rahul@okaxis');
    expect(JSON.stringify(saved)).not.toContain('999888');
    expect(loadReviewDrafts('user-b', okStorage)).toHaveLength(0);
    expect(loadReviewDrafts('guest', okStorage)).toHaveLength(0);
  });

  it('stops retry loop and respects bounded retries when native ack returns false', () => {
    resetAndroidAckRetryState();
    const queueItem = {
      id: 'rev-ack-fail-1',
      amount: 180,
      merchant: 'Tea Shop',
      sourceAppId: 'gpay',
      sourceLabel: 'Google Pay',
      mergedSources: ['Google Pay'],
      paymentMethod: 'upi',
      category: 'Food',
      occurredAt: '2026-12-17T08:00:00.000Z',
      date: '2026-12-17',
      dateNeedsConfirmation: false,
      dateSource: 'notification_time',
      refHash: null,
      mergedRefHashes: [],
      possibleDuplicate: false,
      duplicateGroupId: null,
      duplicateReason: null,
    };

    const emittedEvents: string[] = [];
    let ackAttempts = 0;
    const storage = createMemoryStorage(false);

    vi.stubGlobal('window', {
      dispatchEvent: (ev: Event) => {
        emittedEvents.push(ev.type);
        // Simulate listener synchronously re-running sync -> MUST NOT infinite loop
        if (ev.type === REVIEW_DRAFTS_UPDATED_EVENT) {
          syncAndroidQueueAndLoadDrafts({
            userId: 'user-ack',
            isGuest: false,
            existingExpenses: [],
            storage,
            nowMs: 1_000,
          });
        }
        return true;
      },
      PaisaBachaoAndroid: {
        getBridgeInfo: () =>
          JSON.stringify({
            platform: 'android',
            version: 2,
            hostedOrigin: 'https://paisabachao.railplus.in',
            notificationAccessGranted: true,
            disclosureConsented: true,
            listenerEnabled: true,
            selectedSourceIds: ['gpay'],
            pendingCount: 1,
          }),
        setActiveProfileScope: () => true,
        peekPendingSuggestions: () => JSON.stringify([queueItem]),
        ackPendingSuggestions: () => {
          ackAttempts += 1;
          return false; // native ack fails
        },
      },
    });

    const r1 = syncAndroidQueueAndLoadDrafts({
      userId: 'user-ack',
      isGuest: false,
      existingExpenses: [],
      storage,
      nowMs: 10_000,
    });
    expect(r1.persisted).toBe(true);
    expect(r1.ackFailed).toBe(true);
    expect(r1.ackedIds).toEqual([]);
    expect(emittedEvents).toEqual([]); // no refresh loop event emitted on ack=false
    expect(ackAttempts).toBe(1);
    // Draft is preserved locally and not duplicated
    expect(loadReviewDrafts('user-ack', storage)).toHaveLength(1);

    // Immediate retry within cooldown does NOT hammer native bridge
    const rCooldown = syncAndroidQueueAndLoadDrafts({
      userId: 'user-ack',
      isGuest: false,
      existingExpenses: [],
      storage,
      nowMs: 10_500,
    });
    expect(rCooldown.ackedIds).toEqual([]);
    expect(ackAttempts).toBe(1);

    // Bounded retries stop at MAX_ACK_RETRIES
    for (let i = 1; i <= MAX_ACK_RETRIES + 2; i += 1) {
      syncAndroidQueueAndLoadDrafts({
        userId: 'user-ack',
        isGuest: false,
        existingExpenses: [],
        storage,
        nowMs: 10_000 + i * 30_000,
      });
    }
    expect(ackAttempts).toBe(MAX_ACK_RETRIES);
    // Still exactly 1 local draft (no duplicate ingestion across retries)
    expect(loadReviewDrafts('user-ack', storage)).toHaveLength(1);
  });
});
