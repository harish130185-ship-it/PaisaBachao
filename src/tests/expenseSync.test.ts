import { describe, expect, it } from 'vitest';
import {
  syncAddExpense,
  syncDeleteExpense,
  syncUpdateExpense,
  type ExpenseCloudAdapter,
} from '@/lib/expenseSync';
import type { ExpenseEntry } from '@/types/domain';

const sampleExpense = (overrides: Partial<ExpenseEntry> = {}): ExpenseEntry => ({
  id: 'exp-1',
  description: 'Aashirvaad Atta',
  amount: 320,
  category: 'Grocery',
  memberLabel: 'Me',
  date: '2026-12-09',
  visibility: 'private',
  familyId: null,
  isRecurring: false,
  recurrenceInterval: null,
  nextDueDate: null,
  ...overrides,
});

describe('expenseSync cloud rollback and safety', () => {
  it('restores previous expense on cloud update failure and allows retry', async () => {
    let state: ExpenseEntry[] = [sampleExpense()];
    let shouldFail = true;

    const cloud: ExpenseCloudAdapter = {
      insertExpense: async () => ({ id: 'new-1', error: null }),
      updateExpense: async () =>
        shouldFail
          ? { updated: false, error: 'Network timeout' }
          : { updated: true, error: null },
      deleteExpense: async () => ({ deleted: true, error: null }),
    };

    const failRes = await syncUpdateExpense({
      id: 'exp-1',
      patch: { amount: 450, description: 'Updated Atta' },
      previousExpenses: state,
      userId: 'user-1',
      familyGroupId: null,
      cloud,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: () => {},
    });

    expect(failRes.ok).toBe(false);
    expect(failRes.error).toBe('Network timeout');
    expect(state[0]?.amount).toBe(320);
    expect(state[0]?.description).toBe('Aashirvaad Atta');

    // Retry when network recovers
    shouldFail = false;
    const retryRes = await syncUpdateExpense({
      id: 'exp-1',
      patch: { amount: 450, description: 'Updated Atta' },
      previousExpenses: state,
      userId: 'user-1',
      familyGroupId: null,
      cloud,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: () => {},
    });

    expect(retryRes.ok).toBe(true);
    expect(state[0]?.amount).toBe(450);
    expect(state[0]?.description).toBe('Updated Atta');
  });

  it('restores deleted expense at original position when cloud delete fails or RLS denies', async () => {
    const first = sampleExpense({ id: 'exp-1', description: 'Milk' });
    const second = sampleExpense({ id: 'exp-2', description: 'Sabzi' });
    let state: ExpenseEntry[] = [first, second];

    const cloud: ExpenseCloudAdapter = {
      insertExpense: async () => ({ id: null, error: null }),
      updateExpense: async () => ({ updated: false, error: null }),
      deleteExpense: async () => ({ deleted: false, error: null }), // 0 rows deleted (RLS denial)
    };

    const res = await syncDeleteExpense({
      id: 'exp-1',
      previousExpenses: state,
      userId: 'user-1',
      cloud,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: () => {},
    });

    expect(res.ok).toBe(false);
    expect(state.map((e) => e.id)).toEqual(['exp-1', 'exp-2']);
  });

  it('rolls back optimistic insert on cloud add failure and saves cleanly in Guest Mode', async () => {
    let state: ExpenseEntry[] = [];
    let persistedGuest: ExpenseEntry[] = [];

    const failingCloud: ExpenseCloudAdapter = {
      insertExpense: async () => {
        throw new Error('503 Service Unavailable');
      },
      updateExpense: async () => ({ updated: false, error: null }),
      deleteExpense: async () => ({ deleted: false, error: null }),
    };

    const failAdd = await syncAddExpense({
      entry: sampleExpense({ id: 'temp-1' }),
      userId: 'user-1',
      familyGroupId: null,
      cloud: failingCloud,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: (next) => {
        persistedGuest = next;
      },
    });

    expect(failAdd.ok).toBe(false);
    expect(failAdd.error).toContain('503');
    expect(state).toHaveLength(0);

    // Guest mode (userId = null) persists locally cleanly
    const guestAdd = await syncAddExpense({
      entry: sampleExpense({ id: 'guest-1' }),
      userId: null,
      familyGroupId: null,
      cloud: null,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: (next) => {
        persistedGuest = next;
      },
    });

    expect(guestAdd.ok).toBe(true);
    expect(state).toHaveLength(1);
    expect(persistedGuest).toHaveLength(1);
  });
});
