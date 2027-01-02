import type {
  AppDataState,
  BillReminder,
  FinanceAccount,
  RecurringRule,
  UdharEntry,
  UserProfile,
} from '@/types/domain';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string | null | undefined): boolean {
  return Boolean(id && UUID_RE.test(id));
}

/**
 * Advances a recurring due date safely across shorter months (e.g., Jan 31 -> Feb 28 / Feb 29,
 * never skipping February into March!).
 */
export function advanceDueDateSafe(
  dueDateIso: string,
  frequency: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly',
  anchorDayOfMonth?: number | null,
): string {
  const m = dueDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dueDateIso;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1; // 0-based
  const day = Number(m[3]);
  const targetAnchor = anchorDayOfMonth && anchorDayOfMonth >= 1 && anchorDayOfMonth <= 31 ? anchorDayOfMonth : day;

  if (frequency === 'daily') {
    const dt = new Date(Date.UTC(year, month, day + 1));
    return dt.toISOString().slice(0, 10);
  }
  if (frequency === 'weekly') {
    const dt = new Date(Date.UTC(year, month, day + 7));
    return dt.toISOString().slice(0, 10);
  }
  const monthDelta = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const totalMonths = year * 12 + month + monthDelta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = totalMonths % 12;
  const maxDay = new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(targetAnchor, maxDay);
  return `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Detects whether a cloud record was modified more recently than the local base version
 * the user started editing, preventing silent last-write-wins overwrites across devices.
 */
export function hasRecordConflict(params: {
  baseUpdatedAt?: string | null;
  remoteUpdatedAt?: string | null;
}): boolean {
  if (!params.baseUpdatedAt || !params.remoteUpdatedAt) return false;
  const baseMs = Date.parse(params.baseUpdatedAt);
  const remoteMs = Date.parse(params.remoteUpdatedAt);
  if (!Number.isFinite(baseMs) || !Number.isFinite(remoteMs)) return false;
  return remoteMs > baseMs + 1000;
}

export interface V4UdharImportConflict {
  local: UdharEntry;
  cloud: UdharEntry;
  reason: 'repayment_mismatch';
}

export interface V4LocalImportPreview {
  hasData: boolean;
  accountsToImport: FinanceAccount[];
  udharToImport: UdharEntry[];
  udharConflicts: V4UdharImportConflict[];
  recurringToImport: RecurringRule[];
  billsToImport: BillReminder[];
  skippedDuplicates: number;
}

function normalizeUdharStatusForCompare(u: Pick<UdharEntry, 'principalAmount' | 'repaidAmount' | 'status'>): UdharEntry['status'] {
  if (u.status === 'open' || u.status === 'partial' || u.status === 'settled') {
    return u.status;
  }
  const principalPaise = Math.max(0, Math.round((Number(u.principalAmount) || 0) * 100));
  const repaidPaise = Math.max(0, Math.round((Number(u.repaidAmount) || 0) * 100));
  if (principalPaise > 0 && repaidPaise >= principalPaise) return 'settled';
  if (repaidPaise > 0) return 'partial';
  return 'open';
}

function normalizeRepaymentsForCompare(
  raw: UdharEntry['repayments'] | undefined,
  fallbackDate: string,
): Array<{ id: string; amountPaise: number; date: string; note: string | null }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ id: string; amountPaise: number; date: string; note: string | null }> = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const amt = Number(item.amount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const note = typeof item.note === 'string' && item.note.trim() ? item.note.trim() : null;
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `rep-import-${idx + 1}`,
      amountPaise: Math.round(amt * 100),
      date: typeof item.date === 'string' && item.date.trim() ? item.date.trim() : fallbackDate,
      note,
    });
  });
  return out;
}

/**
 * Confirms whether two Udhar records agree on repayment amount, repayment history, and status.
 * A fingerprint match alone is ONLY a possible duplicate; differing repayment state must be
 * surfaced as a conflict ("Needs review") rather than silently skipped.
 */
export function doUdharRepaymentsAgree(
  local: Pick<UdharEntry, 'principalAmount' | 'repaidAmount' | 'status' | 'repayments' | 'entryDate'>,
  cloud: Pick<UdharEntry, 'principalAmount' | 'repaidAmount' | 'status' | 'repayments' | 'entryDate'>,
): boolean {
  const localRepaidPaise = Math.max(0, Math.round((Number(local.repaidAmount) || 0) * 100));
  const cloudRepaidPaise = Math.max(0, Math.round((Number(cloud.repaidAmount) || 0) * 100));
  if (localRepaidPaise !== cloudRepaidPaise) return false;

  if (normalizeUdharStatusForCompare(local) !== normalizeUdharStatusForCompare(cloud)) {
    return false;
  }

  const localHistory = normalizeRepaymentsForCompare(local.repayments, local.entryDate);
  const cloudHistory = normalizeRepaymentsForCompare(cloud.repayments, cloud.entryDate);
  if (localHistory.length !== cloudHistory.length) return false;
  for (let i = 0; i < localHistory.length; i += 1) {
    const l = localHistory[i];
    const c = cloudHistory[i];
    if (l.id !== c.id || l.amountPaise !== c.amountPaise || l.date !== c.date || l.note !== c.note) {
      return false;
    }
  }
  return true;
}

function stableMutationKey(prefix: string, rawId: string, fallback: string): string {
  return `${prefix}:${rawId || fallback}`;
}

function fingerprintAccount(a: FinanceAccount): string {
  return `${a.name.trim().toLowerCase()}|${a.kind}`;
}

function fingerprintUdhar(u: UdharEntry): string {
  return `${u.personName.trim().toLowerCase()}|${u.direction}|${Math.round(u.principalAmount * 100)}|${u.entryDate}`;
}

function fingerprintRecurring(r: RecurringRule): string {
  return `${r.description.trim().toLowerCase()}|${Math.round(r.amount * 100)}|${r.frequency}|${r.dayOfMonth ?? ''}`;
}

function fingerprintBill(b: BillReminder): string {
  return `${b.title.trim().toLowerCase()}|${Math.round(b.amount * 100)}|${b.category}|${b.dueDate}`;
}

/**
 * Builds a duplicate-free one-time preview for importing legacy device-local V4 records
 * (Accounts, Udhar, Recurring Rules, Bill Reminders) into the currently signed-in account.
 * Never overwrites existing cloud rows; running import twice produces zero duplicates.
 */
export function buildV4LocalImportPreview(params: {
  localAccounts?: FinanceAccount[];
  localUdhar?: UdharEntry[];
  localRecurring?: RecurringRule[];
  localBills?: BillReminder[];
  cloudState: Pick<AppDataState, 'accounts' | 'udharEntries' | 'recurringRules' | 'billReminders'>;
}): V4LocalImportPreview {
  const cloudAccounts = params.cloudState.accounts ?? [];
  const cloudUdhar = params.cloudState.udharEntries ?? [];
  const cloudRecurring = params.cloudState.recurringRules ?? [];
  const cloudBills = params.cloudState.billReminders ?? [];

  let skippedDuplicates = 0;

  const accMutSet = new Set(cloudAccounts.map((a) => a.clientMutationId).filter(Boolean));
  const accFpSet = new Set(cloudAccounts.map(fingerprintAccount));
  const accIdSet = new Set(cloudAccounts.map((a) => a.id));
  const accountsToImport: FinanceAccount[] = [];
  for (const a of params.localAccounts ?? []) {
    // Skip untouched auto-seeded defaults so new accounts don't duplicate default Cash/Bank
    const mutKey = a.clientMutationId || stableMutationKey('local-acc', a.id, fingerprintAccount(a));
    if (accIdSet.has(a.id) || accMutSet.has(mutKey) || accFpSet.has(fingerprintAccount(a))) {
      skippedDuplicates += 1;
      continue;
    }
    accountsToImport.push({ ...a, clientMutationId: mutKey });
  }

  const udharById = new Map(cloudUdhar.map((u) => [u.id, u]));
  const udharByMut = new Map<string, UdharEntry>();
  const udharByFp = new Map<string, UdharEntry>();
  for (const cu of cloudUdhar) {
    if (cu.clientMutationId) udharByMut.set(cu.clientMutationId, cu);
    const fp = fingerprintUdhar(cu);
    if (!udharByFp.has(fp)) udharByFp.set(fp, cu);
  }
  const udharToImport: UdharEntry[] = [];
  const udharConflicts: V4UdharImportConflict[] = [];
  for (const u of params.localUdhar ?? []) {
    const mutKey = u.clientMutationId || stableMutationKey('local-udhar', u.id, fingerprintUdhar(u));
    const matchedCloud =
      udharById.get(u.id) ??
      udharByMut.get(mutKey) ??
      udharByFp.get(fingerprintUdhar(u));
    if (matchedCloud) {
      if (doUdharRepaymentsAgree(u, matchedCloud)) {
        skippedDuplicates += 1;
      } else {
        udharConflicts.push({
          local: { ...u, clientMutationId: mutKey },
          cloud: matchedCloud,
          reason: 'repayment_mismatch',
        });
      }
      continue;
    }
    udharToImport.push({ ...u, clientMutationId: mutKey });
  }

  const recMutSet = new Set(cloudRecurring.map((r) => r.clientMutationId).filter(Boolean));
  const recFpSet = new Set(cloudRecurring.map(fingerprintRecurring));
  const recIdSet = new Set(cloudRecurring.map((r) => r.id));
  const recurringToImport: RecurringRule[] = [];
  for (const r of params.localRecurring ?? []) {
    const mutKey = r.clientMutationId || stableMutationKey('local-rec', r.id, fingerprintRecurring(r));
    if (recIdSet.has(r.id) || recMutSet.has(mutKey) || recFpSet.has(fingerprintRecurring(r))) {
      skippedDuplicates += 1;
      continue;
    }
    recurringToImport.push({ ...r, clientMutationId: mutKey });
  }

  const billMutSet = new Set(cloudBills.map((b) => b.clientMutationId).filter(Boolean));
  const billFpSet = new Set(cloudBills.map(fingerprintBill));
  const billIdSet = new Set(cloudBills.map((b) => b.id));
  const billsToImport: BillReminder[] = [];
  for (const b of params.localBills ?? []) {
    const mutKey = b.clientMutationId || stableMutationKey('local-bill', b.id, fingerprintBill(b));
    if (billIdSet.has(b.id) || billMutSet.has(mutKey) || billFpSet.has(fingerprintBill(b))) {
      skippedDuplicates += 1;
      continue;
    }
    billsToImport.push({ ...b, clientMutationId: mutKey });
  }

  const hasData =
    accountsToImport.length > 0 ||
    udharToImport.length > 0 ||
    udharConflicts.length > 0 ||
    recurringToImport.length > 0 ||
    billsToImport.length > 0;

  return {
    hasData,
    accountsToImport,
    udharToImport,
    udharConflicts,
    recurringToImport,
    billsToImport,
    skippedDuplicates,
  };
}

export type SyncDisplayStatus =
  | 'synced'
  | 'pending_sync'
  | 'device_only'
  | 'sync_failed';

export function getSyncDisplayLabel(status: SyncDisplayStatus, lang: 'en' | 'hi' | 'hg' | 'gu' = 'en'): string {
  switch (status) {
    case 'synced':
      return lang === 'hi' ? 'सिंक हो गया' : lang === 'gu' ? 'સિંક થયું' : lang === 'hg' ? 'Synced' : 'Synced';
    case 'pending_sync':
      return lang === 'hi' ? 'सिंक पेंडिंग है' : lang === 'gu' ? 'સિંક બાકી છે' : lang === 'hg' ? 'Pending sync' : 'Pending sync';
    case 'device_only':
      return lang === 'hi'
        ? 'सिर्फ इस डिवाइस पर सेव'
        : lang === 'gu'
          ? 'ફક્ત આ ઉપકરણ પર સેવ'
          : lang === 'hg'
            ? 'Sirf is device par saved'
            : 'Saved on this device only';
    case 'sync_failed':
      return lang === 'hi' ? 'सिंक विफल' : lang === 'gu' ? 'સિંક નિષ્ફળ' : lang === 'hg' ? 'Sync failed' : 'Sync failed';
  }
}

export function isV4LocalImportKey(userId: string): string {
  return `paisabachao-v4-local-import-done:${userId}`;
}

export type GenericSyncOutboxReason =
  | 'offline'
  | 'network'
  | 'missing_rpc'
  | 'missing_table'
  | 'dependency_pending'
  | 'conflict'
  | 'error';

export interface GenericSyncOutboxItem {
  id: string;
  table: 'finance_accounts' | 'udhar_entries' | 'recurring_rules' | 'bill_reminders';
  op:
    | 'upsert'
    | 'delete'
    | 'pay_bill_atomic'
    | 'create_udhar_atomic'
    | 'repay_udhar_atomic'
    | 'reverse_repayment_udhar_atomic'
    | 'update_udhar_atomic'
    | 'delete_udhar_atomic';
  targetId: string;
  clientMutationId: string;
  payload?: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string | null;
  reason?: GenericSyncOutboxReason;
  conflict?: boolean;
}

export const REALTIME_DISCONNECTED_POLL_MS = 45_000;
export const REALTIME_SUBSCRIBED_FALLBACK_POLL_MS = 120_000;
export const REALTIME_MIN_POLL_GAP_MS = 15_000;

/**
 * Decides whether a bounded periodic sync refresh should fire right now.
 * Runs even when Broadcast reports SUBSCRIBED if no Broadcast event or refresh
 * has arrived within the silent-channel window, while skipping hidden/offline
 * tabs and overlapping refreshes.
 */
export function shouldRunPeriodicSyncPoll(params: {
  nowMs: number;
  lastRefreshAtMs: number;
  lastBroadcastAtMs: number;
  isVisible: boolean;
  isOnline: boolean;
  isRefreshing: boolean;
  userSubscribed: boolean;
  hasActiveFamily: boolean;
  familySubscribed: boolean;
  disconnectedPollMs?: number;
  subscribedFallbackPollMs?: number;
  minGapMs?: number;
}): boolean {
  const {
    nowMs,
    lastRefreshAtMs,
    lastBroadcastAtMs,
    isVisible,
    isOnline,
    isRefreshing,
    userSubscribed,
    hasActiveFamily,
    familySubscribed,
    disconnectedPollMs = REALTIME_DISCONNECTED_POLL_MS,
    subscribedFallbackPollMs = REALTIME_SUBSCRIBED_FALLBACK_POLL_MS,
    minGapMs = REALTIME_MIN_POLL_GAP_MS,
  } = params;

  if (!isVisible || !isOnline || isRefreshing) return false;
  if (lastRefreshAtMs > 0 && nowMs - lastRefreshAtMs < minGapMs) return false;

  const allChannelsSubscribed = userSubscribed && (!hasActiveFamily || familySubscribed);
  if (!allChannelsSubscribed) {
    return nowMs - lastRefreshAtMs >= disconnectedPollMs;
  }

  const lastActivityMs = Math.max(lastRefreshAtMs, lastBroadcastAtMs);
  return nowMs - lastActivityMs >= subscribedFallbackPollMs;
}

/**
 * Remaps targetId and payload.p_udhar_id on queued dependent Udhar mutations if
 * the server isolated a cross-user UUID collision under a new canonical udhar_id.
 */
export function remapQueuedUdharParentId(
  queue: GenericSyncOutboxItem[],
  oldUdharId: string,
  newUdharId: string,
): GenericSyncOutboxItem[] {
  if (!oldUdharId || !newUdharId || oldUdharId === newUdharId) return queue;
  return queue.map((item) => {
    if (item.table !== 'udhar_entries' || item.targetId !== oldUdharId) return item;
    if (item.op === 'create_udhar_atomic') return item;
    return {
      ...item,
      targetId: newUdharId,
      payload: item.payload ? { ...item.payload, p_udhar_id: newUdharId } : item.payload,
    };
  });
}

/**
 * Derives the authoritative UI sync state so the app NEVER reports 'synced'
 * while any mutation remains queued, device-only, conflicting, or unacknowledged.
 */
export function deriveEffectiveOfflineSyncState(params: {
  expenseOutboxCount: number;
  v4Outbox: GenericSyncOutboxItem[];
  hasDeviceOnlyRecords: boolean;
  isOnline: boolean;
}): 'synced' | 'saved_device' | 'device_only' | 'waiting_internet' | 'sync_failed' {
  const { expenseOutboxCount, v4Outbox, hasDeviceOnlyRecords, isOnline } = params;
  const totalPending = expenseOutboxCount + v4Outbox.length;
  const hasMissingSchema = v4Outbox.some(
    (item) => item.reason === 'missing_rpc' || item.reason === 'missing_table',
  );
  const hasConflict = v4Outbox.some((item) => item.conflict || item.reason === 'conflict');
  const hasError = v4Outbox.some((item) => item.reason === 'error' || item.reason === 'dependency_pending');

  if (hasMissingSchema) return 'device_only';
  if (hasConflict || hasError) return 'sync_failed';
  if (totalPending > 0) return isOnline ? 'saved_device' : 'waiting_internet';
  if (hasDeviceOnlyRecords) return 'device_only';
  return 'synced';
}

const GENERIC_OUTBOX_PREFIX = 'paisabachao-v4-sync-outbox:';

export function readV4Outbox(
  userId: string,
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): GenericSyncOutboxItem[] {
  if (!storage || !userId || userId === 'guest') return [];
  try {
    const raw = storage.getItem(`${GENERIC_OUTBOX_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GenericSyncOutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function writeV4Outbox(
  userId: string,
  items: GenericSyncOutboxItem[],
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  if (!storage || !userId || userId === 'guest') return;
  try {
    storage.setItem(`${GENERIC_OUTBOX_PREFIX}${userId}`, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function enqueueV4Outbox(
  userId: string,
  item: GenericSyncOutboxItem,
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  const prev = readV4Outbox(userId, storage);
  // Dedupe repeated updates to the same targetId + op + clientMutationId by keeping latest payload
  // (repay_udhar_atomic may have multiple distinct partial repayments for the same targetId!)
  const filtered = prev.filter((x) => {
    if (item.op === 'repay_udhar_atomic' || item.op === 'reverse_repayment_udhar_atomic') {
      return !(
        x.table === item.table &&
        x.targetId === item.targetId &&
        x.op === item.op &&
        x.clientMutationId === item.clientMutationId
      );
    }
    return !(x.table === item.table && x.targetId === item.targetId && x.op === item.op);
  });
  writeV4Outbox(userId, [...filtered, item], storage);
}

export function clearV4OutboxForSignOut(
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(GENERIC_OUTBOX_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) storage.removeItem(k);
  } catch {
    // ignore
  }
}

export function isMissingRpcError(errMsg: string): boolean {
  return /could not find the function|function .* does not exist|PGRST202|42883/i.test(errMsg);
}

/**
 * Builds a strictly partial Supabase `profiles` UPDATE payload containing ONLY the keys
 * explicitly changed in `patch`. Prevents two devices changing different settings from
 * stale copies from silently overwriting each other's unrelated preferences.
 */
export function buildPartialProfilePayload(
  patch: Partial<UserProfile>,
  nowIso = new Date().toISOString(),
): {
  base: Record<string, unknown>;
  v3: Record<string, unknown>;
  v4: Record<string, unknown>;
  v42: Record<string, unknown>;
  v43: Record<string, unknown>;
  all: Record<string, unknown>;
} {
  const base: Record<string, unknown> = { updated_at: nowIso };
  const v3: Record<string, unknown> = {};
  const v4: Record<string, unknown> = {};
  const v42: Record<string, unknown> = {};
  const v43: Record<string, unknown> = {};

  if (patch.name !== undefined) base.name = patch.name;
  if (patch.avatarUrl !== undefined) base.avatar_url = patch.avatarUrl;
  if (patch.preferredLanguage !== undefined) base.preferred_language = patch.preferredLanguage;
  if (patch.city !== undefined) base.city = patch.city || null;
  if (patch.pinCode !== undefined) base.pin_code = patch.pinCode || null;
  if (patch.monthlyBudget !== undefined) base.monthly_budget = patch.monthlyBudget;
  if (patch.monthlyIncome !== undefined) base.monthly_income = patch.monthlyIncome;
  if (patch.approxGroceryExpense !== undefined) base.approx_grocery_expense = patch.approxGroceryExpense;
  if (patch.familySize !== undefined) base.family_size = patch.familySize;
  if (patch.preferredPlatforms !== undefined) base.preferred_platforms = patch.preferredPlatforms;
  if (patch.currency !== undefined) base.currency = patch.currency;
  if (patch.notifications !== undefined) base.notifications = patch.notifications;
  if (patch.onboardingCompleted !== undefined) base.onboarding_completed = patch.onboardingCompleted;
  if (patch.onboardingSkipped !== undefined) base.onboarding_skipped = patch.onboardingSkipped;

  if (patch.timezone !== undefined) v3.timezone = patch.timezone;
  if (patch.largeTextMode !== undefined) v3.large_text_mode = patch.largeTextMode;
  if (patch.easyMode !== undefined) v3.easy_mode = patch.easyMode;
  if (patch.highContrastMode !== undefined) v3.high_contrast_mode = patch.highContrastMode;
  if (patch.hideAmounts !== undefined) v3.hide_amounts = patch.hideAmounts;
  if (patch.lastPaymentMethod !== undefined) v3.last_payment_method = patch.lastPaymentMethod;
  if (patch.monthlyBudgets !== undefined) v3.monthly_budgets = patch.monthlyBudgets;
  if (patch.primaryGoals !== undefined) v3.primary_goals = patch.primaryGoals;
  if (patch.dismissedInsights !== undefined) v3.dismissed_insights = patch.dismissedInsights;

  if (patch.simpleMode !== undefined) v4.simple_mode = patch.simpleMode;
  if (patch.quickVoiceSave !== undefined) v4.quick_voice_save = patch.quickVoiceSave;
  if (patch.favoriteCategories !== undefined) v4.favorite_categories = patch.favoriteCategories;
  if (patch.dashboardSections !== undefined) v4.dashboard_prefs = patch.dashboardSections;
  if (patch.themeMode !== undefined) v4.theme_mode = patch.themeMode;

  if (patch.voiceGuidance !== undefined) v42.voice_guidance = patch.voiceGuidance;
  if (patch.voiceModeConsent !== undefined) v42.voice_mode_consent = patch.voiceModeConsent;

  if (patch.voiceSaveOnCommand !== undefined) v43.voice_save_on_command = patch.voiceSaveOnCommand;

  return {
    base,
    v3,
    v4,
    v42,
    v43,
    all: { ...base, ...v3, ...v4, ...v42, ...v43 },
  };
}

/**
 * Merges pending V4 outbox mutations (upserts & deletes) onto freshly loaded cloud rows
 * so background/realtime pulls never clobber pending offline changes or resurrect deleted records.
 */
export function mergePendingV4RecordsIntoCloud<T extends { id: string; syncStatus?: 'synced' | 'pending' | 'saved_device' | 'failed' }>(
  table: GenericSyncOutboxItem['table'],
  cloudRecords: T[],
  v4Outbox: GenericSyncOutboxItem[],
  localFallbackRecords: T[] = [],
): T[] {
  const tableOps = v4Outbox.filter((item) => item.table === table);
  if (tableOps.length === 0) return cloudRecords;

  const deletedIds = new Set(
    tableOps
      .filter((x) => x.op === 'delete' || x.op === 'delete_udhar_atomic')
      .map((x) => x.targetId),
  );
  const upsertedIds = new Set(
    tableOps
      .filter(
        (x) =>
          x.op === 'upsert' ||
          x.op === 'create_udhar_atomic' ||
          x.op === 'repay_udhar_atomic' ||
          x.op === 'reverse_repayment_udhar_atomic' ||
          x.op === 'update_udhar_atomic',
      )
      .map((x) => x.targetId),
  );
  const localById = new Map(localFallbackRecords.map((r) => [r.id, r]));

  const mergedCloud = cloudRecords
    .filter((rec) => !deletedIds.has(rec.id))
    .map((rec) => {
      if (upsertedIds.has(rec.id) && localById.has(rec.id)) {
        return { ...localById.get(rec.id)!, syncStatus: 'pending' as const };
      }
      return rec;
    });

  const cloudIdSet = new Set(cloudRecords.map((r) => r.id));
  const seenPendingAddIds = new Set<string>();
  const pendingAdds: T[] = [];
  for (const op of tableOps) {
    if (
      (op.op === 'upsert' || op.op === 'create_udhar_atomic') &&
      !deletedIds.has(op.targetId) &&
      !cloudIdSet.has(op.targetId) &&
      !seenPendingAddIds.has(op.targetId)
    ) {
      const localRec = localById.get(op.targetId);
      if (localRec) {
        seenPendingAddIds.add(op.targetId);
        pendingAdds.push({ ...localRec, syncStatus: 'pending' as const });
      }
    }
  }

  return pendingAdds.length > 0 ? [...pendingAdds, ...mergedCloud] : mergedCloud;
}
