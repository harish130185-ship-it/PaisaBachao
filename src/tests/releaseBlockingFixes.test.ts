import { describe, expect, it, vi } from 'vitest';
import {
  deriveEffectiveOfflineSyncState,
  enqueueV4Outbox,
  readV4Outbox,
  REALTIME_DISCONNECTED_POLL_MS,
  REALTIME_MIN_POLL_GAP_MS,
  REALTIME_SUBSCRIBED_FALLBACK_POLL_MS,
  remapQueuedUdharParentId,
  shouldRunPeriodicSyncPoll,
  type GenericSyncOutboxItem,
} from '@/lib/cloudSyncHelpers';
import {
  clearAuthenticatedCachesOnSignOut,
  countUnsyncedRecordsForSignOut,
  flushExpenseOutbox,
  getOutboxKey,
  getUiPrefsKey,
  getUserCacheKey,
  saveScopedUiPrefs,
  saveUserScopedCache,
} from '@/lib/offlineSync';
import { activeSessionGuard } from '@/lib/accountIsolation';
import {
  buildUdharPrincipalExpense,
  buildUdharRepaymentExpense,
  reconcilePendingUdharStateIntoCloud,
} from '@/lib/udharAccounting';
import {
  computeAccountBalances,
  computeNetWorth,
  computeUdharSummary,
} from '@/lib/finance';
import { buildReconciledReportExport } from '@/lib/reportExports';
import { buildUdharPartyStatement } from '@/lib/udharStatement';
import {
  executeCloudMergeRestore,
  type CloudRestoreDbAdapter,
  type CloudRestoreTable,
} from '@/lib/backupRestore';
import {
  executeV4LocalImport,
  type V4ImportDbAdapter,
  type V4ImportTable,
} from '@/lib/v4LocalImport';
import { buildV4LocalImportPreview } from '@/lib/cloudSyncHelpers';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { ExpenseEntry, FinanceAccount, UdharEntry } from '@/types/domain';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Bounded Realtime Broadcast fallback polling', () => {
  it('polls when SUBSCRIBED if no Broadcast events arrive within the silent window', () => {
    const t0 = 1_000_000;
    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + REALTIME_SUBSCRIBED_FALLBACK_POLL_MS - 1,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: true,
        isOnline: true,
        isRefreshing: false,
        userSubscribed: true,
        hasActiveFamily: true,
        familySubscribed: true,
      }),
    ).toBe(false);

    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + REALTIME_SUBSCRIBED_FALLBACK_POLL_MS,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: true,
        isOnline: true,
        isRefreshing: false,
        userSubscribed: true,
        hasActiveFamily: true,
        familySubscribed: true,
      }),
    ).toBe(true);
  });

  it('suppresses fallback polling when Broadcast is active, tab hidden, offline, refreshing, or within min gap', () => {
    const t0 = 1_000_000;
    // Recent Broadcast event resets activity timer
    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + REALTIME_SUBSCRIBED_FALLBACK_POLL_MS + 10_000,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: t0 + REALTIME_SUBSCRIBED_FALLBACK_POLL_MS,
        isVisible: true,
        isOnline: true,
        isRefreshing: false,
        userSubscribed: true,
        hasActiveFamily: false,
        familySubscribed: false,
      }),
    ).toBe(false);

    // Hidden tab
    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + 500_000,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: false,
        isOnline: true,
        isRefreshing: false,
        userSubscribed: false,
        hasActiveFamily: false,
        familySubscribed: false,
      }),
    ).toBe(false);

    // Offline
    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + 500_000,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: true,
        isOnline: false,
        isRefreshing: false,
        userSubscribed: false,
        hasActiveFamily: false,
        familySubscribed: false,
      }),
    ).toBe(false);

    // Already refreshing (no overlap)
    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + 500_000,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: true,
        isOnline: true,
        isRefreshing: true,
        userSubscribed: false,
        hasActiveFamily: false,
        familySubscribed: false,
      }),
    ).toBe(false);

    // Disconnected poll respects 45s cadence and 15s min gap
    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + REALTIME_MIN_POLL_GAP_MS - 1,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: true,
        isOnline: true,
        isRefreshing: false,
        userSubscribed: true,
        hasActiveFamily: true,
        familySubscribed: false,
      }),
    ).toBe(false);

    expect(
      shouldRunPeriodicSyncPoll({
        nowMs: t0 + REALTIME_DISCONNECTED_POLL_MS,
        lastRefreshAtMs: t0,
        lastBroadcastAtMs: 0,
        isVisible: true,
        isOnline: true,
        isRefreshing: false,
        userSubscribed: true,
        hasActiveFamily: true,
        familySubscribed: false,
      }),
    ).toBe(true);
  });
});

describe('Durable outbox recovery, sync state honesty, and sign-out warning', () => {
  const userId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const udharId = 'cccccccc-1111-4111-8111-cccccccccccc';
  const serverUdharId = 'dddddddd-1111-4111-8111-dddddddddddd';

  it('never reports synced while queued, missing-RPC, conflict, or device-only items remain', () => {
    const baseItem: GenericSyncOutboxItem = {
      id: 'q1',
      table: 'udhar_entries',
      op: 'create_udhar_atomic',
      targetId: udharId,
      clientMutationId: 'm1',
      createdAt: '2027-01-02T10:00:00Z',
      attempts: 1,
    };

    expect(
      deriveEffectiveOfflineSyncState({
        expenseOutboxCount: 0,
        v4Outbox: [{ ...baseItem, reason: 'missing_rpc' }],
        hasDeviceOnlyRecords: false,
        isOnline: true,
      }),
    ).toBe('device_only');

    expect(
      deriveEffectiveOfflineSyncState({
        expenseOutboxCount: 0,
        v4Outbox: [{ ...baseItem, reason: 'conflict', conflict: true }],
        hasDeviceOnlyRecords: false,
        isOnline: true,
      }),
    ).toBe('sync_failed');

    expect(
      deriveEffectiveOfflineSyncState({
        expenseOutboxCount: 0,
        v4Outbox: [{ ...baseItem, reason: 'dependency_pending' }],
        hasDeviceOnlyRecords: false,
        isOnline: true,
      }),
    ).toBe('sync_failed');

    expect(
      deriveEffectiveOfflineSyncState({
        expenseOutboxCount: 0,
        v4Outbox: [{ ...baseItem, reason: 'offline' }],
        hasDeviceOnlyRecords: false,
        isOnline: false,
      }),
    ).toBe('waiting_internet');

    expect(
      deriveEffectiveOfflineSyncState({
        expenseOutboxCount: 0,
        v4Outbox: [],
        hasDeviceOnlyRecords: true,
        isOnline: true,
      }),
    ).toBe('device_only');

    expect(
      deriveEffectiveOfflineSyncState({
        expenseOutboxCount: 0,
        v4Outbox: [],
        hasDeviceOnlyRecords: false,
        isOnline: true,
      }),
    ).toBe('synced');
  });

  it('remaps dependent Udhar ops after server cross-user UUID collision isolation', () => {
    const queue: GenericSyncOutboxItem[] = [
      {
        id: 'q1',
        table: 'udhar_entries',
        op: 'create_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'mut-c',
        payload: { p_id: udharId },
        createdAt: '2027-01-02T10:00:00Z',
        attempts: 0,
      },
      {
        id: 'q2',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'mut-r',
        payload: { p_udhar_id: udharId, p_amount: 250 },
        createdAt: '2027-01-02T10:01:00Z',
        attempts: 0,
      },
      {
        id: 'q3',
        table: 'udhar_entries',
        op: 'update_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'mut-u',
        payload: { p_udhar_id: udharId, p_person_name: 'Ramesh Patel' },
        createdAt: '2027-01-02T10:02:00Z',
        attempts: 0,
      },
      {
        id: 'q4',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'other-id',
        clientMutationId: 'mut-other',
        payload: { p_udhar_id: 'other-id', p_amount: 100 },
        createdAt: '2027-01-02T10:03:00Z',
        attempts: 0,
      },
    ];

    const remapped = remapQueuedUdharParentId(queue, udharId, serverUdharId);
    expect(remapped[0]?.targetId).toBe(udharId);
    expect(remapped[1]?.targetId).toBe(serverUdharId);
    expect(remapped[1]?.payload?.p_udhar_id).toBe(serverUdharId);
    expect(remapped[2]?.targetId).toBe(serverUdharId);
    expect(remapped[2]?.payload?.p_udhar_id).toBe(serverUdharId);
    expect(remapped[3]?.targetId).toBe('other-id');
  });

  it('reconciles all 5 queued missing-RPC Udhar ops across refresh/cold boot with exact Net Worth, reports, and statement', () => {
    const storage = makeMemoryStorage();
    const accounts: FinanceAccount[] = [
      { id: 'bank-1', name: 'HDFC', kind: 'savings', openingBalance: 10000, upiEnabled: true, isDefault: true },
      { id: 'cash-1', name: 'Cash', kind: 'cash', openingBalance: 2000, upiEnabled: false },
    ];

    enqueueV4Outbox(
      userId,
      {
        id: 'q-create',
        table: 'udhar_entries',
        op: 'create_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'mut-create-1',
        payload: {
          p_id: udharId,
          p_person_name: 'Ramesh',
          p_direction: 'given',
          p_principal_amount: 1000,
          p_entry_date: '2027-01-01',
          p_account_id: 'bank-1',
          p_payment_method: 'upi',
          p_is_historical: false,
          p_client_mutation_id: 'mut-create-1',
          p_member_label: 'Me',
        },
        createdAt: '2027-01-01T10:00:00Z',
        attempts: 1,
        reason: 'missing_rpc',
      },
      storage,
    );
    enqueueV4Outbox(
      userId,
      {
        id: 'q-rep-1',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'mut-rep-1',
        payload: {
          p_udhar_id: udharId,
          p_amount: 300,
          p_date: '2027-01-02',
          p_account_id: 'cash-1',
          p_payment_method: 'cash',
          p_repayment_id: 'rep-1',
          p_repayment_mutation_id: 'mut-rep-1',
          p_member_label: 'Me',
        },
        createdAt: '2027-01-02T09:00:00Z',
        attempts: 1,
        reason: 'missing_rpc',
      },
      storage,
    );
    enqueueV4Outbox(
      userId,
      {
        id: 'q-rep-2',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'mut-rep-2',
        payload: {
          p_udhar_id: udharId,
          p_amount: 100,
          p_date: '2027-01-02',
          p_account_id: 'cash-1',
          p_payment_method: 'cash',
          p_repayment_id: 'rep-2',
          p_repayment_mutation_id: 'mut-rep-2',
          p_member_label: 'Me',
        },
        createdAt: '2027-01-02T10:00:00Z',
        attempts: 1,
        reason: 'missing_rpc',
      },
      storage,
    );
    enqueueV4Outbox(
      userId,
      {
        id: 'q-rev',
        table: 'udhar_entries',
        op: 'reverse_repayment_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'urev-1',
        payload: { p_udhar_id: udharId, p_repayment_id: 'rep-2', p_repayment_mutation_id: 'mut-rep-2' },
        createdAt: '2027-01-02T11:00:00Z',
        attempts: 1,
        reason: 'missing_rpc',
      },
      storage,
    );
    enqueueV4Outbox(
      userId,
      {
        id: 'q-upd',
        table: 'udhar_entries',
        op: 'update_udhar_atomic',
        targetId: udharId,
        clientMutationId: 'uupd-1',
        payload: { p_udhar_id: udharId, p_person_name: 'Ramesh Patel', p_notes: 'Verified note' },
        createdAt: '2027-01-02T12:00:00Z',
        attempts: 1,
        reason: 'missing_rpc',
      },
      storage,
    );

    const outbox = readV4Outbox(userId, storage);
    expect(outbox).toHaveLength(5);

    const reconciled = reconcilePendingUdharStateIntoCloud({
      cloudUdharEntries: [],
      cloudExpenses: [],
      v4Outbox: outbox,
    });
    expect(reconciled.udharEntries).toHaveLength(1);
    expect(reconciled.udharEntries[0]?.personName).toBe('Ramesh Patel');
    expect(reconciled.udharEntries[0]?.repaidAmount).toBe(300);
    expect(reconciled.expenses).toHaveLength(2); // 1 principal + 1 remaining repayment

    const balances = computeAccountBalances(accounts, reconciled.expenses, [], reconciled.udharEntries);
    expect(balances.find((b) => b.account.id === 'bank-1')?.balance).toBe(9000);
    expect(balances.find((b) => b.account.id === 'cash-1')?.balance).toBe(2300);

    const nw = computeNetWorth({
      accounts,
      expenses: reconciled.expenses,
      incomes: [],
      udharEntries: reconciled.udharEntries,
    });
    expect(nw.udharReceivable).toBe(700);
    expect(nw.netWorth).toBe(12000);
    expect(computeUdharSummary(reconciled.udharEntries).totalReceivable).toBe(700);

    const report = buildReconciledReportExport({
      startDate: '2027-01-01',
      endDate: '2027-01-31',
      expenses: reconciled.expenses,
      incomes: [],
    });
    expect(report.summary.netExpenses).toBe(0);

    const stmt = buildUdharPartyStatement({
      entries: reconciled.udharEntries,
      personName: 'Ramesh Patel',
      startDate: '2027-01-01',
      endDate: '2027-01-31',
    });
    expect(stmt.closingBalance).toBe(700);

    // Sign-out detection sees unsynced records; confirmed sign-out scrubs caches strictly
    storage.setItem(getOutboxKey(userId), '[]');
    storage.setItem(getUserCacheKey(userId), '{"profile":{"id":"' + userId + '"}}');
    const preSignOut = countUnsyncedRecordsForSignOut({ userId, storage });
    expect(preSignOut.v4OutboxCount).toBe(5);
    expect(preSignOut.totalUnsyncedCount).toBe(5);

    // Cancelled sign-out preserves storage; confirmed sign-out scrubs it for privacy
    clearAuthenticatedCachesOnSignOut(storage);
    expect(readV4Outbox(userId, storage)).toHaveLength(0);
    expect(storage.getItem(getUserCacheKey(userId))).toBeNull();
  });
});

describe('Backup restore uses atomic Udhar bundle RPC under 0015', () => {
  const userId = '11111111-1111-4111-8111-111111111111';

  function makeAdapter() {
    const tables: Record<CloudRestoreTable, Array<Record<string, unknown>>> = {
      expense_categories: [],
      finance_accounts: [],
      udhar_entries: [],
      recurring_rules: [],
      incomes: [],
      expenses: [],
      savings_goals: [],
      bill_reminders: [],
      bill_records: [],
      shopping_lists: [],
      shopping_items: [],
      store_configs: [],
      price_quotes: [],
      saved_basket_comparisons: [],
      wishlist_items: [],
      recharge_plans: [],
      offers: [],
    };
    const restoreUdharBundle = vi.fn(async (rpcParams: Record<string, unknown>) => {
      const udharRow = {
        id: rpcParams.p_id,
        user_id: userId,
        person_name: rpcParams.p_person_name,
        direction: rpcParams.p_direction,
        principal_amount: rpcParams.p_principal_amount,
        repaid_amount: rpcParams.p_repaid_amount,
        client_mutation_id: rpcParams.p_client_mutation_id,
      };
      tables.udhar_entries.push(udharRow);
      const expenseIds: string[] = [];
      const pe = rpcParams.p_principal_expense as Record<string, unknown> | null;
      if (pe) {
        tables.expenses.push({ ...pe, user_id: userId, udhar_entry_id: rpcParams.p_id, visibility: 'private', family_id: null });
        expenseIds.push(String(pe.id));
      }
      const res = (rpcParams.p_repayment_expenses as Array<Record<string, unknown>>) ?? [];
      for (const re of res) {
        tables.expenses.push({ ...re, user_id: userId, udhar_entry_id: rpcParams.p_id, visibility: 'private', family_id: null });
        expenseIds.push(String(re.id));
      }
      return { data: { status: 'restored', udhar_id: rpcParams.p_id, expense_ids: expenseIds }, error: null };
    });

    const directInsertExpense = vi.fn();
    const adapter: CloudRestoreDbAdapter = {
      selectRows: async (table, ownerId) => ({
        data: tables[table].filter((r) => r.user_id === ownerId),
        error: null,
      }),
      insertRow: async (table, payload) => {
        if (table === 'expenses') directInsertExpense(payload);
        tables[table].push({ ...payload });
        return { data: { ...payload }, error: null };
      },
      restoreUdharBundle,
    };

    return { adapter, tables, restoreUdharBundle, directInsertExpense };
  }

  it('routes linked Udhar expenses through restoreUdharBundle and blocks orphan linked expenses', async () => {
    const udhar: UdharEntry = {
      id: 'non-uuid-udhar-1',
      personName: 'Ramesh',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 250,
      entryDate: '2026-12-01',
      status: 'partial',
      repayments: [
        {
          id: 'rep-1',
          amount: 250,
          date: '2026-12-05',
          clientMutationId: 'mut-rep-1',
        },
      ],
      clientMutationId: 'mut-u-1',
    };
    const principalExp = buildUdharPrincipalExpense({
      udhar,
      expenseId: 'non-uuid-exp-p',
      memberLabel: 'Me',
      syncStatus: 'synced',
    });
    const repaymentExp = buildUdharRepaymentExpense({
      udhar,
      repaymentId: 'rep-1',
      repaymentMutationId: 'mut-rep-1',
      expenseId: 'non-uuid-exp-r',
      amount: 250,
      date: '2026-12-05',
      memberLabel: 'Me',
      syncStatus: 'synced',
    });
    const normalExp: ExpenseEntry = {
      id: 'exp-grocery',
      description: 'Rice',
      amount: 500,
      category: 'Grocery',
      memberLabel: 'Me',
      date: '2026-12-06',
      visibility: 'private',
      isRecurring: false,
      transactionType: 'expense',
    };

    const incoming = createDefaultAppState();
    incoming.udharEntries = [udhar];
    incoming.expenses = [normalExp, principalExp, repaymentExp];

    const { adapter, restoreUdharBundle, directInsertExpense, tables } = makeAdapter();
    const res = await executeCloudMergeRestore({ userId, incoming, isOnline: true, adapter });
    expect(res.status).toBe('verified');
    expect(restoreUdharBundle).toHaveBeenCalledTimes(1);
    expect(directInsertExpense).toHaveBeenCalledTimes(1); // Only ordinary grocery expense
    expect(tables.udhar_entries).toHaveLength(1);
    expect(tables.expenses).toHaveLength(3);

    // Orphan linked expense without matching Udhar entry must NOT be directly inserted
    const orphanIncoming = createDefaultAppState();
    orphanIncoming.expenses = [
      {
        ...principalExp,
        id: 'orphan-1',
        udharEntryId: 'missing-parent',
      },
    ];
    const m2 = makeAdapter();
    const orphanRes = await executeCloudMergeRestore({ userId, incoming: orphanIncoming, isOnline: true, adapter: m2.adapter });
    expect(orphanRes.status).toBe('partial_failure');
    expect(orphanRes.failedCount).toBeGreaterThanOrEqual(1);
    expect(m2.directInsertExpense).not.toHaveBeenCalled();
    expect(orphanRes.errors.some((e) => /lacks a matching Udhar entry/i.test(e))).toBe(true);
  });

  it('aborts restore atomically on 0016 rejection without direct insert fallback and retries valid backups without duplicates', async () => {
    const tables: Record<CloudRestoreTable, Array<Record<string, unknown>>> = {
      expense_categories: [],
      finance_accounts: [],
      udhar_entries: [],
      recurring_rules: [],
      incomes: [],
      expenses: [],
      savings_goals: [],
      bill_reminders: [],
      bill_records: [],
      shopping_lists: [],
      shopping_items: [],
      store_configs: [],
      price_quotes: [],
      saved_basket_comparisons: [],
      wishlist_items: [],
      recharge_plans: [],
      offers: [],
    };
    const directInsertUdhar = vi.fn();
    const directInsertExpense = vi.fn();
    const restoreUdharBundle = vi.fn(async (rpcParams: Record<string, unknown>) => {
      const repaid = Number(rpcParams.p_repaid_amount ?? 0);
      const reps = Array.isArray(rpcParams.p_repayments) ? rpcParams.p_repayments : [];
      if (repaid > 0 && reps.length === 0) {
        return {
          data: null,
          error: { code: 'P0001', message: 'Repayment history total (0.00) does not match repaid amount.' },
        };
      }
      const existing = tables.udhar_entries.find(
        (r) => r.id === rpcParams.p_id || r.client_mutation_id === rpcParams.p_client_mutation_id,
      );
      if (existing) {
        return { data: { status: 'already_exists', udhar_id: existing.id, expense_ids: [] }, error: null };
      }
      tables.udhar_entries.push({
        id: rpcParams.p_id,
        user_id: userId,
        person_name: rpcParams.p_person_name,
        direction: rpcParams.p_direction,
        principal_amount: rpcParams.p_principal_amount,
        repaid_amount: rpcParams.p_repaid_amount,
        status: rpcParams.p_status,
        repayments: reps,
        client_mutation_id: rpcParams.p_client_mutation_id,
      });
      const pe = rpcParams.p_principal_expense as Record<string, unknown> | null;
      const expenseIds: string[] = [];
      if (pe) {
        tables.expenses.push({ ...pe, user_id: userId, udhar_entry_id: rpcParams.p_id, visibility: 'private', family_id: null });
        expenseIds.push(String(pe.id));
      }
      return { data: { status: 'restored', udhar_id: rpcParams.p_id, expense_ids: expenseIds }, error: null };
    });

    const adapter: CloudRestoreDbAdapter = {
      selectRows: async (table, ownerId) => ({
        data: tables[table].filter((r) => r.user_id === ownerId),
        error: null,
      }),
      insertRow: async (table, payload) => {
        if (table === 'udhar_entries') directInsertUdhar(payload);
        if (table === 'expenses') directInsertExpense(payload);
        tables[table].push({ ...payload });
        return { data: { ...payload }, error: null };
      },
      restoreUdharBundle,
    };

    // Invalid backup (repaid=600 with empty repayments) must fail atomically with zero writes
    const badUdhar: UdharEntry = {
      id: '22222222-2222-4222-8222-222222222201',
      personName: 'BadHistory',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 600,
      entryDate: '2026-12-01',
      status: 'partial',
      repayments: [],
      clientMutationId: 'bad-mut-1',
    };
    const badIncoming = createDefaultAppState();
    badIncoming.udharEntries = [badUdhar];
    badIncoming.expenses = [
      buildUdharPrincipalExpense({
        udhar: badUdhar,
        expenseId: 'bad-exp-1',
        memberLabel: 'Me',
        syncStatus: 'synced',
      }),
    ];
    const badRes = await executeCloudMergeRestore({ userId, incoming: badIncoming, isOnline: true, adapter });
    expect(badRes.status).toBe('partial_failure');
    expect(directInsertUdhar).not.toHaveBeenCalled();
    expect(directInsertExpense).not.toHaveBeenCalled();
    expect(tables.udhar_entries).toHaveLength(0);
    expect(tables.expenses).toHaveLength(0);

    // Valid backup succeeds once and retry creates zero duplicates
    const goodUdhar: UdharEntry = {
      id: '22222222-2222-4222-8222-222222222202',
      personName: 'ValidParty',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-02',
      status: 'open',
      repayments: [],
      clientMutationId: 'good-mut-1',
    };
    const goodIncoming = createDefaultAppState();
    goodIncoming.udharEntries = [goodUdhar];
    goodIncoming.expenses = [
      buildUdharPrincipalExpense({
        udhar: goodUdhar,
        expenseId: 'good-exp-1',
        memberLabel: 'Me',
        syncStatus: 'synced',
      }),
    ];
    const run1 = await executeCloudMergeRestore({ userId, incoming: goodIncoming, isOnline: true, adapter });
    expect(run1.status).toBe('verified');
    expect(tables.udhar_entries).toHaveLength(1);
    expect(tables.expenses).toHaveLength(1);

    const run2 = await executeCloudMergeRestore({ userId, incoming: goodIncoming, isOnline: true, adapter });
    expect(run2.status).toBe('verified');
    expect(tables.udhar_entries).toHaveLength(1);
    expect(tables.expenses).toHaveLength(1);
    expect(directInsertUdhar).not.toHaveBeenCalled();
  });

  it('routes legacy V4 local import Udhar through restoreUdharBundle without direct insert fallback on 0016 error', async () => {
    const tables: Record<V4ImportTable, Array<Record<string, unknown>>> = {
      finance_accounts: [],
      udhar_entries: [],
      recurring_rules: [],
      bill_reminders: [],
    };
    const directInsertUdhar = vi.fn();
    const restoreUdharBundle = vi.fn(async (rpcParams: Record<string, unknown>) => {
      const repaid = Number(rpcParams.p_repaid_amount ?? 0);
      const reps = Array.isArray(rpcParams.p_repayments) ? rpcParams.p_repayments : [];
      if (repaid > 0 && reps.length === 0) {
        return { data: null, error: { code: 'P0001', message: 'Repayment history total does not match repaid amount.' } };
      }
      const existing = tables.udhar_entries.find(
        (r) => r.id === rpcParams.p_id || r.client_mutation_id === rpcParams.p_client_mutation_id,
      );
      if (existing) {
        return { data: { status: 'already_exists', udhar_id: existing.id, expense_ids: [] }, error: null };
      }
      tables.udhar_entries.push({
        id: rpcParams.p_id,
        user_id: userId,
        person_name: rpcParams.p_person_name,
        direction: rpcParams.p_direction,
        principal_amount: rpcParams.p_principal_amount,
        repaid_amount: rpcParams.p_repaid_amount,
        interest_amount: rpcParams.p_interest_amount,
        entry_date: rpcParams.p_entry_date,
        due_date: rpcParams.p_due_date,
        status: rpcParams.p_status,
        account_id: rpcParams.p_account_id,
        payment_method: rpcParams.p_payment_method,
        is_historical: rpcParams.p_is_historical,
        notes: rpcParams.p_notes,
        repayments: reps,
        client_mutation_id: rpcParams.p_client_mutation_id,
      });
      return { data: { status: 'restored', udhar_id: rpcParams.p_id, expense_ids: [] }, error: null };
    });

    const adapter: V4ImportDbAdapter = {
      selectRows: async (table, ownerId) => ({
        data: tables[table].filter((r) => r.user_id === ownerId),
        error: null,
      }),
      insertRow: async (table, payload) => {
        if (table === 'udhar_entries') directInsertUdhar(payload);
        tables[table].push({ ...payload });
        return { data: { ...payload }, error: null };
      },
      restoreUdharBundle,
    };

    const invalidPreview = buildV4LocalImportPreview({
      localUdhar: [
        {
          id: 'legacy-bad-1',
          personName: 'EmptyHist',
          direction: 'given',
          principalAmount: 1000,
          repaidAmount: 400,
          entryDate: '2026-11-01',
          status: 'partial',
          repayments: [],
        },
      ],
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });
    const badOutcome = await executeV4LocalImport({ userId, preview: invalidPreview, isOnline: true, adapter });
    expect(badOutcome.status).toBe('partial_failure');
    expect(badOutcome.snapshotSafeToClear).toBe(false);
    expect(directInsertUdhar).not.toHaveBeenCalled();
    expect(tables.udhar_entries).toHaveLength(0);

    const validPreview = buildV4LocalImportPreview({
      localUdhar: [
        {
          id: 'legacy-good-1',
          personName: 'ValidHist',
          direction: 'given',
          principalAmount: 1500,
          repaidAmount: 500,
          entryDate: '2026-11-05',
          status: 'partial',
          repayments: [{ id: 'r1', amount: 500, date: '2026-11-10', note: 'Cash' }],
        },
      ],
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });
    const run1 = await executeV4LocalImport({ userId, preview: validPreview, isOnline: true, adapter });
    expect(run1.status).toBe('verified');
    expect(run1.snapshotSafeToClear).toBe(true);
    expect(tables.udhar_entries).toHaveLength(1);
    expect(tables.udhar_entries[0]?.is_historical).toBe(true);
    expect(directInsertUdhar).not.toHaveBeenCalled();

    // Retry produces zero duplicates
    const run2 = await executeV4LocalImport({ userId, preview: validPreview, isOnline: true, adapter });
    expect(run2.status).toBe('verified');
    expect(tables.udhar_entries).toHaveLength(1);
  });
});

describe('Sign-out session generation guard prevents cache & outbox rewrite races', () => {
  it('blocks stale in-flight cache, prefs, and outbox writes across sign-out, account switch, and re-login', async () => {
    const storage = makeMemoryStorage();
    const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const guestState = createDefaultAppState();
    guestState.profile.id = 'guest';
    storage.setItem('paisabachao-v2-guest', JSON.stringify(guestState));
    storage.setItem(getUiPrefsKey('guest'), JSON.stringify({ easyMode: true }));

    const stateA = createDefaultAppState();
    stateA.profile.id = userA;
    stateA.profile.name = 'User A';

    const events: string[] = [];
    const unsubscribe = activeSessionGuard.subscribe(() => {
      const s = activeSessionGuard.state;
      events.push(`${s.scopeId}:${s.signingOut ? 'out' : 'active'}:${s.generation}`);
    });

    try {
      activeSessionGuard.setScope(userA);
      const staleTokenA = activeSessionGuard.capture();
      saveUserScopedCache(userA, stateA, storage, staleTokenA);
      expect(storage.getItem(getUserCacheKey(userA))).not.toBeNull();

      // Queue an expense mutation for User A and start an in-flight outbox flush
      storage.setItem(
        getOutboxKey(userA),
        JSON.stringify([
          {
            id: 'm1',
            clientMutationId: 'mut-1',
            kind: 'add_expense',
            targetId: 'offline-1',
            expense: {
              id: 'offline-1',
              description: 'Chai',
              amount: 20,
              category: 'Food',
              memberLabel: 'Me',
              date: '2027-01-02',
              visibility: 'private',
              isRecurring: false,
              transactionType: 'expense',
            },
            createdAt: '2027-01-02T10:00:00Z',
            attempts: 0,
          },
          {
            id: 'm2',
            clientMutationId: 'mut-2',
            kind: 'delete_expense',
            targetId: 'exp-2',
            createdAt: '2027-01-02T10:01:00Z',
            attempts: 0,
          },
        ]),
      );

      let resolveInsert!: () => void;
      const deleteSpy = vi.fn(async () => ({ deleted: true, error: null }));
      const flushPromise = flushExpenseOutbox({
        userId: userA,
        storage,
        canPersist: () => activeSessionGuard.canWriteCacheForUser(userA, staleTokenA),
        cloud: {
          insertExpense: async () => {
            await new Promise<void>((r) => {
              resolveInsert = r;
            });
            return { id: 'real-1', error: null };
          },
          updateExpense: async () => ({ updated: true, error: null }),
          deleteExpense: deleteSpy,
        },
      });

      // Synchronously begin sign-out BEFORE the async insert completes
      activeSessionGuard.beginSignOut(userA);
      expect(events.some((e) => e.startsWith(`${userA}:out:`))).toBe(true);

      // Late in-flight cache & prefs writes MUST be dropped
      saveUserScopedCache(userA, stateA, storage, staleTokenA);
      saveScopedUiPrefs(userA, { easyMode: true }, storage, staleTokenA);
      // Clear caches as part of completed logout
      clearAuthenticatedCachesOnSignOut(storage);
      expect(storage.getItem(getUserCacheKey(userA))).toBeNull();
      expect(storage.getItem(getOutboxKey(userA))).toBeNull();

      // Now let the stale in-flight outbox request resolve: MUST NOT dispatch m2 or rewrite outbox
      resolveInsert();
      await flushPromise;
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(storage.getItem(getOutboxKey(userA))).toBeNull();

      // Complete sign-out and ensure staleTokenA is STILL rejected (including after switching to B or back to A)
      activeSessionGuard.completeSignOut();
      saveUserScopedCache(userA, stateA, storage, staleTokenA);
      expect(storage.getItem(getUserCacheKey(userA))).toBeNull();

      activeSessionGuard.setScope(userB);
      saveUserScopedCache(userA, stateA, storage, staleTokenA);
      expect(storage.getItem(getUserCacheKey(userA))).toBeNull();

      activeSessionGuard.setScope(userA);
      saveUserScopedCache(userA, stateA, storage, staleTokenA);
      expect(storage.getItem(getUserCacheKey(userA))).toBeNull();

      // Fresh token for re-logged-in User A works normally
      const freshTokenA = activeSessionGuard.capture();
      saveUserScopedCache(userA, stateA, storage, freshTokenA);
      expect(storage.getItem(getUserCacheKey(userA))).not.toBeNull();

      // Guest data and Guest UI prefs remained untouched throughout
      expect(storage.getItem('paisabachao-v2-guest')).not.toBeNull();
      expect(storage.getItem(getUiPrefsKey('guest'))).toContain('true');
    } finally {
      unsubscribe();
      activeSessionGuard.completeSignOut();
    }
  });

  it('safely recovers on failed logout via cancelSignOut without dropping caches while still rejecting pre-signout stale tokens', () => {
    const storage = makeMemoryStorage();
    const userA = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const stateA = createDefaultAppState();
    stateA.profile.id = userA;

    try {
      activeSessionGuard.setScope(userA);
      const beforeSignOutToken = activeSessionGuard.capture();
      saveUserScopedCache(userA, stateA, storage, beforeSignOutToken);
      storage.setItem(getOutboxKey(userA), '[{"id":"kept"}]');

      // Begin sign-out -> async logout fails -> cancelSignOut re-arms fresh generation
      activeSessionGuard.beginSignOut(userA);
      activeSessionGuard.cancelSignOut(userA);

      // Existing cache & outbox were NOT cleared on failed logout
      expect(storage.getItem(getUserCacheKey(userA))).not.toBeNull();
      expect(storage.getItem(getOutboxKey(userA))).toBe('[{"id":"kept"}]');

      // Pre-signout stale token cannot overwrite newer state
      expect(activeSessionGuard.canWriteCacheForUser(userA, beforeSignOutToken)).toBe(false);

      // Fresh token after recovery can persist normally
      const recoveredToken = activeSessionGuard.capture();
      expect(activeSessionGuard.canWriteCacheForUser(userA, recoveredToken)).toBe(true);
    } finally {
      activeSessionGuard.completeSignOut();
    }
  });
});
