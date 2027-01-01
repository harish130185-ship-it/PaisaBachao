import { describe, expect, it } from 'vitest';
import {
  allocateRoundedPercentages,
  computeDateRangeSummary,
  computeMonthlyFinancialSummary,
} from '@/lib/finance';
import { buildReconciledReportExport } from '@/lib/reportExports';
import { buildXlsxBytes } from '@/lib/xlsxExport';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { ExpenseEntry, IncomeEntry } from '@/types/domain';

describe('Report refund reconciliation, percentages & filtered exports', () => {
  it('reconciles Income Rs. 26,275.50, Gross Rs. 11,002, Refund Rs. 300, Net Rs. 10,702, Savings Rs. 15,573.50 with 100% category share', () => {
    const profile = createDefaultAppState().profile;
    const incomes: IncomeEntry[] = [
      {
        id: 'inc-1',
        source: 'Monthly Salary',
        amount: 26275.5,
        frequency: 'monthly',
        receivedDate: '2026-12-01',
        paymentMethod: 'netbanking',
      },
    ];
    const expenses: ExpenseEntry[] = [
      {
        id: 'exp-groc',
        description: 'Grocery',
        amount: 5000,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-03',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
      },
      {
        id: 'exp-bills',
        description: 'Electricity & Wifi',
        amount: 6002,
        category: 'Bills',
        memberLabel: 'Me',
        date: '2026-12-05',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'netbanking',
        transactionType: 'expense',
      },
      // Refund-only category AND refund-only date!
      {
        id: 'exp-refund-only',
        description: 'Shopping Return',
        amount: 300,
        category: 'Shopping',
        memberLabel: 'Me',
        date: '2026-12-09',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'card',
        transactionType: 'refund',
      },
    ];

    const monthly = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses,
      incomes,
      goals: [],
      profile,
      today: '2026-12-15',
    });

    expect(monthly.totalIncome).toBe(26275.5);
    expect(monthly.grossExpenses).toBe(11002);
    expect(monthly.refundsTotal).toBe(300);
    expect(monthly.netExpenses).toBe(10702);
    expect(monthly.netCashBalance).toBe(15573.5);

    // Refund-only category MUST be preserved with negative netAmount and 0% share
    const shoppingRow = monthly.categoryTotals.find((c) => c.category === 'Shopping');
    expect(shoppingRow).toBeDefined();
    expect(shoppingRow?.grossAmount).toBe(0);
    expect(shoppingRow?.refundAmount).toBe(300);
    expect(shoppingRow?.netAmount).toBe(-300);
    expect(shoppingRow?.pct).toBe(0);

    // Category % totals MUST sum to EXACTLY 100% (never 103%!)
    const pctSum = monthly.categoryTotals.reduce((s, c) => s + c.pct, 0);
    expect(pctSum).toBe(100);
    expect(monthly.positiveCategoryNetTotal).toBe(11002);
    expect(monthly.refundOnlyCategoryCreditsTotal).toBe(300);

    // Payment method breakup includes refund-only card credit
    const cardMethod = monthly.paymentMethodTotals.find((m) => m.method === 'card');
    expect(cardMethod).toBeDefined();
    expect(cardMethod?.netAmount).toBe(-300);
    expect(cardMethod?.refundAmount).toBe(300);

    // Date range summary matches identically
    const range = computeDateRangeSummary({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      expenses,
      incomes,
      goals: [],
    });
    expect(range.netExpenses).toBe(10702);
    expect(range.netBalance).toBe(15573.5);
    expect(range.categoryTotals.reduce((s, c) => s + c.pct, 0)).toBe(100);

    // Full CSV & XLSX exports reconcile to exact paise
    const fullExport = buildReconciledReportExport({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      expenses,
      incomes,
    });
    expect(fullExport.summary.totalIncome).toBe(26275.5);
    expect(fullExport.summary.grossExpenses).toBe(11002);
    expect(fullExport.summary.refundsTotal).toBe(300);
    expect(fullExport.summary.netExpenses).toBe(10702);
    expect(fullExport.summary.netSavings).toBe(15573.5);
  });

  it('allocates rounded percentages summing to exactly 100', () => {
    expect(allocateRoundedPercentages([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(allocateRoundedPercentages([333, 333, 334]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(allocateRoundedPercentages([0, 0])).toEqual([0, 0]);
  });

  it('excludes unrelated personal expenses and all income from category-filtered CSV/XLSX exports', () => {
    const incomes: IncomeEntry[] = [
      { id: 'inc-p', source: 'Personal Salary', amount: 50000, frequency: 'monthly', receivedDate: '2026-12-01' },
    ];
    const expenses: ExpenseEntry[] = [
      {
        id: 'e-office',
        description: 'Client Cab',
        amount: 450,
        category: 'Office',
        memberLabel: 'Me',
        date: '2026-12-04',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
      },
      {
        id: 'e-personal',
        description: 'Personal Dinner',
        amount: 1200,
        category: 'Food',
        memberLabel: 'Me',
        date: '2026-12-05',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'card',
        transactionType: 'expense',
      },
    ];

    const filtered = buildReconciledReportExport({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      expenses,
      incomes,
      categoryFilter: 'Office',
      filteredMode: true,
    });

    expect(filtered.filteredMode).toBe(true);
    expect(filtered.rows).toHaveLength(1);
    expect(filtered.rows[0]?.description).toBe('Client Cab');
    expect(filtered.summary.totalIncome).toBe(0);
    expect(filtered.summary.netExpenses).toBe(450);
    expect(filtered.csvText).not.toContain('Personal Salary');
    expect(filtered.csvText).not.toContain('Personal Dinner');
    expect(filtered.csvText).toContain('income and unrelated categories excluded');

    const xlsx = buildXlsxBytes('Office', filtered.xlsxRows);
    expect(xlsx.byteLength).toBeGreaterThan(100);
  });
});
