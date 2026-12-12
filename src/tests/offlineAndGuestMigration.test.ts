import { describe, expect, it } from 'vitest';
import {
  clearAuthenticatedCachesOnSignOut,
  enqueueOutboxMutation,
  flushExpenseOutbox,
  readOutbox,
  saveUserScopedCache,
} from '@/lib/offlineSync';
import { buildGuestToAccountPreview } from '@/lib/guestMigration';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { ExpenseCloudAdapter } from '@/lib/expenseSync';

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

describe('offline synchronization and account isolation', () => {
  it('queues offline expenses per user, flushes once without duplicates, and clears cache on sign-out', async () => {
    const storage = createMemoryStorage();

    enqueueOutboxMutation(
      'user-a',
      {
        id: 'm1',
        clientMutationId: 'cm-1',
        kind: 'add_expense',
        targetId: 'offline-1',
        expense: {
          id: 'offline-1',
          description: 'Offline Sabzi',
          amount: 120,
          category: 'Grocery',
          memberLabel: 'Me',
          date: '2026-12-12',
          visibility: 'private',
          isRecurring: false,
          clientMutationId: 'cm-1',
          syncStatus: 'pending',
        },
        createdAt: '2026-12-12T10:00:00Z',
        attempts: 1,
      },
      storage,
    );

    // Duplicate clientMutationId should not duplicate in queue
    enqueueOutboxMutation(
      'user-a',
      {
        id: 'm1-dup',
        clientMutationId: 'cm-1',
        kind: 'add_expense',
        targetId: 'offline-1',
        createdAt: '2026-12-12T10:00:01Z',
        attempts: 1,
      },
      storage,
    );

    expect(readOutbox('user-a', storage)).toHaveLength(1);
    expect(readOutbox('user-b', storage)).toHaveLength(0);

    let insertedCount = 0;
    const cloud: ExpenseCloudAdapter = {
      insertExpense: async () => {
        insertedCount++;
        return { id: 'cloud-100', error: null };
      },
      updateExpense: async () => ({ updated: true, error: null }),
      deleteExpense: async () => ({ deleted: true, error: null }),
    };

    const res = await flushExpenseOutbox({ userId: 'user-a', cloud, storage });
    expect(res.syncedCount).toBe(1);
    expect(res.failedCount).toBe(0);
    expect(insertedCount).toBe(1);
    expect(res.idMappings).toEqual([{ tempId: 'offline-1', realId: 'cloud-100' }]);
    expect(readOutbox('user-a', storage)).toHaveLength(0);

    // Sign out clears authenticated caches while keeping guest storage isolated
    storage.setItem('paisabachao-v2-guest', '{"profile":{}}');
    saveUserScopedCache('user-a', createDefaultAppState(), storage);
    clearAuthenticatedCachesOnSignOut(storage);
    expect(storage.getItem('paisabachao-v3-user-cache:user-a')).toBeNull();
    expect(storage.getItem('paisabachao-v2-guest')).toBe('{"profile":{}}');
  });

  it('builds safe non-destructive Guest-to-Account migration preview filtering duplicates', () => {
    const guest = createDefaultAppState();
    guest.expenses = [
      {
        id: 'g1',
        description: 'Milk',
        amount: 60,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-12',
        visibility: 'private',
        isRecurring: false,
      },
      {
        id: 'g2',
        description: 'Petrol',
        amount: 500,
        category: 'Petrol',
        memberLabel: 'Me',
        date: '2026-12-12',
        visibility: 'private',
        isRecurring: false,
      },
    ];

    const cloud = createDefaultAppState();
    cloud.expenses = [
      {
        id: 'c1',
        description: 'Milk',
        amount: 60,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-12',
        visibility: 'private',
        isRecurring: false,
      },
    ];

    const preview = buildGuestToAccountPreview(guest, cloud);
    expect(preview.hasData).toBe(true);
    expect(preview.duplicateExpensesCount).toBe(1);
    expect(preview.newExpenses).toHaveLength(1);
    expect(preview.newExpenses[0]?.description).toBe('Petrol');
  });
});
