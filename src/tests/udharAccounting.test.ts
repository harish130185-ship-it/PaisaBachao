import { describe, expect, it } from 'vitest';
import {
  computeAccountBalances,
  computeMonthlyFinancialSummary,
  computeNetWorth,
} from '@/lib/finance';
import { computeTotalAvailableBalance } from '@/lib/dashboardPrefs';
import {
  applyUdharRepaymentAtomicLocal,
  buildUdharPrincipalExpense,
  validateUdharRepayment,
} from '@/lib/udharAccounting';
import { createDefaultAppState } from '@/lib/migrationV1';
import { enqueueV4Outbox, mergePendingV4RecordsIntoCloud, readV4Outbox } from '@/lib/cloudSyncHelpers';
import type { FinanceAccount, UdharEntry } from '@/types/domain';

const makeAccounts = (): FinanceAccount[] => [
  { id: 'bank-1', name: 'HDFC Savings', kind: 'savings', openingBalance: 10000, upiEnabled: true, isDefault: true },
  { id: 'cash-1', name: 'Cash Wallet', kind: 'cash', openingBalance: 2000, upiEnabled: false },
];

describe('Udhar accounting, overpayment rejection & idempotency', () => {
  it('strictly rejects repayment exceeding outstanding balance (Rs. 1,500 vs Rs. 1,000)', () => {
    const entry: UdharEntry = {
      id: 'u-1',
      personName: 'Ramesh',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-01',
      status: 'open',
      repayments: [],
    };
    const bad = validateUdharRepayment({ entry, amount: 1500, currency: 'INR' });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/exceeds outstanding/i);

    const atomicBad = applyUdharRepaymentAtomicLocal({
      udharEntries: [entry],
      expenses: [],
      udharId: 'u-1',
      amount: 1500,
      date: '2026-12-05',
      repaymentId: 'rep-bad',
      repaymentMutationId: 'mut-bad',
      expenseId: 'exp-bad',
      memberLabel: 'Me',
      syncStatus: 'saved_device',
    });
    expect(atomicBad.ok).toBe(false);
  });

  it('keeps net worth unchanged when lending Rs. 1,000 and receiving Rs. 250 repayment', () => {
    const state = createDefaultAppState();
    const accounts = makeAccounts();
    const initialNw = computeNetWorth({ accounts, expenses: [], incomes: [], udharEntries: [] });
    expect(initialNw.netWorth).toBe(12000);

    // Lend Rs. 1,000 from HDFC Savings
    const udharGiven: UdharEntry = {
      id: 'u-give-1',
      personName: 'Amit',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-02',
      status: 'open',
      accountId: 'bank-1',
      paymentMethod: 'upi',
      repayments: [],
      clientMutationId: 'cm-give-1',
    };
    const giveExp = buildUdharPrincipalExpense({
      udhar: udharGiven,
      expenseId: 'e-give-1',
      memberLabel: 'Me',
      syncStatus: 'saved_device',
    });

    const afterLendBal = computeAccountBalances(accounts, [giveExp], [], [udharGiven]);
    expect(afterLendBal.find((b) => b.account.id === 'bank-1')?.balance).toBe(9000);
    const afterLendNw = computeNetWorth({
      accounts,
      expenses: [giveExp],
      incomes: [],
      udharEntries: [udharGiven],
    });
    expect(afterLendNw.udharReceivable).toBe(1000);
    expect(afterLendNw.netWorth).toBe(12000);

    // Receive Rs. 250 repayment into Cash Wallet
    const repay = applyUdharRepaymentAtomicLocal({
      udharEntries: [udharGiven],
      expenses: [giveExp],
      udharId: 'u-give-1',
      amount: 250,
      date: '2026-12-06',
      accountId: 'cash-1',
      paymentMethod: 'cash',
      repaymentId: 'rep-1',
      repaymentMutationId: 'mut-rep-1',
      expenseId: 'e-rep-1',
      memberLabel: 'Me',
      syncStatus: 'saved_device',
    });
    expect(repay.ok).toBe(true);
    if (!repay.ok) return;

    const afterRepayBal = computeAccountBalances(accounts, repay.nextExpenses, [], repay.nextUdharEntries);
    expect(afterRepayBal.find((b) => b.account.id === 'bank-1')?.balance).toBe(9000);
    expect(afterRepayBal.find((b) => b.account.id === 'cash-1')?.balance).toBe(2250);

    const afterRepayNw = computeNetWorth({
      accounts,
      expenses: repay.nextExpenses,
      incomes: [],
      udharEntries: repay.nextUdharEntries,
    });
    expect(afterRepayNw.udharReceivable).toBe(750);
    expect(afterRepayNw.netWorth).toBe(12000);

    // Must not count as monthly expenses
    const summary = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses: repay.nextExpenses,
      incomes: [],
      goals: [],
      profile: state.profile,
      today: '2026-12-10',
    });
    expect(summary.netExpenses).toBe(0);
    expect(summary.loansGivenTotal).toBe(1000);
    expect(summary.loanRepaymentsTotal).toBe(250);
  });

  it('subtracts account balance when repaying borrowed Udhar and keeps net worth constant', () => {
    const accounts = makeAccounts();
    const borrowed: UdharEntry = {
      id: 'u-borrow-1',
      personName: 'Suresh',
      direction: 'received',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-03',
      status: 'open',
      accountId: 'bank-1',
      paymentMethod: 'upi',
      repayments: [],
    };
    const borrowExp = buildUdharPrincipalExpense({
      udhar: borrowed,
      expenseId: 'e-borrow-1',
      memberLabel: 'Me',
      syncStatus: 'saved_device',
    });
    const afterBorrow = computeAccountBalances(accounts, [borrowExp], [], [borrowed]);
    expect(afterBorrow.find((b) => b.account.id === 'bank-1')?.balance).toBe(11000);
    expect(
      computeNetWorth({ accounts, expenses: [borrowExp], incomes: [], udharEntries: [borrowed] }).netWorth,
    ).toBe(12000);

    // Repay Rs. 250 from bank-1
    const repay = applyUdharRepaymentAtomicLocal({
      udharEntries: [borrowed],
      expenses: [borrowExp],
      udharId: 'u-borrow-1',
      amount: 250,
      date: '2026-12-08',
      accountId: 'bank-1',
      paymentMethod: 'upi',
      repaymentId: 'rep-out-1',
      repaymentMutationId: 'mut-rep-out-1',
      expenseId: 'e-rep-out-1',
      memberLabel: 'Me',
      syncStatus: 'saved_device',
    });
    expect(repay.ok).toBe(true);
    if (!repay.ok) return;

    const balAfter = computeAccountBalances(accounts, repay.nextExpenses, [], repay.nextUdharEntries);
    expect(balAfter.find((b) => b.account.id === 'bank-1')?.balance).toBe(10750);

    const totalAvail = computeTotalAvailableBalance({
      accounts,
      expenses: repay.nextExpenses,
      incomes: [],
      udharEntries: repay.nextUdharEntries,
    });
    expect(totalAvail).toBe(12750);

    const nwAfter = computeNetWorth({
      accounts,
      expenses: repay.nextExpenses,
      incomes: [],
      udharEntries: repay.nextUdharEntries,
    });
    expect(nwAfter.udharPayable).toBe(750);
    expect(nwAfter.netWorth).toBe(12000);
  });

  it('deduplicates repeated repaymentMutationId retries without double-counting', () => {
    const entry: UdharEntry = {
      id: 'u-idem-1',
      personName: 'Neha',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-01',
      status: 'open',
      repayments: [],
    };
    const first = applyUdharRepaymentAtomicLocal({
      udharEntries: [entry],
      expenses: [],
      udharId: 'u-idem-1',
      amount: 400,
      date: '2026-12-04',
      repaymentId: 'r-1',
      repaymentMutationId: 'retry-key-1',
      expenseId: 'e-1',
      memberLabel: 'Me',
      syncStatus: 'pending',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.deduplicated).toBe(false);

    const second = applyUdharRepaymentAtomicLocal({
      udharEntries: first.nextUdharEntries,
      expenses: first.nextExpenses,
      udharId: 'u-idem-1',
      amount: 400,
      date: '2026-12-04',
      repaymentId: 'r-2',
      repaymentMutationId: 'retry-key-1',
      expenseId: 'e-2',
      memberLabel: 'Me',
      syncStatus: 'pending',
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.deduplicated).toBe(true);
    expect(second.updatedUdhar.repaidAmount).toBe(400);
    expect(second.nextExpenses).toHaveLength(1);
  });

  it('supports distinct partial offline repayments in V4 outbox without overwriting each other', () => {
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
      clear: () => {
        map.clear();
      },
      key: () => null,
      length: 0,
    } as Storage;

    enqueueV4Outbox(
      'user-test',
      {
        id: 'q1',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-1',
        clientMutationId: 'rep-m1',
        payload: { p_udhar_id: 'u-1', p_amount: 200, p_repayment_mutation_id: 'rep-m1' },
        createdAt: '2026-12-05T10:00:00Z',
        attempts: 0,
      },
      mockStorage,
    );
    enqueueV4Outbox(
      'user-test',
      {
        id: 'q2',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-1',
        clientMutationId: 'rep-m2',
        payload: { p_udhar_id: 'u-1', p_amount: 300, p_repayment_mutation_id: 'rep-m2' },
        createdAt: '2026-12-05T10:05:00Z',
        attempts: 0,
      },
      mockStorage,
    );
    // Duplicate retry of rep-m1 must dedupe cleanly (still 2 items total!)
    enqueueV4Outbox(
      'user-test',
      {
        id: 'q3',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-1',
        clientMutationId: 'rep-m1',
        payload: { p_udhar_id: 'u-1', p_amount: 200, p_repayment_mutation_id: 'rep-m1' },
        createdAt: '2026-12-05T10:06:00Z',
        attempts: 1,
      },
      mockStorage,
    );

    const outbox = readV4Outbox('user-test', mockStorage);
    expect(outbox).toHaveLength(2);
    const merged = mergePendingV4RecordsIntoCloud(
      'udhar_entries',
      [{ id: 'u-1', personName: 'A', direction: 'given', principalAmount: 1000, repaidAmount: 0, entryDate: '2026-12-01', status: 'open', repayments: [] }],
      outbox,
      [{ id: 'u-1', personName: 'A', direction: 'given', principalAmount: 1000, repaidAmount: 500, entryDate: '2026-12-01', status: 'partial', repayments: [] }],
    );
    expect(merged[0]?.repaidAmount).toBe(500);
  });
});
