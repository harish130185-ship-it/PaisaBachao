import type { ExpenseEntry } from '@/types/domain';
import {
  ackAndroidPendingSuggestions,
  isAndroidNotificationBridgeAvailable,
  peekAndroidPendingSuggestions,
  resolveNativeCaptureScope,
  setAndroidActiveProfileScope,
} from './androidBridge';
import { flagDraftsAgainstExistingExpenses, type ReviewTransactionDraft } from './paymentNotificationParser';
import { ingestSanitizedDraftsWithResult, loadReviewDrafts } from './reviewTransactionsStore';

export const REVIEW_DRAFTS_UPDATED_EVENT = 'paisabachao-review-drafts-updated';
export const MAX_ACK_RETRIES = 3;
const ACK_BASE_COOLDOWN_MS = 2_000;

interface AckRetryEntry {
  attempts: number;
  nextRetryAt: number;
}

const pendingAckStateByScope = new Map<string, Map<string, AckRetryEntry>>();
const persistedNativeIdsByScope = new Map<string, Set<string>>();
let isSyncInProgress = false;

export function resetAndroidAckRetryState(): void {
  pendingAckStateByScope.clear();
  persistedNativeIdsByScope.clear();
  isSyncInProgress = false;
}

export function emitReviewDraftsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(REVIEW_DRAFTS_UPDATED_EVENT));
  }
}

function getScopeRetryMap(scope: string): Map<string, AckRetryEntry> {
  let map = pendingAckStateByScope.get(scope);
  if (!map) {
    map = new Map();
    pendingAckStateByScope.set(scope, map);
  }
  return map;
}

function getScopePersistedIds(scope: string): Set<string> {
  let set = persistedNativeIdsByScope.get(scope);
  if (!set) {
    set = new Set();
    persistedNativeIdsByScope.set(scope, set);
  }
  return set;
}

/**
 * Pulls sanitized drafts from the native Android queue using two-phase Peek + Ack:
 * - Items are removed from the native queue ONLY after local draft storage confirms persistence
 *   AND the native bridge returns ack=true.
 * - On ack=false, items are NOT marked acknowledged, local drafts are preserved without
 *   duplicating them on retry, retries are bounded (MAX_ACK_RETRIES with cooldown), and no
 *   synchronous event loop is emitted.
 * - When logged out with Guest Mode OFF, native capture scope is paused ('') and nothing is pulled.
 */
export function syncAndroidQueueAndLoadDrafts(params: {
  userId: string | null;
  isGuest: boolean;
  existingExpenses: ExpenseEntry[];
  storage?: Storage | null;
  nowMs?: number;
}): {
  drafts: ReviewTransactionDraft[];
  ackedIds: string[];
  persisted: boolean;
  ackFailed?: boolean;
} {
  const { userId, isGuest, existingExpenses, storage, nowMs = Date.now() } = params;
  const nativeScope = resolveNativeCaptureScope(userId, isGuest);
  const viewScope = userId || 'guest';

  // Reentrancy guard prevents synchronous event listener cycles
  if (isSyncInProgress) {
    const local = flagDraftsAgainstExistingExpenses(
      loadReviewDrafts(viewScope, storage),
      existingExpenses,
    );
    return { drafts: local, ackedIds: [], persisted: true };
  }

  isSyncInProgress = true;
  try {
    if (isAndroidNotificationBridgeAvailable()) {
      setAndroidActiveProfileScope(nativeScope);
      if (!nativeScope) {
        pendingAckStateByScope.clear();
        persistedNativeIdsByScope.clear();
      } else {
        const incoming = peekAndroidPendingSuggestions(nativeScope);
        if (incoming.length > 0) {
          const retryMap = getScopeRetryMap(nativeScope);
          const persistedIds = getScopePersistedIds(nativeScope);
          const existingLocal = loadReviewDrafts(nativeScope, storage);
          const existingLocalIds = new Set(existingLocal.map((d) => d.id));

          // Filter out drafts that we already persisted locally while awaiting a native ack retry
          const toIngest = incoming.filter(
            (item) => !persistedIds.has(item.id) && !existingLocalIds.has(item.id),
          );

          let draftsAfterIngest = existingLocal;
          let persisted = true;
          if (toIngest.length > 0) {
            const ingested = ingestSanitizedDraftsWithResult({
              scopeId: nativeScope,
              incoming: toIngest,
              existingExpenses,
              storage,
            });
            persisted = ingested.persisted;
            draftsAfterIngest = ingested.drafts;
            if (!persisted) {
              // Persistence failed -> do NOT ack native queue so zero items are lost
              return { drafts: draftsAfterIngest, ackedIds: [], persisted: false };
            }
            for (const item of toIngest) {
              persistedIds.add(item.id);
            }
          } else {
            draftsAfterIngest = flagDraftsAgainstExistingExpenses(existingLocal, existingExpenses);
          }

          // Choose IDs eligible for ack attempt (respecting bounded retry count + cooldown)
          const ackEligibleIds = incoming
            .map((item) => item.id)
            .filter((id) => {
              const entry = retryMap.get(id);
              if (!entry) return true;
              if (entry.attempts >= MAX_ACK_RETRIES) return false;
              return nowMs >= entry.nextRetryAt;
            });

          if (ackEligibleIds.length === 0) {
            return { drafts: draftsAfterIngest, ackedIds: [], persisted: true, ackFailed: true };
          }

          const ackOk = ackAndroidPendingSuggestions(nativeScope, ackEligibleIds);
          if (ackOk) {
            for (const id of ackEligibleIds) {
              retryMap.delete(id);
              persistedIds.delete(id);
            }
            // Emit ONLY when genuinely new drafts were ingested AND native ack succeeded
            if (toIngest.length > 0) {
              emitReviewDraftsUpdated();
            }
            return { drafts: draftsAfterIngest, ackedIds: ackEligibleIds, persisted: true };
          }

          // Native ack failed -> DO NOT mark IDs acked and DO NOT emit refresh event (stops loop!)
          for (const id of ackEligibleIds) {
            const prevAttempts = retryMap.get(id)?.attempts ?? 0;
            const nextAttempts = prevAttempts + 1;
            const cooldownMs = ACK_BASE_COOLDOWN_MS * Math.pow(2, prevAttempts);
            retryMap.set(id, {
              attempts: nextAttempts,
              nextRetryAt: nowMs + cooldownMs,
            });
          }
          return { drafts: draftsAfterIngest, ackedIds: [], persisted: true, ackFailed: true };
        }
      }
    }

    const local = flagDraftsAgainstExistingExpenses(
      loadReviewDrafts(viewScope, storage),
      existingExpenses,
    );
    return { drafts: local, ackedIds: [], persisted: true };
  } finally {
    isSyncInProgress = false;
  }
}
