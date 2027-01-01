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
  MAX_MONETARY_AMOUNT,
  reconcilePendingUdharStateIntoCloud,
  rollbackCreatedUdharLocal,
  rollbackDeletedUdharLocal,
  rollbackUdharRepaymentLocal,
  validateUdharPrincipalAmount,
  validateUdharRepayment,
} from '@/lib/udharAccounting';
import { executeCloudMergeRestore } from '@/lib/backupRestore';
import { createDefaultAppState } from '@/lib/migrationV1';
import {
  enqueueV4Outbox,
  mergePendingV4RecordsIntoCloud,
  readV4Outbox,
  type GenericSyncOutboxItem,
} from '@/lib/cloudSyncHelpers';
import type { ExpenseEntry, FinanceAccount, UdharEntry } from '@/types/domain';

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

  it('rejects NaN, Infinity, -Infinity, null, zero, negative, >2 decimals, and out-of-range amounts', () => {
    const entry: UdharEntry = {
      id: 'u-val',
      personName: 'Ramesh',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-01',
      status: 'open',
      repayments: [],
    };
    const badValues: unknown[] = [
      NaN,
      Infinity,
      -Infinity,
      null,
      undefined,
      0,
      -1,
      -0.01,
      0.001,
      100.123,
      MAX_MONETARY_AMOUNT + 0.01,
      10000000000,
    ];
    for (const bad of badValues) {
      expect(validateUdharPrincipalAmount(bad).ok).toBe(false);
      expect(validateUdharRepayment({ entry, amount: bad as number }).ok).toBe(false);
    }

    expect(validateUdharPrincipalAmount(0.01).ok).toBe(true);
    expect(validateUdharPrincipalAmount(19.99).ok).toBe(true);
    expect(validateUdharPrincipalAmount(100.5).ok).toBe(true);
    expect(validateUdharPrincipalAmount(MAX_MONETARY_AMOUNT).ok).toBe(true);
    expect(validateUdharRepayment({ entry, amount: 250.25 }).ok).toBe(true);
  });

  it('prevents the Rs.250 offline pending repayment net-worth drift during refresh/reconnect/cold boot', () => {
    const accounts = makeAccounts();
    const cloudUdhar: UdharEntry[] = [
      {
        id: 'u-1',
        personName: 'Amit',
        direction: 'given',
        principalAmount: 1000,
        repaidAmount: 0,
        entryDate: '2026-12-01',
        status: 'open',
        accountId: 'bank-1',
        repayments: [],
        clientMutationId: 'udhar-u-1',
        syncStatus: 'synced',
      },
    ];
    const cloudExpenses: ExpenseEntry[] = [
      buildUdharPrincipalExpense({
        udhar: cloudUdhar[0]!,
        expenseId: 'e-1',
        memberLabel: 'Me',
        syncStatus: 'synced',
      }),
    ];
    const v4Outbox: GenericSyncOutboxItem[] = [
      {
        id: 'q1',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-1',
        clientMutationId: 'mut-r1',
        payload: {
          p_udhar_id: 'u-1',
          p_amount: 250,
          p_date: '2026-12-05',
          p_account_id: 'cash-1',
          p_payment_method: 'cash',
          p_note: 'Partial cash',
          p_repayment_id: 'rep-r1',
          p_repayment_mutation_id: 'mut-r1',
          p_member_label: 'Me',
        },
        createdAt: '2026-12-05T10:00:00Z',
        attempts: 1,
      },
    ];

    // Even on cold start with empty localFallbackUdharEntries, both Udhar and Cash movement reconcile atomically
    const reconciled = reconcilePendingUdharStateIntoCloud({
      cloudUdharEntries: cloudUdhar,
      cloudExpenses,
      v4Outbox,
      localFallbackUdharEntries: [],
    });

    const bal = computeAccountBalances(accounts, reconciled.expenses, [], reconciled.udharEntries);
    const nw = computeNetWorth({
      accounts,
      expenses: reconciled.expenses,
      incomes: [],
      udharEntries: reconciled.udharEntries,
    });
    expect(reconciled.udharEntries[0]?.repaidAmount).toBe(250);
    expect(reconciled.expenses).toHaveLength(2);
    expect(bal.find((b) => b.account.id === 'bank-1')?.balance).toBe(9000);
    expect(bal.find((b) => b.account.id === 'cash-1')?.balance).toBe(2250);
    expect(nw.udharReceivable).toBe(750);
    expect(nw.netWorth).toBe(12000);
  });

  it('reconciles queued offline create, duplicate retry, two same-day same-amount repayments, and delete atomically', () => {
    const accounts = makeAccounts();
    const baseOps: GenericSyncOutboxItem[] = [
      {
        id: 'q-create',
        table: 'udhar_entries',
        op: 'create_udhar_atomic',
        targetId: 'u-off',
        clientMutationId: 'mut-u-off',
        payload: {
          p_id: 'u-off',
          p_person_name: 'Kiran',
          p_direction: 'given',
          p_principal_amount: 1000,
          p_entry_date: '2026-12-10',
          p_account_id: 'bank-1',
          p_payment_method: 'upi',
          p_is_historical: false,
          p_client_mutation_id: 'mut-u-off',
          p_member_label: 'Me',
        },
        createdAt: '2026-12-10T10:00:00Z',
        attempts: 0,
      },
      {
        id: 'q-rep-1',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-off',
        clientMutationId: 'mut-rep-a',
        payload: {
          p_udhar_id: 'u-off',
          p_amount: 200,
          p_date: '2026-12-11',
          p_account_id: 'cash-1',
          p_payment_method: 'cash',
          p_repayment_id: 'rep-a',
          p_repayment_mutation_id: 'mut-rep-a',
          p_member_label: 'Me',
        },
        createdAt: '2026-12-11T09:00:00Z',
        attempts: 0,
      },
      // Duplicate retry of mut-rep-a must deduplicate
      {
        id: 'q-rep-1-dup',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-off',
        clientMutationId: 'mut-rep-a',
        payload: {
          p_udhar_id: 'u-off',
          p_amount: 200,
          p_date: '2026-12-11',
          p_account_id: 'cash-1',
          p_payment_method: 'cash',
          p_repayment_id: 'rep-a-retry',
          p_repayment_mutation_id: 'mut-rep-a',
          p_member_label: 'Me',
        },
        createdAt: '2026-12-11T09:01:00Z',
        attempts: 1,
      },
      // Distinct legitimate same-day, same-amount repayment MUST NOT merge
      {
        id: 'q-rep-2',
        table: 'udhar_entries',
        op: 'repay_udhar_atomic',
        targetId: 'u-off',
        clientMutationId: 'mut-rep-b',
        payload: {
          p_udhar_id: 'u-off',
          p_amount: 200,
          p_date: '2026-12-11',
          p_account_id: 'cash-1',
          p_payment_method: 'cash',
          p_repayment_id: 'rep-b',
          p_repayment_mutation_id: 'mut-rep-b',
          p_member_label: 'Me',
        },
        createdAt: '2026-12-11T15:00:00Z',
        attempts: 0,
      },
    ];

    const mid = reconcilePendingUdharStateIntoCloud({
      cloudUdharEntries: [],
      cloudExpenses: [],
      v4Outbox: baseOps,
    });
    expect(mid.udharEntries[0]?.repaidAmount).toBe(400);
    expect(mid.udharEntries[0]?.repayments).toHaveLength(2);
    expect(mid.expenses).toHaveLength(3); // 1 principal + 2 repayments
    const midBal = computeAccountBalances(accounts, mid.expenses, [], mid.udharEntries);
    expect(midBal.find((b) => b.account.id === 'bank-1')?.balance).toBe(9000);
    expect(midBal.find((b) => b.account.id === 'cash-1')?.balance).toBe(2400);
    expect(
      computeNetWorth({ accounts, expenses: mid.expenses, incomes: [], udharEntries: mid.udharEntries }).netWorth,
    ).toBe(12000);

    // Adding delete_udhar_atomic removes both Udhar and all 3 linked expenses cleanly
    const afterDel = reconcilePendingUdharStateIntoCloud({
      cloudUdharEntries: [],
      cloudExpenses: [],
      v4Outbox: [
        ...baseOps,
        {
          id: 'q-del',
          table: 'udhar_entries',
          op: 'delete_udhar_atomic',
          targetId: 'u-off',
          clientMutationId: 'udel-u-off',
          payload: { p_udhar_id: 'u-off' },
          createdAt: '2026-12-12T10:00:00Z',
          attempts: 0,
        },
      ],
    });
    expect(afterDel.udharEntries).toHaveLength(0);
    expect(afterDel.expenses).toHaveLength(0);
  });

  it('performs targeted non-stale rollbacks without erasing unrelated concurrent mutations', () => {
    const baseUdhar: UdharEntry = {
      id: 'u-rb',
      personName: 'Ramesh',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 0,
      entryDate: '2026-12-01',
      status: 'open',
      repayments: [],
    };
    const rA = applyUdharRepaymentAtomicLocal({
      udharEntries: [baseUdhar],
      expenses: [],
      udharId: 'u-rb',
      amount: 500,
      date: '2026-12-05',
      repaymentId: 'rep-a',
      repaymentMutationId: 'mut-a',
      expenseId: 'exp-a',
      memberLabel: 'Me',
      syncStatus: 'pending',
    });
    expect(rA.ok).toBe(true);
    if (!rA.ok) return;

    // Concurrent repayment B + unrelated Expense X arrive while A is in flight
    const rB = applyUdharRepaymentAtomicLocal({
      udharEntries: rA.nextUdharEntries,
      expenses: rA.nextExpenses,
      udharId: 'u-rb',
      amount: 200,
      date: '2026-12-05',
      repaymentId: 'rep-b',
      repaymentMutationId: 'mut-b',
      expenseId: 'exp-b',
      memberLabel: 'Me',
      syncStatus: 'synced',
    });
    expect(rB.ok).toBe(true);
    if (!rB.ok) return;

    const unrelatedExp: ExpenseEntry = {
      id: 'exp-x',
      description: 'Groceries',
      amount: 120,
      category: 'Grocery',
      memberLabel: 'Me',
      date: '2026-12-05',
      visibility: 'private',
      isRecurring: false,
      syncStatus: 'synced',
    };

    // Roll back ONLY failed repayment A; repayment B and unrelated Expense X must survive!
    const rolledRep = rollbackUdharRepaymentLocal({
      udharEntries: rB.nextUdharEntries,
      expenses: [unrelatedExp, ...rB.nextExpenses],
      udharId: 'u-rb',
      repaymentMutationId: 'mut-a',
      linkedExpenseId: 'exp-a',
    });
    expect(rolledRep.udharEntries[0]?.repaidAmount).toBe(200);
    expect(rolledRep.udharEntries[0]?.status).toBe('partial');
    expect(rolledRep.udharEntries[0]?.repayments.map((r) => r.clientMutationId)).toEqual(['mut-b']);
    expect(rolledRep.expenses.map((e) => e.id).sort()).toEqual(['exp-b', 'exp-x']);

    // Create rollback removes only failed create
    const otherUdhar: UdharEntry = { ...baseUdhar, id: 'u-other' };
    const rolledCreate = rollbackCreatedUdharLocal({
      udharEntries: [baseUdhar, otherUdhar],
      expenses: [unrelatedExp, { ...unrelatedExp, id: 'exp-init' }],
      udharId: 'u-rb',
      linkedExpenseId: 'exp-init',
    });
    expect(rolledCreate.udharEntries.map((u) => u.id)).toEqual(['u-other']);
    expect(rolledCreate.expenses.map((e) => e.id)).toEqual(['exp-x']);

    // Delete rollback restores deleted pair without removing concurrent additions
    const rolledDel = rollbackDeletedUdharLocal({
      udharEntries: [otherUdhar],
      expenses: [unrelatedExp],
      deletedUdhar: baseUdhar,
      deletedExpenses: [{ ...unrelatedExp, id: 'exp-init', udharEntryId: 'u-rb' }],
    });
    expect(rolledDel.udharEntries.map((u) => u.id).sort()).toEqual(['u-other', 'u-rb']);
    expect(rolledDel.expenses.map((e) => e.id).sort()).toEqual(['exp-init', 'exp-x']);
  });

  it('preserves is_historical during cloud backup restore and falls back cleanly on pre-0012 schemas', async () => {
    const incoming = createDefaultAppState();
    incoming.udharEntries = [
      {
        id: '11111111-1111-4111-8111-111111111199',
        personName: 'OldLoan',
        direction: 'given',
        principalAmount: 5000,
        repaidAmount: 0,
        entryDate: '2025-01-10',
        status: 'open',
        isHistorical: true,
        repayments: [],
        clientMutationId: 'hist-mut-1',
      },
    ];

    // 1. Modern 0012+ schema persists is_historical: true
    const storedModern = new Map<string, Array<Record<string, unknown>>>();
    const resModern = await executeCloudMergeRestore({
      userId: 'user-1',
      incoming,
      isOnline: true,
      adapter: {
        selectRows: async (table) => ({ data: storedModern.get(table) ?? [], error: null }),
        insertRow: async (table, payload) => {
          const rows = storedModern.get(table) ?? [];
          rows.push(payload);
          storedModern.set(table, rows);
          return { data: payload, error: null };
        },
      },
    });
    expect(resModern.status).toBe('verified');
    expect(storedModern.get('udhar_entries')?.[0]?.is_historical).toBe(true);
    expect(storedModern.get('udhar_entries')?.[0]?.client_mutation_id).toBe('hist-mut-1');

    // 2. Pre-0012 schema (missing is_historical column) strips only is_historical and retains client_mutation_id
    const storedLegacy = new Map<string, Array<Record<string, unknown>>>();
    const resLegacy = await executeCloudMergeRestore({
      userId: 'user-1',
      incoming,
      isOnline: true,
      adapter: {
        selectRows: async (table) => ({ data: storedLegacy.get(table) ?? [], error: null }),
        insertRow: async (table, payload) => {
          if (table === 'udhar_entries' && 'is_historical' in payload) {
            return {
              data: null,
              error: {
                code: 'PGRST204',
                message: "Could not find the 'is_historical' column of 'udhar_entries' in the schema cache",
              },
            };
          }
          const rows = storedLegacy.get(table) ?? [];
          rows.push(payload);
          storedLegacy.set(table, rows);
          return { data: payload, error: null };
        },
      },
    });
    expect(resLegacy.status).toBe('verified');
    expect(storedLegacy.get('udhar_entries')?.[0]).not.toHaveProperty('is_historical');
    expect(storedLegacy.get('udhar_entries')?.[0]?.client_mutation_id).toBe('hist-mut-1');
  });
});
