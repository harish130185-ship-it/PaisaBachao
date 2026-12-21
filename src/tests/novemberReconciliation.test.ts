import { describe, expect, it } from 'vitest';
import { computeDateRangeSummary, computeUdharSummary } from '@/lib/finance';
import { buildReconciledReportExport, getMonthDateRange } from '@/lib/reportExports';
import { buildXlsxBytes } from '@/lib/xlsxExport';
import type { ExpenseEntry, IncomeEntry, UdharEntry } from '@/types/domain';

describe('November monthly reconciliation & exports', () => {
  it('computes real calendar month ends including November (30) and leap February (29)', () => {
    expect(getMonthDateRange('2026-11')).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(getMonthDateRange('2024-02')).toEqual({
      startDate: '2024-02-01',
      endDate: '2024-02-29',
    });
    expect(getMonthDateRange('2026-02')).toEqual({
      startDate: '2026-02-01',
      endDate: '2026-02-28',
    });
    expect(getMonthDateRange('2026-12')).toEqual({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
  });

  it('reconciles ₹39,000 income, ₹28,633.50 net spending after refund, ₹10,366.50 savings, and ₹633.50 over ₹28,000 budget across screen, CSV, and XLSX', () => {
    const incomes: IncomeEntry[] = [
      {
        id: 'inc-sal',
        source: 'Salary',
        amount: 37724.5,
        frequency: 'monthly',
        receivedDate: '2026-11-01',
        paymentMethod: 'netbanking',
      },
      {
        id: 'inc-extra',
        source: 'Freelance Refundable Deposit',
        amount: 1275.5,
        frequency: 'one-time',
        receivedDate: '2026-11-15',
        paymentMethod: 'upi',
      },
    ];

    const expenses: ExpenseEntry[] = [
      {
        id: 'exp-rent',
        description: 'House Rent',
        amount: 14000,
        category: 'Rent',
        memberLabel: 'Me',
        date: '2026-11-02',
        visibility: 'private',
        isRecurring: true,
        paymentMethod: 'netbanking',
        transactionType: 'expense',
      },
      {
        id: 'exp-groc',
        description: 'Monthly Grocery & Sabzi',
        amount: 15133.5,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-11-10',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
      },
      {
        id: 'exp-refund',
        description: 'Damaged Rice Refund',
        amount: 500,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-11-12',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'refund',
      },
      {
        id: 'exp-transfer',
        description: 'Bank to Cash ATM',
        amount: 5000,
        category: 'Transfer',
        memberLabel: 'Me',
        date: '2026-11-14',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'netbanking',
        transactionType: 'transfer',
      },
      {
        id: 'exp-udhar',
        description: 'Udhar given to Ramesh',
        amount: 1250,
        category: 'Udhar',
        memberLabel: 'Me',
        date: '2026-11-16',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'loan_given',
      },
      {
        id: 'exp-repay',
        description: 'Udhar repaid by Ramesh',
        amount: 500,
        category: 'Udhar',
        memberLabel: 'Me',
        date: '2026-11-20',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'loan_repayment',
      },
      {
        id: 'exp-cc',
        description: 'HDFC Card Bill Payment',
        amount: 4000,
        category: 'Bills',
        memberLabel: 'Me',
        date: '2026-11-25',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'netbanking',
        transactionType: 'cc_payment',
      },
    ];

    const range = getMonthDateRange('2026-11');
    const screenSummary = computeDateRangeSummary({
      startDate: range.startDate,
      endDate: range.endDate,
      expenses,
      incomes,
      goals: [],
    });

    expect(screenSummary.totalIncome).toBe(39000);
    expect(screenSummary.grossExpenses).toBe(29133.5);
    expect(screenSummary.refundsTotal).toBe(500);
    expect(screenSummary.netExpenses).toBe(28633.5);
    expect(screenSummary.netBalance).toBe(10366.5);
    expect(screenSummary.transfersTotal).toBe(5000);
    expect(screenSummary.loansGivenTotal).toBe(1250);
    expect(screenSummary.loanRepaymentsTotal).toBe(500);
    expect(screenSummary.ccPaymentsTotal).toBe(4000);

    const exported = buildReconciledReportExport({
      startDate: range.startDate,
      endDate: range.endDate,
      expenses,
      incomes,
      budgetAmount: 28000,
    });

    // Export summary matches on-screen totals to exact paise
    expect(exported.summary.totalIncome).toBe(39000);
    expect(exported.summary.netExpenses).toBe(28633.5);
    expect(exported.summary.netSavings).toBe(10366.5);
    expect(exported.summary.budgetVariance).toBe(-633.5);

    // Every exported row sums cleanly via Inflow/Outflow/SignedAmount
    const sumSignedPaise = exported.rows.reduce((s, r) => s + Math.round(r.signedAmount * 100), 0);
    expect(sumSignedPaise).toBe(1036650);

    const sumInflowPaise = exported.rows.reduce((s, r) => s + Math.round(r.inflow * 100), 0);
    const sumOutflowPaise = exported.rows.reduce((s, r) => s + Math.round(r.outflow * 100), 0);
    expect((sumInflowPaise - sumOutflowPaise) / 100).toBe(10366.5);

    // Income, refund, transfer, Udhar rows all present with proper classification
    expect(exported.rows.filter((r) => r.type === 'income')).toHaveLength(2);
    expect(exported.rows.find((r) => r.type === 'income' && r.originalAmount === 1275.5)).toBeTruthy();

    const refundRow = exported.rows.find((r) => r.type === 'refund');
    expect(refundRow?.inflow).toBe(500);
    expect(refundRow?.outflow).toBe(0);
    expect(refundRow?.signedAmount).toBe(500);
    expect(refundRow?.countsAsSpending).toBe('Reduces spending');

    for (const excludedType of ['transfer', 'loan_given', 'loan_repayment', 'cc_payment']) {
      const row = exported.rows.find((r) => r.type === excludedType);
      expect(row?.countsAsSpending).toBe('Excluded');
      expect(row?.inflow).toBe(0);
      expect(row?.outflow).toBe(0);
      expect(row?.signedAmount).toBe(0);
    }

    // CSV contains income, refund, summary reconciliation rows, and over-budget note
    expect(exported.csvText).toContain('Freelance Refundable Deposit');
    expect(exported.csvText).toContain('1275.50');
    expect(exported.csvText).toContain('Summary: Net Spending');
    expect(exported.csvText).toContain('28633.50');
    expect(exported.csvText).toContain('Summary: Net Savings');
    expect(exported.csvText).toContain('10366.50');
    expect(exported.csvText).toContain('Over budget by 633.50');

    // XLSX binary generation works cleanly with reconciled rows
    const xlsxBytes = buildXlsxBytes('Nov 2026 Report', exported.xlsxRows);
    expect(xlsxBytes.byteLength).toBeGreaterThan(200);
  });

  it('tracks Udhar ₹1,250 with ₹500 repaid as ₹750 outstanding (partial)', () => {
    const entries: UdharEntry[] = [
      {
        id: 'udhar-1',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-11-16',
        status: 'partial',
        repayments: [{ id: 'rep-1', amount: 500, date: '2026-11-20', note: 'UPI partial' }],
      },
    ];
    const summary = computeUdharSummary(entries);
    expect(summary.totalReceivable).toBe(750);
    expect(summary.totalPayable).toBe(0);
    expect(summary.netPosition).toBe(750);
  });
});
