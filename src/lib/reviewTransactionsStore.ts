import type { ExpenseEntry } from '@/types/domain';
import type { MutationResult } from './expenseSync';
import {
  flagDraftsAgainstExistingExpenses,
  mergeOrFlagReviewDraft,
  type MergeDraftOutcome,
  type ReviewTransactionDraft,
} from './paymentNotificationParser';

export const REVIEW_DRAFTS_PREFIX = 'paisabachao-v3-review-drafts:';
export const REVIEW_APPROVED_REFS_PREFIX = 'paisabachao-v3-review-approved-refs:';
const MAX_APPROVED_REFS = 500;

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function getReviewDraftsKey(scopeId: string): string {
  return `${REVIEW_DRAFTS_PREFIX}${scopeId || 'guest'}`;
}

export function getApprovedRefsKey(scopeId: string): string {
  return `${REVIEW_APPROVED_REFS_PREFIX}${scopeId || 'guest'}`;
}

export function loadReviewDrafts(
  scopeId: string,
  storage: Pick<Storage, 'getItem'> | null = getSafeStorage(),
): ReviewTransactionDraft[] {
  if (!storage || !scopeId) return [];
  try {
    const raw = storage.getItem(getReviewDraftsKey(scopeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReviewTransactionDraft[]) : [];
  } catch {
    return [];
  }
}

export function saveReviewDrafts(
  scopeId: string,
  drafts: ReviewTransactionDraft[],
  storage: Pick<Storage, 'setItem'> | null = getSafeStorage(),
): void {
  if (!storage || !scopeId) return;
  try {
    storage.setItem(getReviewDraftsKey(scopeId), JSON.stringify(drafts));
  } catch {
    // ignore quota errors
  }
}

export function loadApprovedRefHashes(
  scopeId: string,
  storage: Pick<Storage, 'getItem'> | null = getSafeStorage(),
): string[] {
  if (!storage || !scopeId) return [];
  try {
    const raw = storage.getItem(getApprovedRefsKey(scopeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function recordApprovedRefHashes(
  scopeId: string,
  hashes: string[],
  storage: Storage | null = getSafeStorage(),
): void {
  if (!storage || !scopeId || hashes.length === 0) return;
  try {
    const existing = loadApprovedRefHashes(scopeId, storage);
    const merged = Array.from(new Set([...hashes, ...existing])).slice(0, MAX_APPROVED_REFS);
    storage.setItem(getApprovedRefsKey(scopeId), JSON.stringify(merged));
  } catch {
    // ignore
  }
}

export function clearReviewDataForScope(
  scopeId: string,
  storage: Pick<Storage, 'removeItem'> | null = getSafeStorage(),
): void {
  if (!storage || !scopeId) return;
  try {
    storage.removeItem(getReviewDraftsKey(scopeId));
    storage.removeItem(getApprovedRefsKey(scopeId));
  } catch {
    // ignore
  }
}

/**
 * Clears authenticated accounts' pending drafts on sign-out while preserving Guest Mode drafts.
 */
export function clearAuthenticatedReviewDataOnSignOut(
  storage: Storage | null = getSafeStorage(),
): void {
  if (!storage) return;
  try {
    const guestDraftKey = getReviewDraftsKey('guest');
    const guestRefsKey = getApprovedRefsKey('guest');
    const keysToDelete: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (!k) continue;
      if (
        (k.startsWith(REVIEW_DRAFTS_PREFIX) && k !== guestDraftKey) ||
        (k.startsWith(REVIEW_APPROVED_REFS_PREFIX) && k !== guestRefsKey)
      ) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      storage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function ingestSanitizedDraftsForScope(params: {
  scopeId: string;
  incoming: ReviewTransactionDraft[];
  existingExpenses: ExpenseEntry[];
  storage?: Storage | null;
}): ReviewTransactionDraft[] {
  const { scopeId, incoming, existingExpenses, storage = getSafeStorage() } = params;
  let drafts = loadReviewDrafts(scopeId, storage);
  const approvedRefs = loadApprovedRefHashes(scopeId, storage);

  for (const item of incoming) {
    const merged = mergeOrFlagReviewDraft(drafts, approvedRefs, item);
    drafts = merged.drafts;
  }

  drafts = flagDraftsAgainstExistingExpenses(drafts, existingExpenses);
  saveReviewDrafts(scopeId, drafts, storage);
  return drafts;
}

export function ingestSingleDraftWithOutcome(params: {
  scopeId: string;
  incoming: ReviewTransactionDraft;
  existingExpenses: ExpenseEntry[];
  storage?: Storage | null;
}): { drafts: ReviewTransactionDraft[]; outcome: MergeDraftOutcome } {
  const { scopeId, incoming, existingExpenses, storage = getSafeStorage() } = params;
  const current = loadReviewDrafts(scopeId, storage);
  const approvedRefs = loadApprovedRefHashes(scopeId, storage);
  const merged = mergeOrFlagReviewDraft(current, approvedRefs, incoming);
  const flagged = flagDraftsAgainstExistingExpenses(merged.drafts, existingExpenses);
  saveReviewDrafts(scopeId, flagged, storage);
  return { drafts: flagged, outcome: merged.outcome };
}

export function updateDraftInStore(
  scopeId: string,
  draftId: string,
  patch: Partial<Pick<ReviewTransactionDraft, 'amount' | 'merchant' | 'category' | 'date' | 'paymentMethod' | 'notes'>>,
  storage: Storage | null = getSafeStorage(),
): ReviewTransactionDraft[] {
  const drafts = loadReviewDrafts(scopeId, storage).map((d) =>
    d.id === draftId ? { ...d, ...patch } : d,
  );
  saveReviewDrafts(scopeId, drafts, storage);
  return drafts;
}

export function ignoreDraftInStore(
  scopeId: string,
  draftId: string,
  storage: Storage | null = getSafeStorage(),
): ReviewTransactionDraft[] {
  const drafts = loadReviewDrafts(scopeId, storage).filter((d) => d.id !== draftId);
  saveReviewDrafts(scopeId, drafts, storage);
  return drafts;
}

/**
 * Approves a single review draft using the existing addExpense flow.
 * - Guards against concurrent double-taps via inFlightIds.
 * - Guarantees idempotency via draft.approvalClientMutationId.
 * - Keeps the draft in the review list if save fails so the user can retry safely.
 */
export async function approveReviewDraft(params: {
  draft: ReviewTransactionDraft;
  scopeId: string;
  memberLabel: string;
  existingExpenses: ExpenseEntry[];
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<MutationResult>;
  inFlightIds: Set<string>;
  storage?: Storage | null;
}): Promise<{ ok: boolean; alreadySaved?: boolean; error?: string; remainingDrafts: ReviewTransactionDraft[] }> {
  const {
    draft,
    scopeId,
    memberLabel,
    existingExpenses,
    addExpense,
    inFlightIds,
    storage = getSafeStorage(),
  } = params;

  if (inFlightIds.has(draft.id)) {
    return {
      ok: false,
      error: 'Approval already in progress.',
      remainingDrafts: loadReviewDrafts(scopeId, storage),
    };
  }

  inFlightIds.add(draft.id);
  try {
    // Check if already approved previously (retry safety)
    const alreadyExists = existingExpenses.some(
      (e) => e.clientMutationId === draft.approvalClientMutationId,
    );
    if (alreadyExists) {
      const remaining = ignoreDraftInStore(scopeId, draft.id, storage);
      const hashes = [
        ...(draft.refHash ? [draft.refHash] : []),
        ...(draft.mergedRefHashes ?? []),
      ];
      recordApprovedRefHashes(scopeId, hashes, storage);
      return { ok: true, alreadySaved: true, remainingDrafts: remaining };
    }

    if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
      return {
        ok: false,
        error: 'Amount must be greater than ₹0 before approving.',
        remainingDrafts: loadReviewDrafts(scopeId, storage),
      };
    }

    const description = draft.merchant.trim() || draft.category || 'Payment';
    const noteParts: string[] = [`Detected from ${draft.sourceLabel}`];
    if (draft.notes?.trim()) {
      noteParts.push(draft.notes.trim());
    }

    const res = await addExpense({
      description,
      amount: Math.round((draft.amount + Number.EPSILON) * 100) / 100,
      category: draft.category || 'Other',
      memberLabel: memberLabel || 'Me',
      date: draft.date,
      visibility: 'private',
      familyId: null,
      isRecurring: false,
      paymentMethod: draft.paymentMethod,
      transactionType: 'expense',
      notes: noteParts.join(' • '),
      clientMutationId: draft.approvalClientMutationId,
    });

    if (!res.ok) {
      // Save failed: keep draft strictly in review list for retry
      return {
        ok: false,
        error: res.error || 'Could not save expense. Entry remains in Review Transactions.',
        remainingDrafts: loadReviewDrafts(scopeId, storage),
      };
    }

    const hashes = [
      ...(draft.refHash ? [draft.refHash] : []),
      ...(draft.mergedRefHashes ?? []),
    ];
    recordApprovedRefHashes(scopeId, hashes, storage);
    const remaining = ignoreDraftInStore(scopeId, draft.id, storage);
    return { ok: true, remainingDrafts: remaining };
  } finally {
    inFlightIds.delete(draft.id);
  }
}
