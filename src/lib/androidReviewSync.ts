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

export function emitReviewDraftsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(REVIEW_DRAFTS_UPDATED_EVENT));
  }
}

/**
 * Pulls sanitized drafts from the native Android queue using two-phase Peek + Ack:
 * items are removed from the native queue ONLY after local draft storage confirms persistence.
 * When logged out with Guest Mode OFF, native capture scope is paused ('') and nothing is pulled.
 */
export function syncAndroidQueueAndLoadDrafts(params: {
  userId: string | null;
  isGuest: boolean;
  existingExpenses: ExpenseEntry[];
  storage?: Storage | null;
}): { drafts: ReviewTransactionDraft[]; ackedIds: string[]; persisted: boolean } {
  const { userId, isGuest, existingExpenses, storage } = params;
  const nativeScope = resolveNativeCaptureScope(userId, isGuest);
  const viewScope = userId || 'guest';

  if (isAndroidNotificationBridgeAvailable()) {
    setAndroidActiveProfileScope(nativeScope);
    if (nativeScope) {
      const incoming = peekAndroidPendingSuggestions(nativeScope);
      if (incoming.length > 0) {
        const ingested = ingestSanitizedDraftsWithResult({
          scopeId: nativeScope,
          incoming,
          existingExpenses,
          storage,
        });
        if (ingested.persisted) {
          const ids = incoming.map((item) => item.id);
          ackAndroidPendingSuggestions(nativeScope, ids);
          emitReviewDraftsUpdated();
          return { drafts: ingested.drafts, ackedIds: ids, persisted: true };
        }
        // Persistence failed -> do NOT ack native queue so zero items are lost
        return { drafts: ingested.drafts, ackedIds: [], persisted: false };
      }
    }
  }

  const local = flagDraftsAgainstExistingExpenses(
    loadReviewDrafts(viewScope, storage),
    existingExpenses,
  );
  return { drafts: local, ackedIds: [], persisted: true };
}
