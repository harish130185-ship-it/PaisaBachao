import { describe, expect, it } from 'vitest';
import {
  computeAccountBalances,
  computeDateRangeSummary,
  computeMonthlyFinancialSummary,
  computeNetWorth,
  computeNoSpendDays,
  computeUdharSummary,
} from '@/lib/finance';
import { parsePaymentNotificationAlert } from '@/lib/paymentNotificationParser';
import { createDefaultAppState } from '@/lib/migrationV1';

describe('V4 accounting accuracy: CC double-count, loans, transfers & net worth', () => {
  it('excludes internal transfers, loans, repayments & cc_payment from expenses and prevents CC double-counting', () => {
    const state = createDefaultAppState();
    state.accounts = [
      { id: 'bank', name: 'SBI Savings', kind: 'savings', openingBalance: 50000, upiEnabled: true, isDefault: true },
      { id: 'cash', name: 'Cash', kind: 'cash', openingBalance: 2000, upiEnabled: false },
      { id: 'cc', name: 'HDFC Card', kind: 'credit_card', openingBalance: 0, creditLimit: 100000, upiEnabled: false },
    ];
    state.incomes = [
      { id: 'i1', source: 'Salary', amount: 30000, frequency: 'monthly', receivedDate: '2026-12-01' },
    ];
    state.expenses = [
      // Credit card purchase: IS an expense (₹4,000)
      {
        id: 'e-cc-buy',
        description: 'Laptop Bag',
        amount: 4000,
        category: 'Shopping',
        memberLabel: 'Self',
        date: '2026-12-05',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'card',
        transactionType: 'expense',
        accountId: 'cc',
      },
      // Credit card bill payment: NOT a second expense! Moves Bank -> Card
      {
        id: 'e-cc-pay',
        description: 'HDFC CC Bill Payment',
        amount: 4000,
        category: 'Credit Card Bill',
        memberLabel: 'Self',
        date: '2026-12-15',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'netbanking',
        transactionType: 'cc_payment',
        accountId: 'bank',
        toAccountId: 'cc',
      },
      // ATM withdrawal: internal transfer Bank -> Cash (NOT expense!)
      {
        id: 'e-atm',
        description: 'ATM Withdrawal',
        amount: 3000,
        category: 'Transfer',
        memberLabel: 'Self',
        date: '2026-12-06',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'cash',
        transactionType: 'transfer',
        accountId: 'bank',
        toAccountId: 'cash',
      },
      // Loan given (NOT expense!)
      {
        id: 'e-loan',
        description: 'Loan to Ramesh',
        amount: 2000,
        category: 'Udhar',
        memberLabel: 'Self',
        date: '2026-12-07',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'cash',
        transactionType: 'loan_given',
        accountId: 'cash',
      },
      // Partial repayment received
      {
        id: 'e-repay',
        description: 'Ramesh repaid',
        amount: 500,
        category: 'Udhar',
        memberLabel: 'Self',
        date: '2026-12-10',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'cash',
        transactionType: 'loan_repayment',
        accountId: 'cash',
      },
    ];
    state.udharEntries = [
      {
        id: 'u1',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 2000,
        repaidAmount: 500,
        entryDate: '2026-12-07',
        status: 'partial',
        repayments: [{ id: 'r1', amount: 500, date: '2026-12-10' }],
      },
    ];

    const monthly = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses: state.expenses,
      incomes: state.incomes,
      goals: [],
      profile: state.profile,
      today: '2026-12-17',
    });
    expect(monthly.netExpenses).toBe(4000);
    expect(monthly.ccPaymentsTotal).toBe(4000);
    expect(monthly.transfersTotal).toBe(3000);
    expect(monthly.loansGivenTotal).toBe(2000);
    expect(monthly.loanRepaymentsTotal).toBe(500);

    const range = computeDateRangeSummary({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      expenses: state.expenses,
      incomes: state.incomes,
      goals: [],
    });
    expect(range.netExpenses).toBe(4000);

    const balances = computeAccountBalances(state.accounts, state.expenses, state.incomes);
    const bankBal = balances.find((b) => b.account.id === 'bank')?.balance;
    const cashBal = balances.find((b) => b.account.id === 'cash')?.balance;
    const ccOwed = balances.find((b) => b.account.id === 'cc')?.balance;
    // Bank: 50000 + 30000 - 4000 (cc pay) - 3000 (atm) = 73000
    expect(bankBal).toBe(73000);
    // Cash: 2000 + 3000 (atm) - 2000 (loan) + 500 (repay) = 3500
    expect(cashBal).toBe(3500);
    // CC owed: 0 + 4000 - 4000 = 0
    expect(ccOwed).toBe(0);

    const udhar = computeUdharSummary(state.udharEntries);
    expect(udhar.totalReceivable).toBe(1500);

    const nw = computeNetWorth({
      accounts: state.accounts,
      expenses: state.expenses,
      incomes: state.incomes,
      udharEntries: state.udharEntries,
    });
    // Assets (73000 + 3500) + Udhar receivable (1500) = 78000 (initial 52000 + 30000 salary - 4000 expense!)
    expect(nw.netWorth).toBe(78000);

    const noSpend = computeNoSpendDays('2026-12', state.expenses, '2026-12-17');
    expect(noSpend.spendingDays).toBe(1);
    expect(noSpend.noSpendDays).toBe(16);
  });

  it('detects Bank of Baroda outgoing debit alerts', () => {
    const draft = parsePaymentNotificationAlert({
      packageName: 'com.bob.bobworld',
      title: 'BoB Debit Alert',
      text: 'Rs. 1,250.00 debited from A/c XX4321 at Rel Fresh on 12-12-2026. Ref 634712345678.',
      timestampMs: Date.parse('2026-12-12T10:00:00.000Z'),
      enabledSourceIds: ['bob'],
    });
    expect(draft).not.toBeNull();
    expect(draft?.sourceAppId).toBe('bob');
    expect(draft?.sourceLabel).toBe('Bank of Baroda');
    expect(draft?.amount).toBe(1250);
  });
});
