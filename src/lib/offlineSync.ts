import type { AppDataState, ExpenseEntry } from '@/types/domain';
import type { ExpenseCloudAdapter } from './expenseSync';
import { DEFAULT_TIMEZONE, sortExpensesLatestFirst } from './format';

const USER_CACHE_PREFIX = 'paisabachao-v3-user-cache:';
const USER_OUTBOX_PREFIX = 'paisabachao-v3-user-outbox:';
const USER_UI_PREFS_PREFIX = 'paisabachao-v3-ui-prefs:';

export type OutboxOpKind = 'add_expense' | 'update_expense' | 'delete_expense';

export interface OutboxMutation {
  id: string;
  clientMutationId: string;
  kind: OutboxOpKind;
  targetId: string;
  expense?: ExpenseEntry;
  patch?: Partial<ExpenseEntry>;
  familyGroupId?: string | null;
  createdAt: string;
  attempts: number;
  lastError?: string | null;
}

export interface LocalUiPrefs {
  largeTextMode: boolean;
  easyMode: boolean;
  highContrastMode: boolean;
  hideAmounts: boolean;
  voiceGuidance: boolean;
  lastPaymentMethod: AppDataState['profile']['lastPaymentMethod'];
  monthlyBudgets: Record<string, number>;
  primaryGoals: string[];
  dismissedInsights: string[];
  simpleMode?: boolean;
  quickVoiceSave?: boolean;
  voiceSaveOnCommand?: boolean;
  voiceModeConsent?: boolean;
  favoriteCategories?: string[];
  dashboardSections?: AppDataState['profile']['dashboardSections'];
  accounts?: AppDataState['accounts'];
  udharEntries?: AppDataState['udharEntries'];
  recurringRules?: AppDataState['recurringRules'];
  merchantCategoryRules?: AppDataState['merchantCategoryRules'];
  backupSettings?: AppDataState['backupSettings'];
  backupHistory?: AppDataState['backupHistory'];
  billReminders: AppDataState['billReminders'];
  billHistory: AppDataState['billHistory'];
  savedComparisons: AppDataState['savedComparisons'];
  priceHistory: AppDataState['priceHistory'];
}

export function getOutboxKey(userId: string): string {
  return `${USER_OUTBOX_PREFIX}${userId}`;
}

export function getUserCacheKey(userId: string): string {
  return `${USER_CACHE_PREFIX}${userId}`;
}

export function getUiPrefsKey(scopeId: string): string {
  return `${USER_UI_PREFS_PREFIX}${scopeId}`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function isNetworkLikelyError(errorText?: string | null): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!errorText) return false;
  return /failed to fetch|networkerror|network request failed|load failed|err_internet|net::err_|offline/i.test(
    errorText,
  );
}

export function readOutbox(
  userId: string,
  storage: Pick<Storage, 'getItem'> | null = getSafeLocalStorage(),
): OutboxMutation[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(getOutboxKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OutboxMutation[]) : [];
  } catch {
    return [];
  }
}

export function writeOutbox(
  userId: string,
  queue: OutboxMutation[],
  storage: Pick<Storage, 'setItem'> | null = getSafeLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(getOutboxKey(userId), JSON.stringify(queue));
  } catch {
    // Ignore quota errors
  }
}

export function enqueueOutboxMutation(
  userId: string,
  mutation: OutboxMutation,
  storage: Storage | null = getSafeLocalStorage(),
): OutboxMutation[] {
  const existing = readOutbox(userId, storage);

  const dupIdx = existing.findIndex((item) => item.clientMutationId === mutation.clientMutationId);
  if (dupIdx !== -1) {
    // Keep original payload intact if duplicate lacks full expense payload
    if (!mutation.expense && existing[dupIdx]?.expense) {
      return existing;
    }
    const copy = [...existing];
    copy[dupIdx] = { ...existing[dupIdx], ...mutation };
    writeOutbox(userId, copy, storage);
    return copy;
  }

  const cancelledAdd = existing.some(
    (item) =>
      mutation.kind === 'delete_expense' &&
      item.targetId === mutation.targetId &&
      item.kind === 'add_expense',
  );

  // If user added offline and immediately deleted offline, cancel out
  const filtered = cancelledAdd
    ? existing.filter((item) => !(item.targetId === mutation.targetId && item.kind === 'add_expense'))
    : existing;

  const next = cancelledAdd ? filtered : [...filtered, mutation];
  writeOutbox(userId, next, storage);
  return next;
}

export function saveUserScopedCache(
  userId: string,
  state: AppDataState,
  storage: Pick<Storage, 'setItem'> | null = getSafeLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(getUserCacheKey(userId), JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadUserScopedCache(
  userId: string,
  storage: Pick<Storage, 'getItem'> | null = getSafeLocalStorage(),
): AppDataState | null {
  if (!storage || !userId || userId === 'guest') return null;
  try {
    const raw = storage.getItem(getUserCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppDataState;
    if (!parsed || typeof parsed !== 'object' || parsed.profile?.id !== userId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadScopedUiPrefs(
  scopeId: string,
  storage: Pick<Storage, 'getItem'> | null = getSafeLocalStorage(),
): Partial<LocalUiPrefs> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(getUiPrefsKey(scopeId));
    if (!raw) return {};
    return JSON.parse(raw) as Partial<LocalUiPrefs>;
  } catch {
    return {};
  }
}

export function saveScopedUiPrefs(
  scopeId: string,
  prefs: Partial<LocalUiPrefs>,
  storage: Pick<Storage, 'setItem' | 'getItem'> | null = getSafeLocalStorage(),
): void {
  if (!storage) return;
  try {
    const prev = loadScopedUiPrefs(scopeId, storage);
    storage.setItem(getUiPrefsKey(scopeId), JSON.stringify({ ...prev, ...prefs }));
  } catch {
    // ignore
  }
}

/**
 * Removes sensitive cached user data on sign-out while preserving local Guest Mode
 * isolation.
 */
export function clearAuthenticatedCachesOnSignOut(storage: Storage | null = getSafeLocalStorage()): void {
  if (!storage) return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k) continue;
      if (
        k.startsWith(USER_CACHE_PREFIX) ||
        k.startsWith(USER_OUTBOX_PREFIX) ||
        k.startsWith('paisabachao-v4-sync-outbox:') ||
        (k.startsWith('paisabachao-v3-review-drafts:') && k !== 'paisabachao-v3-review-drafts:guest') ||
        (k.startsWith('paisabachao-v3-review-approved-refs:') && k !== 'paisabachao-v3-review-approved-refs:guest')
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

export interface FlushOutboxResult {
  syncedCount: number;
  failedCount: number;
  remainingQueue: OutboxMutation[];
  idMappings: Array<{ tempId: string; realId: string }>;
}

/**
 * Merges pending offline expense mutations (adds, updates, deletes) onto a freshly pulled
 * cloud expense list so realtime refreshes or reconnect pulls never drop pending edits
 * or resurrect locally deleted items before the outbox flushes.
 */
export function mergePendingExpensesIntoCloud(
  cloudExpenses: ExpenseEntry[],
  queue: OutboxMutation[],
  timeZone = DEFAULT_TIMEZONE,
): ExpenseEntry[] {
  if (!queue.length) return cloudExpenses;
  const deletedIds = new Set(
    queue.filter((m) => m.kind === 'delete_expense').map((m) => m.targetId),
  );
  const updateMap = new Map<string, Partial<ExpenseEntry>>();
  for (const m of queue) {
    if (m.kind === 'update_expense' && m.patch) {
      updateMap.set(m.targetId, { ...(updateMap.get(m.targetId) ?? {}), ...m.patch });
    }
  }
  const applyPatch = (base: ExpenseEntry, patch: Partial<ExpenseEntry>): ExpenseEntry => {
    const merged: ExpenseEntry = { ...base, ...patch, syncStatus: 'pending' as const };
    if ('time' in patch && !patch.time) {
      merged.time = undefined;
    }
    return merged;
  };
  const existingIds = new Set(cloudExpenses.map((e) => e.id));
  const existingMutIds = new Set(
    cloudExpenses.map((e) => e.clientMutationId).filter((x): x is string => Boolean(x)),
  );
  const pendingAdds = queue
    .filter(
      (m) =>
        m.kind === 'add_expense' &&
        m.expense &&
        !deletedIds.has(m.targetId) &&
        !existingIds.has(m.expense.id) &&
        !(m.clientMutationId && existingMutIds.has(m.clientMutationId)),
    )
    .map((m) => {
      const patch = updateMap.get(m.targetId);
      return patch
        ? applyPatch(m.expense!, patch)
        : { ...m.expense!, syncStatus: 'pending' as const };
    });

  const mergedCloud = cloudExpenses
    .filter((e) => !deletedIds.has(e.id))
    .map((e) => {
      const patch = updateMap.get(e.id);
      return patch ? applyPatch(e, patch) : e;
    });

  const combined = pendingAdds.length > 0 ? [...pendingAdds, ...mergedCloud] : mergedCloud;
  return sortExpensesLatestFirst(combined, timeZone);
}

/**
 * Replays queued offline expense mutations sequentially with duplicate prevention.
 */
export async function flushExpenseOutbox(params: {
  userId: string;
  cloud: ExpenseCloudAdapter;
  storage?: Storage | null;
  existingExpenses?: ExpenseEntry[];
}): Promise<FlushOutboxResult> {
  const { userId, cloud, storage = getSafeLocalStorage(), existingExpenses = [] } = params;
  const queue = readOutbox(userId, storage);
  if (queue.length === 0) {
    return { syncedCount: 0, failedCount: 0, remainingQueue: [], idMappings: [] };
  }

  const remaining: OutboxMutation[] = [];
  const idMappings: Array<{ tempId: string; realId: string }> = [];
  const tempToReal = new Map<string, string>();
  let syncedCount = 0;
  let failedCount = 0;

  for (const item of queue) {
    try {
      if (item.kind === 'add_expense' && item.expense) {
        const exp = item.expense;
        // Duplicate check via clientMutationId or exact fingerprint
        const alreadyExists = existingExpenses.find(
          (e) =>
            (e.clientMutationId && e.clientMutationId === item.clientMutationId) ||
            (e.id === exp.id && !e.id.startsWith('offline-')),
        );
        if (alreadyExists) {
          syncedCount++;
          continue;
        }

        const res = await cloud.insertExpense({
          user_id: userId,
          family_id: exp.visibility === 'family' ? (item.familyGroupId ?? null) : null,
          visibility: exp.visibility,
          description: exp.description,
          amount: exp.amount,
          category: exp.category,
          member_label: exp.memberLabel,
          expense_date: exp.date,
          is_recurring: exp.isRecurring,
          recurrence_interval: exp.recurrenceInterval ?? null,
          next_due_date: exp.nextDueDate ?? null,
          bill_storage_path: exp.billStoragePath ?? null,
          notes: exp.notes ?? null,
          payment_method: exp.paymentMethod ?? 'other',
          transaction_type: exp.transactionType ?? 'expense',
          deal_saved_amount: exp.dealSavedAmount ?? 0,
          bill_hash: exp.billHash ?? null,
          client_mutation_id: item.clientMutationId,
          entry_time: exp.time ?? null,
          account_id: exp.accountId ?? null,
          to_account_id: exp.toAccountId ?? null,
          merchant: exp.merchant ?? null,
          person_name: exp.personName ?? null,
          entry_source: exp.entrySource ?? 'manual',
          confidence_score: exp.confidenceScore ?? null,
          udhar_entry_id: exp.udharEntryId ?? null,
        });

        if (res.error || !res.id) {
          failedCount++;
          remaining.push({
            ...item,
            attempts: item.attempts + 1,
            lastError: res.error || 'Sync failed',
          });
        } else {
          syncedCount++;
          tempToReal.set(exp.id, res.id);
          idMappings.push({ tempId: exp.id, realId: res.id });
        }
      } else if (item.kind === 'update_expense' && item.patch) {
        const resolvedId = tempToReal.get(item.targetId) ?? item.targetId;
        const res = await cloud.updateExpense(resolvedId, {
          ...(item.patch.description !== undefined ? { description: item.patch.description } : {}),
          ...(item.patch.amount !== undefined ? { amount: item.patch.amount } : {}),
          ...(item.patch.category !== undefined ? { category: item.patch.category } : {}),
          ...(item.patch.memberLabel !== undefined ? { member_label: item.patch.memberLabel } : {}),
          ...(item.patch.date !== undefined ? { expense_date: item.patch.date } : {}),
          ...(item.patch.visibility !== undefined ? { visibility: item.patch.visibility } : {}),
          ...(item.patch.paymentMethod !== undefined ? { payment_method: item.patch.paymentMethod } : {}),
          ...(item.patch.transactionType !== undefined ? { transaction_type: item.patch.transactionType } : {}),
          ...(item.patch.notes !== undefined ? { notes: item.patch.notes } : {}),
          ...('time' in item.patch ? { entry_time: item.patch.time || null } : {}),
          ...('accountId' in item.patch ? { account_id: item.patch.accountId ?? null } : {}),
          ...('toAccountId' in item.patch ? { to_account_id: item.patch.toAccountId ?? null } : {}),
          ...('merchant' in item.patch ? { merchant: item.patch.merchant ?? null } : {}),
          ...('personName' in item.patch ? { person_name: item.patch.personName ?? null } : {}),
          ...('entrySource' in item.patch ? { entry_source: item.patch.entrySource ?? 'manual' } : {}),
          ...('confidenceScore' in item.patch ? { confidence_score: item.patch.confidenceScore ?? null } : {}),
          ...('udharEntryId' in item.patch ? { udhar_entry_id: item.patch.udharEntryId ?? null } : {}),
          updated_at: new Date().toISOString(),
        });
        if (res.error || !res.updated) {
          failedCount++;
          remaining.push({
            ...item,
            attempts: item.attempts + 1,
            lastError: res.error || 'Update sync failed',
          });
        } else {
          syncedCount++;
        }
      } else if (item.kind === 'delete_expense') {
        const resolvedId = tempToReal.get(item.targetId) ?? item.targetId;
        const res = await cloud.deleteExpense(resolvedId);
        if (res.error || !res.deleted) {
          failedCount++;
          remaining.push({
            ...item,
            attempts: item.attempts + 1,
            lastError: res.error || 'Delete sync failed',
          });
        } else {
          syncedCount++;
        }
      }
    } catch (err) {
      failedCount++;
      remaining.push({
        ...item,
        attempts: item.attempts + 1,
        lastError: err instanceof Error ? err.message : 'Network error',
      });
    }
  }

  writeOutbox(userId, remaining, storage);
  return { syncedCount, failedCount, remainingQueue: remaining, idMappings };
}
