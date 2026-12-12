import { describe, expect, it } from 'vitest';
import {
  addMoney,
  computeDateRangeSummary,
  computeMonthlyFinancialSummary,
  getIndianFinancialYearRange,
  resolveMonthlyBudget,
  subtractMoney,
} from '@/lib/finance';
import { csvEscape, formatIndianDate, formatMoneyClean } from '@/lib/format';
import type { ExpenseEntry, IncomeEntry, SavingsGoal, UserProfile } from '@/types/domain';

const baseProfile: Pick<UserProfile, 'monthlyBudget' | 'monthlyIncome' | 'monthlyBudgets' | 'timezone'> = {
  monthlyBudget: 25000,
  monthlyIncome: null,
  monthlyBudgets: { '2026-12': 25000, '2026-11': 22000 },
  timezone: 'Asia/Kolkata',
};

describe('financial calculation accuracy', () => {
  it('avoids floating-point rounding drift using integer paise arithmetic', () => {
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(addMoney(19.99, 0.01, 10.0)).toBe(30);
    expect(subtractMoney(1000.1, 0.05)).toBe(1000.05);
  });

  it('maintains strict separation between income, expenses, refunds, transfers, goal contributions, and deal savings', () => {
    const incomes: IncomeEntry[] = [
      { id: 'i1', source: 'Salary', amount: 35000, frequency: 'monthly', receivedDate: '2026-12-01' },
    ];
    const expenses: ExpenseEntry[] = [
      {
        id: 'e1',
        description: 'Grocery',
        amount: 2000,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-05',
        visibility: 'private',
        isRecurring: false,
        transactionType: 'expense',
        paymentMethod: 'upi',
        dealSavedAmount: 150,
      },
      {
        id: 'e2',
        description: 'Shirt Refund',
        amount: 500,
        category: 'Shopping',
        memberLabel: 'Me',
        date: '2026-12-06',
        visibility: 'private',
        isRecurring: false,
        transactionType: 'refund',
      },
      {
        id: 'e3',
        description: 'Self Account Transfer',
        amount: 5000,
        category: 'Other',
        memberLabel: 'Me',
        date: '2026-12-07',
        visibility: 'private',
        isRecurring: false,
        transactionType: 'transfer',
      },
      {
        id: 'e4',
        description: 'Emergency Fund Deposit',
        amount: 3000,
        category: 'Other',
        memberLabel: 'Me',
        date: '2026-12-08',
        visibility: 'private',
        isRecurring: false,
        transactionType: 'goal_contribution',
      },
    ];
    const goals: SavingsGoal[] = [
      {
        id: 'g1',
        title: 'Mobile',
        targetAmount: 20000,
        savedAmount: 4000,
        status: 'active',
        transactions: [{ id: 't1', type: 'contribution', amount: 1000, date: '2026-12-10' }],
      },
    ];

    const summary = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses,
      incomes,
      goals,
      profile: baseProfile,
      today: '2026-12-12',
    });

    // Net expenses = 2000 - 500 refund = 1500 (transfers & goal contributions excluded!)
    expect(summary.grossExpenses).toBe(2000);
    expect(summary.refundsTotal).toBe(500);
    expect(summary.netExpenses).toBe(1500);
    expect(summary.transfersTotal).toBe(5000);
    expect(summary.goalContributionsTotal).toBe(4000);
    expect(summary.actualDealSavings).toBe(150);
    expect(summary.totalIncome).toBe(35000);
    expect(summary.remainingBudget).toBe(23500);
    expect(summary.netCashBalance).toBe(33500);
    // Dec 12 -> 31 - 12 + 1 = 20 days remaining including today; floor(23500 / 20) = 1175
    expect(summary.daysRemaining).toBe(20);
    expect(summary.suggestedDailyLimit).toBe(1175);
  });

  it('handles zero budget, negative budget (overspending), and past months safely', () => {
    const overspent = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses: [
        {
          id: 'e1',
          description: 'Rent',
          amount: 28000,
          category: 'Rent',
          memberLabel: 'Me',
          date: '2026-12-02',
          visibility: 'private',
          isRecurring: false,
        },
      ],
      incomes: [],
      goals: [],
      profile: baseProfile,
      today: '2026-12-31',
    });

    expect(overspent.remainingBudget).toBe(-3000);
    expect(overspent.daysRemaining).toBe(1);
    expect(overspent.suggestedDailyLimit).toBe(0);

    // Historical month without recorded snapshot returns unavailable instead of applying today's budget
    const missingHist = resolveMonthlyBudget(baseProfile, '2025-06');
    expect(missingHist.source).toBe('unavailable');
    expect(missingHist.amount).toBe(0);

    const recordedHist = resolveMonthlyBudget(baseProfile, '2026-11');
    expect(recordedHist.source).toBe('recorded_month');
    expect(recordedHist.amount).toBe(22000);

    // Zero budget
    const zeroBudget = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses: [],
      incomes: [],
      goals: [],
      profile: { ...baseProfile, monthlyBudget: 0, monthlyBudgets: { '2026-12': 0 } },
      today: '2026-12-12',
    });
    expect(zeroBudget.budgetUsedPct).toBe(0);
    expect(zeroBudget.suggestedDailyLimit).toBeNull();
  });

  it('computes Indian Financial Year, formats INR/dates, and prevents CSV formula injection', () => {
    expect(getIndianFinancialYearRange('2026-12-12')).toEqual({
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      label: 'FY 2026-27',
    });
    expect(getIndianFinancialYearRange('2026-02-10').label).toBe('FY 2025-26');

    expect(formatMoneyClean(100000, 'INR')).toBe('₹1,00,000');
    expect(formatIndianDate('2026-12-12')).toContain('12 Dec 2026');

    expect(csvEscape('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscape('+cmd|calc')).toBe("'+cmd|calc");
    expect(csvEscape('Milk, 2L')).toBe('"Milk, 2L"');

    const range = computeDateRangeSummary({
      startDate: '2026-12-01',
      endDate: '2026-12-12',
      expenses: [
        {
          id: 'e1',
          description: 'Milk',
          amount: 120,
          category: 'Grocery',
          memberLabel: 'Me',
          date: '2026-12-12',
          visibility: 'private',
          isRecurring: false,
          paymentMethod: 'upi',
        },
      ],
      incomes: [],
      goals: [],
    });
    expect(range.netExpenses).toBe(120);
    expect(range.paymentMethodTotals[0]?.method).toBe('upi');
  });
});
