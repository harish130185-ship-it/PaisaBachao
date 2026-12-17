import { describe, expect, it } from 'vitest';
import {
  advanceDueDateSafe,
  buildV4LocalImportPreview,
  clearV4OutboxForSignOut,
  enqueueV4Outbox,
  getSyncDisplayLabel,
  hasRecordConflict,
  readV4Outbox,
} from '@/lib/cloudSyncHelpers';
import type { BillReminder, FinanceAccount, RecurringRule, UdharEntry } from '@/types/domain';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('V4 cloud sync helpers & regression safety', () => {
  it('advances monthly 29/30/31 due dates safely without skipping February', () => {
    expect(advanceDueDateSafe('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(advanceDueDateSafe('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(advanceDueDateSafe('2028-01-31', 'monthly', 31)).toBe('2028-02-29'); // leap year
    expect(advanceDueDateSafe('2026-03-31', 'monthly', 31)).toBe('2026-04-30');
    expect(advanceDueDateSafe('2026-11-30', 'quarterly', 30)).toBe('2027-02-28');
    expect(advanceDueDateSafe('2024-02-29', 'yearly', 29)).toBe('2025-02-28');
    expect(advanceDueDateSafe('2026-12-31', 'monthly', 31)).toBe('2027-01-31');
  });

  it('detects remote conflicts to prevent silent overwrites across devices', () => {
    expect(
      hasRecordConflict({
        baseUpdatedAt: '2026-12-17T10:00:00.000Z',
        remoteUpdatedAt: '2026-12-17T10:00:05.000Z',
      }),
    ).toBe(true);
    expect(
      hasRecordConflict({
        baseUpdatedAt: '2026-12-17T10:00:05.000Z',
        remoteUpdatedAt: '2026-12-17T10:00:05.000Z',
      }),
    ).toBe(false);
    expect(
      hasRecordConflict({
        baseUpdatedAt: '2026-12-17T10:00:10.000Z',
        remoteUpdatedAt: '2026-12-17T10:00:05.000Z',
      }),
    ).toBe(false);
    expect(
      hasRecordConflict({
        baseUpdatedAt: null,
        remoteUpdatedAt: '2026-12-17T10:00:05.000Z',
      }),
    ).toBe(false);
  });

  it('makes one-time local import idempotent when run twice (zero duplicates, zero lost records)', () => {
    const localAccounts: FinanceAccount[] = [
      { id: 'acc-local-1', name: 'SBI Savings', kind: 'savings', openingBalance: 5000, upiEnabled: true },
    ];
    const localUdhar: UdharEntry[] = [
      {
        id: 'udhar-local-1',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 0,
        entryDate: '2026-12-15',
        status: 'open',
        repayments: [],
      },
    ];
    const localRecurring: RecurringRule[] = [
      {
        id: 'rec-local-1',
        description: 'Laptop EMI',
        amount: 2499,
        category: 'EMI',
        transactionType: 'expense',
        paymentMethod: 'netbanking',
        frequency: 'monthly',
        dayOfMonth: 5,
        nextDueDate: '2027-01-05',
        active: true,
      },
    ];
    const localBills: BillReminder[] = [
      {
        id: 'bill-local-1',
        title: 'Home Loan EMI',
        category: 'Loan EMI',
        amount: 15000,
        dueDate: '2027-01-10',
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: false,
        paymentHistory: [],
      },
    ];

    const first = buildV4LocalImportPreview({
      localAccounts,
      localUdhar,
      localRecurring,
      localBills,
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });
    expect(first.hasData).toBe(true);
    expect(first.accountsToImport).toHaveLength(1);
    expect(first.udharToImport).toHaveLength(1);
    expect(first.recurringToImport).toHaveLength(1);
    expect(first.billsToImport).toHaveLength(1);
    expect(first.skippedDuplicates).toBe(0);

    // Simulate cloud rows now having been imported once with generated UUIDs + preserved clientMutationId
    const second = buildV4LocalImportPreview({
      localAccounts,
      localUdhar,
      localRecurring,
      localBills,
      cloudState: {
        accounts: [{ ...first.accountsToImport[0], id: 'uuid-acc-1' }],
        udharEntries: [{ ...first.udharToImport[0], id: 'uuid-udhar-1' }],
        recurringRules: [{ ...first.recurringToImport[0], id: 'uuid-rec-1' }],
        billReminders: [{ ...first.billsToImport[0], id: 'uuid-bill-1' }],
      },
    });
    expect(second.hasData).toBe(false);
    expect(second.accountsToImport).toHaveLength(0);
    expect(second.udharToImport).toHaveLength(0);
    expect(second.recurringToImport).toHaveLength(0);
    expect(second.billsToImport).toHaveLength(0);
    expect(second.skippedDuplicates).toBe(4);
  });

  it('deduplicates offline V4 outbox updates and wipes authenticated queues on sign-out', () => {
    const storage = createMemoryStorage();
    enqueueV4Outbox(
      'user-a',
      {
        id: 'q1',
        table: 'recurring_rules',
        op: 'upsert',
        targetId: 'rec-1',
        clientMutationId: 'mut-1',
        payload: { active: true },
        createdAt: '2026-12-17T10:00:00Z',
        attempts: 0,
      },
      storage,
    );
    enqueueV4Outbox(
      'user-a',
      {
        id: 'q2',
        table: 'recurring_rules',
        op: 'upsert',
        targetId: 'rec-1',
        clientMutationId: 'mut-1',
        payload: { active: false },
        createdAt: '2026-12-17T10:01:00Z',
        attempts: 0,
      },
      storage,
    );
    const items = readV4Outbox('user-a', storage);
    expect(items).toHaveLength(1);
    expect(items[0]?.payload).toEqual({ active: false });

    // Guest scope never enters authenticated outbox
    enqueueV4Outbox(
      'guest',
      {
        id: 'qg',
        table: 'udhar_entries',
        op: 'upsert',
        targetId: 'u1',
        clientMutationId: 'mg1',
        createdAt: '2026-12-17T10:02:00Z',
        attempts: 0,
      },
      storage,
    );
    expect(readV4Outbox('guest', storage)).toEqual([]);

    clearV4OutboxForSignOut(storage);
    expect(readV4Outbox('user-a', storage)).toEqual([]);
  });

  it('returns clear localized labels for Synced, Pending sync, Device-only, and Sync failed', () => {
    expect(getSyncDisplayLabel('synced', 'en')).toBe('Synced');
    expect(getSyncDisplayLabel('pending_sync', 'en')).toBe('Pending sync');
    expect(getSyncDisplayLabel('device_only', 'en')).toBe('Saved on this device only');
    expect(getSyncDisplayLabel('sync_failed', 'en')).toBe('Sync failed');
    expect(getSyncDisplayLabel('device_only', 'hi')).toContain('डिवाइस');
    expect(getSyncDisplayLabel('pending_sync', 'gu')).toContain('બાકી');
    expect(getSyncDisplayLabel('device_only', 'hg')).toContain('device');
  });
});
