import { describe, expect, it } from 'vitest';
import {
  compareExpensesLatestFirst,
  currentTimeHHmm,
  formatExpenseTime,
  normalizeTimeString,
  sortExpensesLatestFirst,
} from '@/lib/format';
import {
  syncAddExpense,
  syncUpdateExpense,
  type ExpenseCloudAdapter,
} from '@/lib/expenseSync';
import { computeDateRangeSummary } from '@/lib/finance';
import { buildReconciledReportExport } from '@/lib/reportExports';
import { mergePendingExpensesIntoCloud } from '@/lib/offlineSync';
import { createDefaultAppState } from '@/lib/migrationV1';
import { runVoiceCommand } from '@/lib/voiceCommands';
import type { ExpenseEntry } from '@/types/domain';

const makeExpense = (overrides: Partial<ExpenseEntry> = {}): ExpenseEntry => ({
  id: 'exp-1',
  description: 'Tea',
  amount: 20,
  category: 'Food',
  memberLabel: 'Me',
  date: '2026-12-28',
  visibility: 'private',
  familyId: null,
  isRecurring: false,
  recurrenceInterval: null,
  nextDueDate: null,
  ...overrides,
});

describe('expense time parsing and latest-first ordering', () => {
  it('normalizes 24h, 12h, and seconds strings and rejects invalid times', () => {
    expect(normalizeTimeString('08:30')).toEqual({
      hours: 8,
      minutesOfDay: 510,
      seconds: null,
      hhmm: '08:30',
      canonical: '08:30',
    });
    expect(normalizeTimeString('7:45 pm')?.canonical).toBe('19:45');
    expect(normalizeTimeString('12:00 am')?.canonical).toBe('00:00');
    expect(normalizeTimeString('12:30 PM')?.canonical).toBe('12:30');
    expect(normalizeTimeString('21:05:42')?.canonical).toBe('21:05:42');
    expect(normalizeTimeString('24:00')).toBeNull();
    expect(normalizeTimeString('13:00 pm')).toBeNull();
    expect(normalizeTimeString('not-a-time')).toBeNull();
    expect(normalizeTimeString('')).toBeNull();
  });

  it('always places evening expense before morning expense on the same date', () => {
    const morning = makeExpense({
      id: 'morning',
      description: 'Subah Chai',
      time: '08:15',
      createdAt: '2026-12-28T15:00:00.000Z', // even if logged later in the evening
    });
    const afternoon = makeExpense({
      id: 'afternoon',
      description: 'Lunch',
      time: '13:30',
      createdAt: '2026-12-28T08:00:00.000Z',
    });
    const evening = makeExpense({
      id: 'evening',
      description: 'Sham Sabzi',
      time: '19:45',
      createdAt: '2026-12-28T14:15:00.000Z',
    });

    const sorted = sortExpensesLatestFirst([morning, afternoon, evening], 'Asia/Kolkata');
    expect(sorted.map((e) => e.id)).toEqual(['evening', 'afternoon', 'morning']);
  });

  it('sorts newer date ahead of older date regardless of time', () => {
    const olderLate = makeExpense({
      id: 'older-late',
      date: '2026-12-27',
      time: '23:55',
    });
    const newerEarly = makeExpense({
      id: 'newer-early',
      date: '2026-12-28',
      time: '06:00',
    });

    expect(sortExpensesLatestFirst([olderLate, newerEarly]).map((e) => e.id)).toEqual([
      'newer-early',
      'older-late',
    ]);
  });

  it('uses createdAt tie-breaker for multiple expenses added in the same minute', () => {
    const first = makeExpense({
      id: 'first',
      description: 'Tea',
      time: '15:43',
      createdAt: '2026-12-28T10:13:10.000Z',
    });
    const second = makeExpense({
      id: 'second',
      description: 'Samosa',
      time: '15:43',
      createdAt: '2026-12-28T10:13:45.000Z',
    });

    expect(sortExpensesLatestFirst([first, second], 'Asia/Kolkata').map((e) => e.id)).toEqual([
      'second',
      'first',
    ]);
  });

  it('falls back to local createdAt time for legacy entries without entry_time', () => {
    const legacyMorning = makeExpense({
      id: 'legacy-am',
      date: '2026-12-28',
      createdAt: '2026-12-28T03:00:00.000Z', // 08:30 IST
    });
    const legacyEvening = makeExpense({
      id: 'legacy-pm',
      date: '2026-12-28',
      createdAt: '2026-12-28T13:30:00.000Z', // 19:00 IST
    });
    const explicitEarlyMorning = makeExpense({
      id: 'explicit-am',
      date: '2026-12-28',
      time: '07:00',
      createdAt: '2026-12-28T14:00:00.000Z', // logged at 19:30 IST
    });

    expect(
      sortExpensesLatestFirst([legacyMorning, explicitEarlyMorning, legacyEvening], 'Asia/Kolkata').map(
        (e) => e.id,
      ),
    ).toEqual(['legacy-pm', 'legacy-am', 'explicit-am']);
  });

  it('handles UTC-to-IST midnight crossover cleanly when deriving time', () => {
    // 2026-12-27T20:00:00Z = 2026-12-28 01:30 IST
    const istEarlyMorning = makeExpense({
      id: 'ist-0130',
      date: '2026-12-28',
      createdAt: '2026-12-27T20:00:00.000Z',
    });
    // 2026-12-28T05:00:00Z = 2026-12-28 10:30 IST
    const istMorning = makeExpense({
      id: 'ist-1030',
      date: '2026-12-28',
      createdAt: '2026-12-28T05:00:00.000Z',
    });

    expect(
      sortExpensesLatestFirst([istEarlyMorning, istMorning], 'Asia/Kolkata').map((e) => e.id),
    ).toEqual(['ist-1030', 'ist-0130']);
    expect(formatExpenseTime(istEarlyMorning, 'Asia/Kolkata')).toBe('1:30 AM');
    expect(formatExpenseTime(istMorning, 'Asia/Kolkata')).toBe('10:30 AM');
    expect(currentTimeHHmm('Asia/Kolkata', new Date('2026-12-27T20:00:00.000Z'))).toBe('01:30');
  });

  it('does not leak backdated creation time as display time when date differs', () => {
    const backdated = makeExpense({
      id: 'backdated',
      date: '2026-12-20',
      createdAt: '2026-12-28T10:00:00.000Z',
    });
    expect(formatExpenseTime(backdated, 'Asia/Kolkata')).toBe('');
  });

  it('keeps state sorted and sends entry_time in syncAddExpense / syncUpdateExpense', async () => {
    const insertedPayloads: Array<{ entry_time?: string | null }> = [];
    const updatedPayloads: Array<{ entry_time?: string | null }> = [];
    let state: ExpenseEntry[] = [
      makeExpense({ id: 'pm', description: 'Dinner', time: '20:00' }),
    ];

    const cloud: ExpenseCloudAdapter = {
      insertExpense: async (payload) => {
        insertedPayloads.push(payload);
        return { id: 'am-real', error: null };
      },
      updateExpense: async (_id, payload) => {
        updatedPayloads.push(payload);
        return { updated: true, error: null };
      },
      deleteExpense: async () => ({ deleted: true, error: null }),
    };

    const addRes = await syncAddExpense({
      entry: makeExpense({ id: 'am', description: 'Breakfast', time: '8:30 am' }),
      userId: 'u1',
      familyGroupId: null,
      timeZone: 'Asia/Kolkata',
      cloud,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: () => {},
    });

    expect(addRes.ok).toBe(true);
    expect(insertedPayloads[0]?.entry_time).toBe('08:30');
    expect(state.map((e) => e.id)).toEqual(['pm', 'am-real']);

    const updRes = await syncUpdateExpense({
      id: 'am-real',
      patch: { time: '22:15' },
      previousExpenses: state,
      userId: 'u1',
      familyGroupId: null,
      timeZone: 'Asia/Kolkata',
      cloud,
      applyState: (updater) => {
        state = updater(state);
      },
      persistGuest: () => {},
    });

    expect(updRes.ok).toBe(true);
    expect(updatedPayloads[0]?.entry_time).toBe('22:15');
    expect(state.map((e) => e.id)).toEqual(['am-real', 'pm']);
  });

  it('orders computeDateRangeSummary, report exports, offline merge, and voice last-entry lookup by time', () => {
    const morning = makeExpense({ id: 'm', description: 'Subah Milk', time: '07:30' });
    const evening = makeExpense({ id: 'e', description: 'Sham Grocery', time: '19:15' });

    const summary = computeDateRangeSummary({
      startDate: '2026-12-28',
      endDate: '2026-12-28',
      expenses: [morning, evening],
      incomes: [],
      goals: [],
      timeZone: 'Asia/Kolkata',
    });
    expect(summary.filteredExpenses.map((x) => x.id)).toEqual(['e', 'm']);

    const exported = buildReconciledReportExport({
      startDate: '2026-12-28',
      endDate: '2026-12-28',
      expenses: [morning, evening],
      incomes: [],
      timeZone: 'Asia/Kolkata',
    });
    expect(exported.rows.map((r) => r.description)).toEqual(['Sham Grocery', 'Subah Milk']);

    const merged = mergePendingExpensesIntoCloud(
      [evening],
      [
        {
          id: 'mut-1',
          clientMutationId: 'c1',
          kind: 'add_expense',
          targetId: 'm',
          expense: morning,
          createdAt: '2026-12-28T15:00:00.000Z',
          attempts: 1,
        },
      ],
      'Asia/Kolkata',
    );
    expect(merged.map((x) => x.id)).toEqual(['e', 'm']);

    const appState = createDefaultAppState();
    appState.expenses = [morning, evening];
    const voiceRes = runVoiceCommand('pichhli entry dikhao', appState, '2026-12-28');
    expect(voiceRes.matched).toBe(true);
    if (voiceRes.matched) {
      expect(voiceRes.targetExpense?.id).toBe('e');
    }

    expect(compareExpensesLatestFirst(evening, morning, 'Asia/Kolkata')).toBeLessThan(0);
  });
});
