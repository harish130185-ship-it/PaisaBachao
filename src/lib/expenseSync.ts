import type { ExpenseEntry, PaymentMethod, TransactionType } from '@/types/domain';
import {
  DEFAULT_TIMEZONE,
  normalizeTimeString,
  sortExpensesLatestFirst,
} from './format';
import {
  enqueueOutboxMutation,
  isNetworkLikelyError,
  type OutboxMutation,
} from './offlineSync';
import { isLinkedUdharExpense, LINKED_UDHAR_EDIT_DELETE_ERROR } from './udharAccounting';

export interface MutationResult {
  ok: boolean;
  createdId?: string;
  savedOffline?: boolean;
  savedLocalOnly?: boolean;
  deduplicated?: boolean;
  conflict?: boolean;
  error?: string;
}

export interface ExpenseCloudAdapter {
  insertExpense: (
    payload: {
      user_id: string;
      family_id: string | null;
      visibility: 'private' | 'family';
      description: string;
      amount: number;
      category: string;
      member_label: string;
      expense_date: string;
      is_recurring: boolean;
      recurrence_interval: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
      next_due_date: string | null;
      bill_storage_path: string | null;
      notes: string | null;
      payment_method?: PaymentMethod;
      transaction_type?: TransactionType;
      deal_saved_amount?: number;
      bill_hash?: string | null;
      client_mutation_id?: string | null;
      entry_time?: string | null;
      account_id?: string | null;
      to_account_id?: string | null;
      merchant?: string | null;
      person_name?: string | null;
      entry_source?: string | null;
      confidence_score?: number | null;
      udhar_entry_id?: string | null;
    },
  ) => Promise<{ id: string | null; error: string | null }>;
  updateExpense: (
    id: string,
    payload: {
      description?: string;
      amount?: number;
      category?: string;
      member_label?: string;
      expense_date?: string;
      visibility?: 'private' | 'family';
      family_id?: string | null;
      is_recurring?: boolean;
      recurrence_interval?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
      next_due_date?: string | null;
      payment_method?: PaymentMethod;
      transaction_type?: TransactionType;
      deal_saved_amount?: number;
      notes?: string | null;
      entry_time?: string | null;
      account_id?: string | null;
      to_account_id?: string | null;
      merchant?: string | null;
      person_name?: string | null;
      entry_source?: string | null;
      confidence_score?: number | null;
      udhar_entry_id?: string | null;
      updated_at: string;
    },
  ) => Promise<{ updated: boolean; error: string | null }>;
  deleteExpense: (id: string) => Promise<{ deleted: boolean; error: string | null }>;
}

export async function syncAddExpense(params: {
  entry: ExpenseEntry;
  userId: string | null;
  familyGroupId: string | null;
  timeZone?: string;
  cloud: ExpenseCloudAdapter | null;
  applyState: (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => void;
  persistGuest: (expenses: ExpenseEntry[]) => void;
  onOfflineQueued?: (queue: OutboxMutation[]) => void;
}): Promise<MutationResult> {
  const {
    entry,
    userId,
    familyGroupId,
    timeZone = DEFAULT_TIMEZONE,
    cloud,
    applyState,
    persistGuest,
    onOfflineQueued,
  } = params;
  const clientMutationId = entry.clientMutationId || entry.id;
  const normalizedTime = normalizeTimeString(entry.time)?.canonical;
  const localEntry: ExpenseEntry = {
    ...entry,
    time: normalizedTime,
    createdAt: entry.createdAt || new Date().toISOString(),
    clientMutationId,
    syncStatus: !userId || !cloud ? 'synced' : 'pending',
  };

  let duplicateExistingId: string | null = null;
  let nextSnapshot: ExpenseEntry[] = [];
  applyState((prev) => {
    const existing = prev.find((e) => e.clientMutationId === clientMutationId);
    if (existing) {
      duplicateExistingId = existing.id;
      nextSnapshot = prev;
      return prev;
    }
    nextSnapshot = sortExpensesLatestFirst([localEntry, ...prev], timeZone);
    return nextSnapshot;
  });

  if (duplicateExistingId) {
    return { ok: true, createdId: duplicateExistingId, deduplicated: true };
  }

  if (!userId || !cloud) {
    persistGuest(nextSnapshot);
    return { ok: true, createdId: localEntry.id };
  }

  const queueOffline = (reason?: string | null) => {
    const queuedEntry: ExpenseEntry = {
      ...localEntry,
      syncStatus: 'pending',
    };
    applyState((prev) => prev.map((e) => (e.id === entry.id ? queuedEntry : e)));
    const q = enqueueOutboxMutation(userId, {
      id: `mut-${Date.now()}`,
      clientMutationId,
      kind: 'add_expense',
      targetId: entry.id,
      expense: queuedEntry,
      familyGroupId,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: reason ?? 'Offline',
    });
    onOfflineQueued?.(q);
    return { ok: true, createdId: entry.id, savedOffline: true };
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return queueOffline('Waiting for internet');
  }

  try {
    const res = await cloud.insertExpense({
      user_id: userId,
      family_id: entry.visibility === 'family' ? familyGroupId : null,
      visibility: entry.visibility,
      description: entry.description,
      amount: entry.amount,
      category: entry.category,
      member_label: entry.memberLabel,
      expense_date: entry.date,
      is_recurring: entry.isRecurring,
      recurrence_interval: entry.recurrenceInterval ?? null,
      next_due_date: entry.nextDueDate ?? null,
      bill_storage_path: entry.billStoragePath ?? null,
      notes: entry.notes ?? null,
      payment_method: entry.paymentMethod ?? 'upi',
      transaction_type: entry.transactionType ?? 'expense',
      deal_saved_amount: entry.dealSavedAmount ?? 0,
      bill_hash: localEntry.billHash ?? null,
      client_mutation_id: clientMutationId,
      entry_time: localEntry.time ?? null,
      account_id: localEntry.accountId ?? null,
      to_account_id: localEntry.toAccountId ?? null,
      merchant: localEntry.merchant ?? null,
      person_name: localEntry.personName ?? null,
      entry_source: localEntry.entrySource ?? 'manual',
      confidence_score: localEntry.confidenceScore ?? null,
      udhar_entry_id: localEntry.udharEntryId ?? null,
    });

    if (res.error || !res.id) {
      if (isNetworkLikelyError(res.error)) {
        return queueOffline(res.error);
      }
      applyState((prev) => prev.filter((e) => e.id !== entry.id));
      return { ok: false, error: res.error || 'Could not save expense to cloud.' };
    }

    const realId = res.id;
    applyState((prev) =>
      prev.map((e) => (e.id === entry.id ? { ...e, id: realId, syncStatus: 'synced' } : e)),
    );
    return { ok: true, createdId: realId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cloud save failed.';
    if (isNetworkLikelyError(msg)) {
      return queueOffline(msg);
    }
    applyState((prev) => prev.filter((e) => e.id !== entry.id));
    return { ok: false, error: msg };
  }
}

export async function syncUpdateExpense(params: {
  id: string;
  patch: Partial<ExpenseEntry>;
  previousExpenses: ExpenseEntry[];
  userId: string | null;
  familyGroupId: string | null;
  timeZone?: string;
  cloud: ExpenseCloudAdapter | null;
  applyState: (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => void;
  persistGuest: (expenses: ExpenseEntry[]) => void;
  onOfflineQueued?: (queue: OutboxMutation[]) => void;
}): Promise<MutationResult> {
  const {
    id,
    patch,
    previousExpenses,
    userId,
    familyGroupId,
    timeZone = DEFAULT_TIMEZONE,
    cloud,
    applyState,
    persistGuest,
    onOfflineQueued,
  } = params;

  const previousItem = previousExpenses.find((e) => e.id === id);
  if (!previousItem) {
    return { ok: false, error: 'Expense not found.' };
  }

  // Backend/mutation-level protection: linked Udhar principal and repayment entries
  // must NEVER be modified from ordinary Transactions.
  if (isLinkedUdharExpense(previousItem)) {
    return { ok: false, error: LINKED_UDHAR_EDIT_DELETE_ERROR };
  }
  const patchedType = patch.transactionType;
  if (
    patchedType === 'loan_given' ||
    patchedType === 'loan_received' ||
    patchedType === 'loan_repayment' ||
    (typeof patch.udharEntryId === 'string' && patch.udharEntryId.trim().length > 0)
  ) {
    return { ok: false, error: LINKED_UDHAR_EDIT_DELETE_ERROR };
  }

  const normalizedPatch: Partial<ExpenseEntry> =
    'time' in patch
      ? { ...patch, time: normalizeTimeString(patch.time)?.canonical }
      : patch;

  const merged: ExpenseEntry = {
    ...previousItem,
    ...normalizedPatch,
    syncStatus: !userId || !cloud ? 'synced' : 'pending',
  };
  let nextSnapshot: ExpenseEntry[] = [];
  applyState((prev) => {
    nextSnapshot = sortExpensesLatestFirst(
      prev.map((e) => (e.id === id ? merged : e)),
      timeZone,
    );
    return nextSnapshot;
  });

  if (!userId || !cloud) {
    persistGuest(nextSnapshot);
    return { ok: true };
  }

  const queueOffline = (reason?: string | null) => {
    const queuedPatch: Partial<ExpenseEntry> =
      'time' in patch && !normalizedPatch.time
        ? { ...normalizedPatch, time: '' }
        : normalizedPatch;
    const q = enqueueOutboxMutation(userId, {
      id: `mut-${Date.now()}`,
      clientMutationId: `upd-${id}-${Date.now()}`,
      kind: 'update_expense',
      targetId: id,
      patch: queuedPatch,
      familyGroupId,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: reason ?? 'Offline',
    });
    onOfflineQueued?.(q);
    return { ok: true, savedOffline: true };
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return queueOffline('Waiting for internet');
  }

  try {
    const res = await cloud.updateExpense(id, {
      description: merged.description,
      amount: merged.amount,
      category: merged.category,
      member_label: merged.memberLabel,
      expense_date: merged.date,
      visibility: merged.visibility,
      family_id: merged.visibility === 'family' ? familyGroupId : null,
      is_recurring: merged.isRecurring,
      recurrence_interval: merged.recurrenceInterval ?? null,
      next_due_date: merged.nextDueDate ?? null,
      payment_method: merged.paymentMethod ?? 'other',
      transaction_type: merged.transactionType ?? 'expense',
      deal_saved_amount: merged.dealSavedAmount ?? 0,
      notes: merged.notes ?? null,
      entry_time: merged.time ?? null,
      account_id: merged.accountId ?? null,
      to_account_id: merged.toAccountId ?? null,
      merchant: merged.merchant ?? null,
      person_name: merged.personName ?? null,
      entry_source: merged.entrySource ?? 'manual',
      confidence_score: merged.confidenceScore ?? null,
      udhar_entry_id: merged.udharEntryId ?? null,
      updated_at: new Date().toISOString(),
    });

    if (res.error || !res.updated) {
      if (isNetworkLikelyError(res.error)) {
        return queueOffline(res.error);
      }
      applyState((prev) => prev.map((e) => (e.id === id ? previousItem : e)));
      return {
        ok: false,
        error:
          res.error || 'Could not update expense in cloud (no matching record or permission denied).',
      };
    }

    applyState((prev) =>
      sortExpensesLatestFirst(
        prev.map((e) => (e.id === id ? { ...merged, syncStatus: 'synced' } : e)),
        timeZone,
      ),
    );
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cloud update failed.';
    if (isNetworkLikelyError(msg)) {
      return queueOffline(msg);
    }
    applyState((prev) => prev.map((e) => (e.id === id ? previousItem : e)));
    return { ok: false, error: msg };
  }
}

export async function syncDeleteExpense(params: {
  id: string;
  previousExpenses: ExpenseEntry[];
  userId: string | null;
  cloud: ExpenseCloudAdapter | null;
  applyState: (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => void;
  persistGuest: (expenses: ExpenseEntry[]) => void;
  onOfflineQueued?: (queue: OutboxMutation[]) => void;
}): Promise<MutationResult> {
  const { id, previousExpenses, userId, cloud, applyState, persistGuest, onOfflineQueued } = params;

  const previousIndex = previousExpenses.findIndex((e) => e.id === id);
  if (previousIndex === -1) {
    return { ok: false, error: 'Expense not found.' };
  }
  const previousItem = previousExpenses[previousIndex];

  // Backend/mutation-level protection: linked Udhar principal and repayment entries
  // must NEVER be deleted from ordinary Transactions (causes Net Worth drift).
  if (isLinkedUdharExpense(previousItem)) {
    return { ok: false, error: LINKED_UDHAR_EDIT_DELETE_ERROR };
  }

  let nextSnapshot: ExpenseEntry[] = [];
  applyState((prev) => {
    nextSnapshot = prev.filter((e) => e.id !== id);
    return nextSnapshot;
  });

  if (!userId || !cloud) {
    persistGuest(nextSnapshot);
    return { ok: true };
  }

  const queueOffline = (reason?: string | null) => {
    const q = enqueueOutboxMutation(userId, {
      id: `mut-${Date.now()}`,
      clientMutationId: `del-${id}-${Date.now()}`,
      kind: 'delete_expense',
      targetId: id,
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: reason ?? 'Offline',
    });
    onOfflineQueued?.(q);
    return { ok: true, savedOffline: true };
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return queueOffline('Waiting for internet');
  }

  const restore = () => {
    applyState((prev) => {
      if (prev.some((e) => e.id === previousItem.id)) return prev;
      const copy = [...prev];
      const idx = Math.min(previousIndex, copy.length);
      copy.splice(idx, 0, previousItem);
      return copy;
    });
  };

  try {
    const res = await cloud.deleteExpense(id);
    if (res.error || !res.deleted) {
      if (isNetworkLikelyError(res.error)) {
        return queueOffline(res.error);
      }
      restore();
      return {
        ok: false,
        error:
          res.error || 'Could not delete expense from cloud (no matching record or permission denied).',
      };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cloud delete failed.';
    if (isNetworkLikelyError(msg)) {
      return queueOffline(msg);
    }
    restore();
    return { ok: false, error: msg };
  }
}
