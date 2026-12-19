import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyLocalBillPayment,
  canMarkBillPaid,
  getPendingPayBillIds,
  isBillPaidOnDate,
} from '@/lib/billPaymentGuard';
import { advanceDueDateSafe, type GenericSyncOutboxItem } from '@/lib/cloudSyncHelpers';
import type { BillReminder, ExpenseEntry } from '@/types/domain';

function makeLoanEmiBill(): BillReminder {
  return {
    id: 'emi-1',
    title: 'Home Loan EMI',
    category: 'Loan EMI',
    amount: 2499,
    dueDate: '2026-01-31',
    frequency: 'monthly',
    reminderDaysBefore: 3,
    isPaid: false,
    lastPaidDate: null,
    lastPaidInstallmentKey: null,
    anchorDayOfMonth: null,
    linkedExpenseId: null,
    paymentHistory: [],
    syncStatus: 'synced',
  };
}

/**
 * Simulates the atomic PostgreSQL RPC contract from migration 0009 (row lock +
 * account timezone + expected_due_date + same-day lock + rollback on expense error)
 * so we can exercise multi-session & failure scenarios deterministically in unit tests.
 */
function createSimulatedRpcStore(initialBill: BillReminder, accountToday: string) {
  let bill: BillReminder = structuredClone(initialBill);
  let expenses: ExpenseEntry[] = [];
  let currentAccountToday = accountToday;
  let failNextExpense = false;

  const setAccountToday = (iso: string) => {
    currentAccountToday = iso;
  };
  const setFailNextExpense = (fail: boolean) => {
    failNextExpense = fail;
  };
  const getState = () => ({
    bill: structuredClone(bill),
    expenses: structuredClone(expenses),
  });

  const payAtomic = (params: {
    expectedDueDate: string;
    createExpense: boolean;
  }): { status: 'paid' | 'already_paid' | 'already_paid_today' | 'error'; error?: string } => {
    const installmentKey = `${bill.id}:${params.expectedDueDate}`;

    // 1. Expected due date / installment guard
    if (
      bill.isPaid ||
      bill.dueDate !== params.expectedDueDate ||
      bill.lastPaidInstallmentKey === installmentKey
    ) {
      return { status: 'already_paid' };
    }

    // 2. Account-timezone same-day guard
    if (isBillPaidOnDate(bill, currentAccountToday)) {
      return { status: 'already_paid_today' };
    }

    // Snapshot for transactional rollback if expense insert fails
    const prevBill = structuredClone(bill);
    const prevExpenses = structuredClone(expenses);

    try {
      let expenseId: string | null = bill.linkedExpenseId ?? null;
      if (params.createExpense) {
        const mutId = `bill-pay-${bill.id}-${params.expectedDueDate}`;
        const existing = expenses.find((e) => e.clientMutationId === mutId);
        if (!existing) {
          if (failNextExpense) {
            throw new Error('Simulated expense insert failure');
          }
          expenseId = `exp-${expenses.length + 1}`;
          expenses.push({
            id: expenseId,
            description: `${bill.title} (${bill.category})`,
            amount: bill.amount,
            category: 'EMI',
            memberLabel: 'Me',
            date: currentAccountToday,
            visibility: 'private',
            isRecurring: false,
            paymentMethod: 'upi',
            transactionType: 'expense',
            entrySource: 'recurring',
            clientMutationId: mutId,
          });
        } else {
          expenseId = existing.id;
        }
      }

      const anchorDay = bill.anchorDayOfMonth ?? (Number(params.expectedDueDate.slice(8, 10)) || null);
      const nextDueDate =
        bill.frequency === 'one-time'
          ? params.expectedDueDate
          : advanceDueDateSafe(params.expectedDueDate, bill.frequency, anchorDay);

      bill = {
        ...bill,
        isPaid: bill.frequency === 'one-time',
        dueDate: nextDueDate,
        anchorDayOfMonth: anchorDay,
        lastPaidDate: currentAccountToday,
        lastPaidInstallmentKey: installmentKey,
        linkedExpenseId: expenseId,
        paymentHistory: [
          {
            id: `bp-${installmentKey}`,
            paidDate: currentAccountToday,
            amount: bill.amount,
            expenseId,
            installmentKey,
          },
          ...bill.paymentHistory,
        ],
      };

      return { status: 'paid' };
    } catch (err) {
      bill = prevBill;
      expenses = prevExpenses;
      return { status: 'error', error: err instanceof Error ? err.message : 'Transaction failed' };
    }
  };

  return { payAtomic, getState, setAccountToday, setFailNextExpense };
}

describe('Bills & Reminders -> Loan EMI same-day Mark as Paid guard', () => {
  it('advances 31 Jan -> 28 Feb once, blocks same-day re-tap, refresh retry, and second session, then allows 28 Feb -> 31 Mar on a later day', () => {
    const store = createSimulatedRpcStore(makeLoanEmiBill(), '2026-12-19');

    // First payment: 31 Jan -> 28 Feb
    const first = store.payAtomic({ expectedDueDate: '2026-01-31', createExpense: true });
    expect(first.status).toBe('paid');

    const afterFirst = store.getState();
    expect(afterFirst.bill.dueDate).toBe('2026-02-28');
    expect(afterFirst.bill.anchorDayOfMonth).toBe(31);
    expect(afterFirst.bill.isPaid).toBe(false);
    expect(afterFirst.bill.lastPaidDate).toBe('2026-12-19');
    expect(afterFirst.bill.paymentHistory).toHaveLength(1);
    expect(afterFirst.expenses).toHaveLength(1);
    expect(afterFirst.expenses[0]?.amount).toBe(2499);

    // Client guard after UI update: Mark as Paid disabled for rest of local calendar day
    expect(canMarkBillPaid(afterFirst.bill, '2026-12-19')).toEqual({
      allowed: false,
      reason: 'already_paid_today',
      installmentKey: 'emi-1:2026-02-28',
    });

    // Simulated refresh (JSON round-trip from DB/localStorage) & retry on same day
    const reloadedBill = JSON.parse(JSON.stringify(afterFirst.bill)) as BillReminder;
    expect(canMarkBillPaid(reloadedBill, '2026-12-19')).toEqual({
      allowed: false,
      reason: 'already_paid_today',
      installmentKey: 'emi-1:2026-02-28',
    });

    // Second session pressing Pay with stale expected due date (31 Jan)
    const staleSecondSession = store.payAtomic({ expectedDueDate: '2026-01-31', createExpense: true });
    expect(staleSecondSession.status).toBe('already_paid');

    // Second session pressing Pay after refresh with 28 Feb on the SAME day
    const refreshedSecondSession = store.payAtomic({ expectedDueDate: '2026-02-28', createExpense: true });
    expect(refreshedSecondSession.status).toBe('already_paid_today');

    const afterBlockedRetries = store.getState();
    expect(afterBlockedRetries.bill.dueDate).toBe('2026-02-28');
    expect(afterBlockedRetries.bill.paymentHistory).toHaveLength(1);
    expect(afterBlockedRetries.expenses).toHaveLength(1);

    // Genuine later payment on next local calendar day advances 28 Feb -> 31 Mar
    store.setAccountToday('2026-12-20');
    expect(canMarkBillPaid(afterBlockedRetries.bill, '2026-12-20')).toEqual({
      allowed: true,
      installmentKey: 'emi-1:2026-02-28',
    });
    const laterPay = store.payAtomic({ expectedDueDate: '2026-02-28', createExpense: true });
    expect(laterPay.status).toBe('paid');

    const afterLater = store.getState();
    expect(afterLater.bill.dueDate).toBe('2026-03-31');
    expect(afterLater.bill.lastPaidDate).toBe('2026-12-20');
    expect(afterLater.bill.paymentHistory).toHaveLength(2);
    expect(afterLater.expenses).toHaveLength(2);
  });

  it('leaves the 31 Jan installment unpaid with zero history and zero expenses when expense save fails', () => {
    const store = createSimulatedRpcStore(makeLoanEmiBill(), '2026-12-19');
    store.setFailNextExpense(true);

    const failed = store.payAtomic({ expectedDueDate: '2026-01-31', createExpense: true });
    expect(failed.status).toBe('error');

    const state = store.getState();
    expect(state.bill.dueDate).toBe('2026-01-31');
    expect(state.bill.isPaid).toBe(false);
    expect(state.bill.lastPaidDate).toBeNull();
    expect(state.bill.paymentHistory).toHaveLength(0);
    expect(state.expenses).toHaveLength(0);
  });

  it('guards Guest Mode transition, in-progress lock, and offline pending atomic payment queue', () => {
    const initial = makeLoanEmiBill();

    // In-progress lock takes precedence
    expect(canMarkBillPaid(initial, '2026-12-19', ['emi-1'])).toEqual({
      allowed: false,
      reason: 'in_progress',
      installmentKey: 'emi-1:2026-01-31',
    });

    // Pending offline pay_bill_atomic blocks duplicate taps
    const outbox: GenericSyncOutboxItem[] = [
      {
        id: 'q1',
        table: 'bill_reminders',
        op: 'pay_bill_atomic',
        targetId: 'emi-1',
        clientMutationId: 'bill-pay-emi-1-2026-01-31',
        payload: { p_bill_id: 'emi-1', p_expected_due_date: '2026-01-31' },
        createdAt: '2026-12-19T10:00:00.000Z',
        attempts: 1,
      },
    ];
    const pendingIds = getPendingPayBillIds(outbox);
    expect(pendingIds).toEqual(['emi-1']);
    expect(canMarkBillPaid(initial, '2026-12-19', [], pendingIds)).toEqual({
      allowed: false,
      reason: 'payment_pending',
      installmentKey: 'emi-1:2026-01-31',
    });

    // Guest Mode local payment: 31 Jan -> 28 Feb, locked same day even if history alone carries paidDate
    const paidGuest = applyLocalBillPayment(initial, {
      paidDate: '2026-12-19',
      expenseId: 'exp-guest-1',
      syncStatus: 'saved_device',
    });
    expect(paidGuest.dueDate).toBe('2026-02-28');
    expect(paidGuest.anchorDayOfMonth).toBe(31);
    expect(paidGuest.lastPaidDate).toBe('2026-12-19');
    expect(canMarkBillPaid(paidGuest, '2026-12-19').reason).toBe('already_paid_today');
    expect(isBillPaidOnDate({ lastPaidDate: null, paymentHistory: paidGuest.paymentHistory }, '2026-12-19')).toBe(true);
    expect(canMarkBillPaid(paidGuest, '2026-12-20').allowed).toBe(true);
  });

  it('defines migration 0009 with account-timezone same-day guard, expected-due-date check, and strict grants', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/0009_bill_reminder_same_day_guard.sql',
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('create or replace function public.mark_bill_reminder_paid_atomic');
    expect(sql).toContain('from public.profiles');
    expect(sql).toContain("(now() at time zone v_timezone)::date");
    expect(sql).toContain('for update');
    expect(sql).toContain('v_bill.due_date <> p_expected_due_date');
    expect(sql).toContain('v_bill.last_paid_date = v_today');
    expect(sql).toContain("elem->>'paidDate' = v_today::text");
    expect(sql).toContain("'already_paid_today'");
    expect(sql).toContain("'already_paid'");
    expect(sql).toContain('client_mutation_id = v_expense_mut_id');
    expect(sql).toContain('from public, anon;');
    expect(sql).toContain('to authenticated, service_role;');
  });
});
