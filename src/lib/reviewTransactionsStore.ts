import type { ExpenseEntry } from '@/types/domain';
import type { MutationResult } from './expenseSync';
import {
  flagDraftsAgainstExistingExpenses,
  isValidIsoCalendarDate,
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
): boolean {
  if (!storage || !scopeId) return false;
  try {
    storage.setItem(getReviewDraftsKey(scopeId), JSON.stringify(drafts));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true only when a pending draft is safe to include in Select All / bulk approval.
 * Flagged possible duplicates AND drafts with missing/unconfirmed transaction dates are
 * strictly excluded from bulk approval both in UI and approval logic.
 */
export function isDraftBulkSelectable(draft: ReviewTransactionDraft): boolean {
  return (
    !draft.possibleDuplicate &&
    !draft.dateNeedsConfirmation &&
    isValidIsoCalendarDate(draft.date)
  );
}

export function getBulkSelectableDrafts(drafts: ReviewTransactionDraft[]): ReviewTransactionDraft[] {
  return drafts.filter(isDraftBulkSelectable);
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

export function ingestSanitizedDraftsWithResult(params: {
  scopeId: string;
  incoming: ReviewTransactionDraft[];
  existingExpenses: ExpenseEntry[];
  storage?: Storage | null;
}): { drafts: ReviewTransactionDraft[]; persisted: boolean } {
  const { scopeId, incoming, existingExpenses, storage = getSafeStorage() } = params;
  if (!scopeId) {
    return { drafts: [], persisted: false };
  }
  let drafts = loadReviewDrafts(scopeId, storage);
  const approvedRefs = loadApprovedRefHashes(scopeId, storage);

  for (const item of incoming) {
    const merged = mergeOrFlagReviewDraft(drafts, approvedRefs, item);
    drafts = merged.drafts;
  }

  drafts = flagDraftsAgainstExistingExpenses(drafts, existingExpenses);
  const persisted = saveReviewDrafts(scopeId, drafts, storage);
  return { drafts, persisted };
}

export function ingestSanitizedDraftsForScope(params: {
  scopeId: string;
  incoming: ReviewTransactionDraft[];
  existingExpenses: ExpenseEntry[];
  storage?: Storage | null;
}): ReviewTransactionDraft[] {
  return ingestSanitizedDraftsWithResult(params).drafts;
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
  patch: Partial<
    Pick<
      ReviewTransactionDraft,
      | 'amount'
      | 'merchant'
      | 'category'
      | 'date'
      | 'dateNeedsConfirmation'
      | 'dateSource'
      | 'paymentMethod'
      | 'notes'
      | 'duplicateResolution'
    >
  >,
  storage: Storage | null = getSafeStorage(),
  existingExpenses?: ExpenseEntry[],
): ReviewTransactionDraft[] {
  let drafts = loadReviewDrafts(scopeId, storage).map((d) => {
    if (d.id !== draftId) return d;
    const amountChanged = patch.amount !== undefined && patch.amount !== d.amount;
    const dateChanged = patch.date !== undefined && patch.date !== d.date;
    const validPatchedDate =
      patch.date !== undefined && isValidIsoCalendarDate(patch.date);
    return {
      ...d,
      ...patch,
      ...(validPatchedDate && patch.dateNeedsConfirmation === undefined
        ? {
            dateNeedsConfirmation: false,
            dateSource: patch.dateSource ?? 'user_confirmed',
          }
        : {}),
      ...(amountChanged || dateChanged
        ? {
            possibleDuplicate: false,
            duplicateGroupId: null,
            duplicateReason: null,
            duplicateResolution: null,
          }
        : {}),
    };
  });
  if (existingExpenses) {
    drafts = flagDraftsAgainstExistingExpenses(drafts, existingExpenses);
  }
  saveReviewDrafts(scopeId, drafts, storage);
  return drafts;
}

export function ignoreDraftInStore(
  scopeId: string,
  draftId: string,
  storage: Storage | null = getSafeStorage(),
  existingExpenses?: ExpenseEntry[],
): ReviewTransactionDraft[] {
  let drafts = loadReviewDrafts(scopeId, storage).filter((d) => d.id !== draftId);
  if (existingExpenses) {
    drafts = flagDraftsAgainstExistingExpenses(drafts, existingExpenses);
  }
  saveReviewDrafts(scopeId, drafts, storage);
  return drafts;
}

export type ApproveDraftErrorCode =
  | 'in_progress'
  | 'duplicate_review_required'
  | 'date_confirmation_required'
  | 'invalid_amount'
  | 'save_failed';

export interface ApproveDraftResult {
  ok: boolean;
  alreadySaved?: boolean;
  errorCode?: ApproveDraftErrorCode;
  error?: string;
  remainingDrafts: ReviewTransactionDraft[];
  savedExpense?: ExpenseEntry;
}

/**
 * Approves a single review draft using the existing addExpense flow.
 * - Guards against concurrent double-taps via inFlightIds.
 * - Blocks flagged possible duplicates from bulk approval or unconfirmed single approval.
 * - Guarantees idempotency via draft.approvalClientMutationId (and optional succeededMutationIds).
 * - Keeps the draft in the review list if save fails so the user can retry safely.
 */
export async function approveReviewDraft(params: {
  draft: ReviewTransactionDraft;
  scopeId: string;
  memberLabel: string;
  existingExpenses: ExpenseEntry[];
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<MutationResult>;
  inFlightIds: Set<string>;
  succeededMutationIds?: Set<string>;
  mode?: 'single' | 'bulk';
  confirmSeparateExpense?: boolean;
  storage?: Storage | null;
}): Promise<ApproveDraftResult> {
  const {
    draft,
    scopeId,
    memberLabel,
    existingExpenses,
    addExpense,
    inFlightIds,
    succeededMutationIds,
    mode = 'single',
    confirmSeparateExpense = false,
    storage = getSafeStorage(),
  } = params;

  if (inFlightIds.has(draft.id)) {
    return {
      ok: false,
      errorCode: 'in_progress',
      error: 'Approval already in progress.',
      remainingDrafts: loadReviewDrafts(scopeId, storage),
    };
  }

  // Hard guard: transaction date must be confirmed and valid YYYY-MM-DD before saving
  if (draft.dateNeedsConfirmation || !isValidIsoCalendarDate(draft.date)) {
    return {
      ok: false,
      errorCode: 'date_confirmation_required',
      error: 'Please confirm the transaction date before approving.',
      remainingDrafts: loadReviewDrafts(scopeId, storage),
    };
  }

  // Hard guard in approval logic (independent of UI checkboxes/Select All)
  if (draft.possibleDuplicate && (mode === 'bulk' || !confirmSeparateExpense)) {
    return {
      ok: false,
      errorCode: 'duplicate_review_required',
      error:
        mode === 'bulk'
          ? 'Possible duplicate excluded from bulk approval. Review it individually first.'
          : 'Possible duplicate must be reviewed before approving. Choose Ignore duplicate or Save as separate expense.',
      remainingDrafts: loadReviewDrafts(scopeId, storage),
    };
  }

  inFlightIds.add(draft.id);
  try {
    // Check if already approved previously (retry / double-tap safety)
    const alreadyExists =
      Boolean(succeededMutationIds?.has(draft.approvalClientMutationId)) ||
      existingExpenses.some(
        (e) => e.clientMutationId === draft.approvalClientMutationId,
      );
    if (alreadyExists) {
      const remaining = ignoreDraftInStore(scopeId, draft.id, storage, existingExpenses);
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
        errorCode: 'invalid_amount',
        error: 'Amount must be greater than ₹0 before approving.',
        remainingDrafts: loadReviewDrafts(scopeId, storage),
      };
    }

    const description = draft.merchant.trim() || draft.category || 'Payment';
    const noteParts: string[] = [`Detected from ${draft.sourceLabel}`];
    if (draft.notes?.trim()) {
      noteParts.push(draft.notes.trim());
    }

    const payload: Omit<ExpenseEntry, 'id'> = {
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
    };

    const res = await addExpense(payload);

    if (!res.ok) {
      // Save failed: keep draft strictly in review list for retry
      return {
        ok: false,
        errorCode: 'save_failed',
        error: res.error || 'Could not save expense. Entry remains in Review Transactions.',
        remainingDrafts: loadReviewDrafts(scopeId, storage),
      };
    }

    const savedExpense: ExpenseEntry = {
      ...payload,
      id: res.createdId || draft.approvalClientMutationId,
    };
    succeededMutationIds?.add(draft.approvalClientMutationId);
    const hashes = [
      ...(draft.refHash ? [draft.refHash] : []),
      ...(draft.mergedRefHashes ?? []),
    ];
    recordApprovedRefHashes(scopeId, hashes, storage);
    const remaining = ignoreDraftInStore(scopeId, draft.id, storage, [
      savedExpense,
      ...existingExpenses,
    ]);
    return { ok: true, remainingDrafts: remaining, savedExpense };
  } finally {
    inFlightIds.delete(draft.id);
  }
}

export interface BulkApproveResult {
  approvedIds: string[];
  skippedDuplicateIds: string[];
  failed: Array<{ id: string; errorCode?: ApproveDraftErrorCode; error: string }>;
  remainingDrafts: ReviewTransactionDraft[];
}

/**
 * Bulk-approves selected drafts safely:
 * - Refuses any flagged possible duplicate even if passed by caller.
 * - Tracks newly saved expenses across iterations so later rows see accurate duplicate state.
 * - Leaves failed rows in the Review list for safe Retry without duplicating succeeded ones.
 */
export async function approveBulkReviewDrafts(params: {
  drafts: ReviewTransactionDraft[];
  selectedIds: string[];
  scopeId: string;
  memberLabel: string;
  existingExpenses: ExpenseEntry[];
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<MutationResult>;
  inFlightIds: Set<string>;
  succeededMutationIds?: Set<string>;
  storage?: Storage | null;
}): Promise<BulkApproveResult> {
  const {
    drafts,
    selectedIds,
    scopeId,
    memberLabel,
    existingExpenses,
    addExpense,
    inFlightIds,
    succeededMutationIds,
    storage = getSafeStorage(),
  } = params;

  const selectedSet = new Set(selectedIds);
  const targets = drafts.filter((d) => selectedSet.has(d.id));
  const approvedIds: string[] = [];
  const skippedDuplicateIds: string[] = [];
  const failed: Array<{ id: string; errorCode?: ApproveDraftErrorCode; error: string }> = [];
  let workingExpenses = [...existingExpenses];
  let remainingDrafts = loadReviewDrafts(scopeId, storage);

  for (const draft of targets) {
    // Re-read the latest stored snapshot in case an earlier item changed duplicate state
    const latest = remainingDrafts.find((d) => d.id === draft.id) ?? draft;
    if (!isDraftBulkSelectable(latest)) {
      skippedDuplicateIds.push(latest.id);
      continue;
    }

    const res = await approveReviewDraft({
      draft: latest,
      scopeId,
      memberLabel,
      existingExpenses: workingExpenses,
      addExpense,
      inFlightIds,
      succeededMutationIds,
      mode: 'bulk',
      confirmSeparateExpense: false,
      storage,
    });
    remainingDrafts = res.remainingDrafts;

    if (res.ok) {
      approvedIds.push(latest.id);
      if (res.savedExpense) {
        workingExpenses = [res.savedExpense, ...workingExpenses];
      }
    } else if (
      res.errorCode === 'duplicate_review_required' ||
      res.errorCode === 'date_confirmation_required'
    ) {
      skippedDuplicateIds.push(latest.id);
    } else {
      failed.push({
        id: latest.id,
        errorCode: res.errorCode,
        error: res.error || 'Save failed. Kept for retry.',
      });
    }
  }

  return { approvedIds, skippedDuplicateIds, failed, remainingDrafts };
}
