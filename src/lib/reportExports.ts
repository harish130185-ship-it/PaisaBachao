import type { ExpenseEntry, IncomeEntry, SavingsGoal } from '@/types/domain';
import { computeDateRangeSummary, fromPaise, getDaysInMonth, toPaise } from './finance';
import { csvEscape } from './format';
import type { XlsxCell } from './xlsxExport';

export function getMonthDateRange(monthPrefix: string): { startDate: string; endDate: string } {
  const days = getDaysInMonth(monthPrefix);
  return {
    startDate: `${monthPrefix}-01`,
    endDate: `${monthPrefix}-${String(days).padStart(2, '0')}`,
  };
}

export interface ReconciledExportRow {
  date: string;
  description: string;
  category: string;
  type: string;
  originalAmount: number;
  method: string;
  member: string;
  inflow: number;
  outflow: number;
  signedAmount: number;
  countsAsSpending: 'Yes' | 'Reduces spending' | 'No (income)' | 'Excluded';
  dealSaved: number;
  notes: string;
}

export interface ReconciledReportExport {
  headers: string[];
  rows: ReconciledExportRow[];
  filteredMode: boolean;
  filterLabel: string | null;
  summary: {
    totalIncome: number;
    grossExpenses: number;
    refundsTotal: number;
    netExpenses: number;
    netSavings: number;
    transfersTotal: number;
    ccPaymentsTotal: number;
    loansGivenTotal: number;
    loansReceivedTotal: number;
    loanRepaymentsTotal: number;
    goalContributionsTotal: number;
    budgetAmount: number | null;
    budgetVariance: number | null;
    recordCount: number;
  };
  csvText: string;
  xlsxRows: XlsxCell[][];
}

export const EXPORT_HEADERS = [
  'Date',
  'Description',
  'Category',
  'Type',
  'OriginalAmount',
  'Method',
  'Member',
  'Inflow',
  'Outflow',
  'SignedAmount',
  'CountsAsSpending',
  'DealSaved',
  'Notes',
];

function csvNumberCell(val: number): string {
  if (!Number.isFinite(val)) return '0.00';
  return val.toFixed(2);
}

/**
 * Builds reconciled CSV + XLSX report exports that:
 * - Include both income and expense/refund/transfer/Udhar/CC-payment rows
 * - Preserve transaction type
 * - Provide both explicit Inflow/Outflow columns AND SignedAmount so refunds
 *   and income reconcile exactly to on-screen totals
 * - Never count Udhar or internal transfers as spending
 */
export function buildReconciledReportExport(params: {
  startDate: string;
  endDate: string;
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  goals?: SavingsGoal[];
  budgetAmount?: number | null;
  timeZone?: string;
  categoryFilter?: string | null;
  filteredMode?: boolean;
  filterLabel?: string | null;
}): ReconciledReportExport {
  const {
    startDate,
    endDate,
    expenses,
    incomes,
    goals = [],
    budgetAmount = null,
    timeZone,
    categoryFilter = null,
    filterLabel = null,
  } = params;
  const activeCategoryFilter =
    categoryFilter && categoryFilter !== 'ALL' ? categoryFilter.trim() : null;
  const filteredMode = Boolean(params.filteredMode || activeCategoryFilter);
  const resolvedFilterLabel =
    filterLabel?.trim() || (activeCategoryFilter ? `Category: ${activeCategoryFilter}` : null);

  const scopedExpenses = activeCategoryFilter
    ? expenses.filter(
        (e) => e.category.trim().toLowerCase() === activeCategoryFilter.toLowerCase(),
      )
    : expenses;
  const scopedIncomes = filteredMode ? [] : incomes;
  const scopedGoals = filteredMode ? [] : goals;
  const scopedBudget = filteredMode ? null : budgetAmount;

  const calc = computeDateRangeSummary({
    startDate,
    endDate,
    expenses: scopedExpenses,
    incomes: scopedIncomes,
    goals: scopedGoals,
    timeZone,
  });

  const matchingIncomes = scopedIncomes
    .filter((i) => i.receivedDate >= startDate && i.receivedDate <= endDate)
    .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));

  const rows: ReconciledExportRow[] = [];

  for (const inc of matchingIncomes) {
    const amt = fromPaise(Math.max(0, toPaise(inc.amount)));
    rows.push({
      date: inc.receivedDate,
      description: inc.source,
      category: 'Income',
      type: 'income',
      originalAmount: amt,
      method: inc.paymentMethod || 'other',
      member: 'Self',
      inflow: amt,
      outflow: 0,
      signedAmount: amt,
      countsAsSpending: 'No (income)',
      dealSaved: 0,
      notes: inc.notes ?? `${inc.frequency} income`,
    });
  }

  for (const e of calc.filteredExpenses) {
    const tx = e.transactionType || 'expense';
    const amt = fromPaise(Math.max(0, toPaise(e.amount)));
    let inflow = 0;
    let outflow = 0;
    let signedAmount = 0;
    let countsAsSpending: ReconciledExportRow['countsAsSpending'] = 'Excluded';

    if (tx === 'refund') {
      inflow = amt;
      signedAmount = amt;
      countsAsSpending = 'Reduces spending';
    } else if (tx === 'expense' || tx === 'interest') {
      outflow = amt;
      signedAmount = -amt;
      countsAsSpending = 'Yes';
    } else {
      // transfer, goal_contribution, loan_given, loan_received, loan_repayment, cc_payment
      inflow = 0;
      outflow = 0;
      signedAmount = 0;
      countsAsSpending = 'Excluded';
    }

    rows.push({
      date: e.date,
      description: e.description,
      category: e.category,
      type: tx,
      originalAmount: amt,
      method: e.paymentMethod || 'other',
      member: e.memberLabel || 'Self',
      inflow,
      outflow,
      signedAmount,
      countsAsSpending,
      dealSaved: fromPaise(Math.max(0, toPaise(e.dealSavedAmount ?? 0))),
      notes: e.notes ?? '',
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));

  const budgetVariance =
    scopedBudget !== null ? fromPaise(toPaise(scopedBudget) - toPaise(calc.netExpenses)) : null;

  const summary = {
    totalIncome: calc.totalIncome,
    grossExpenses: calc.grossExpenses,
    refundsTotal: calc.refundsTotal,
    netExpenses: calc.netExpenses,
    netSavings: filteredMode ? 0 : calc.netBalance,
    transfersTotal: calc.transfersTotal,
    ccPaymentsTotal: calc.ccPaymentsTotal,
    loansGivenTotal: calc.loansGivenTotal,
    loansReceivedTotal: calc.loansReceivedTotal,
    loanRepaymentsTotal: calc.loanRepaymentsTotal,
    goalContributionsTotal: calc.goalContributionsTotal,
    budgetAmount: scopedBudget,
    budgetVariance,
    recordCount: rows.length,
  };

  const summaryPairs: Array<[string, number, string]> = filteredMode
    ? [
        [
          'Summary: Filtered Records',
          summary.recordCount,
          `${resolvedFilterLabel || 'Filtered export'} — income and unrelated categories excluded`,
        ],
        ['Summary: Filtered Gross Expenses', summary.grossExpenses, 'Outflow before refunds'],
        ['Summary: Filtered Refunds', summary.refundsTotal, 'Reduces spending'],
        ['Summary: Filtered Net Spending', summary.netExpenses, 'Gross Expenses minus Refunds'],
      ]
    : [
        ['Summary: Total Income', summary.totalIncome, 'Inflow from income rows'],
        ['Summary: Gross Expenses', summary.grossExpenses, 'Outflow before refunds'],
        ['Summary: Refunds', summary.refundsTotal, 'Reduces spending'],
        ['Summary: Net Spending', summary.netExpenses, 'Gross Expenses minus Refunds'],
        ['Summary: Net Savings', summary.netSavings, 'Total Income minus Net Spending'],
        ['Summary: Transfers Excluded', summary.transfersTotal, 'Not counted as spending'],
        ['Summary: CC Bill Payments Excluded', summary.ccPaymentsTotal, 'Not counted as spending'],
        ['Summary: Udhar Given Excluded', summary.loansGivenTotal, 'Not counted as spending'],
        ['Summary: Udhar Received Excluded', summary.loansReceivedTotal, 'Not counted as income/spending'],
        ['Summary: Udhar Repayments Excluded', summary.loanRepaymentsTotal, 'Not counted as spending'],
      ];
  if (!filteredMode && scopedBudget !== null && budgetVariance !== null) {
    summaryPairs.push([
      'Summary: Budget',
      scopedBudget,
      budgetVariance < 0 ? `Over budget by ${Math.abs(budgetVariance).toFixed(2)}` : `Remaining ${budgetVariance.toFixed(2)}`,
    ]);
  }

  const csvLines = [
    EXPORT_HEADERS.join(','),
    ...rows.map((r) =>
      [
        csvEscape(r.date),
        csvEscape(r.description),
        csvEscape(r.category),
        csvEscape(r.type),
        csvNumberCell(r.originalAmount),
        csvEscape(r.method),
        csvEscape(r.member),
        csvNumberCell(r.inflow),
        csvNumberCell(r.outflow),
        csvNumberCell(r.signedAmount),
        csvEscape(r.countsAsSpending),
        csvNumberCell(r.dealSaved),
        csvEscape(r.notes),
      ].join(','),
    ),
    '',
    ...summaryPairs.map(([label, val, note]) =>
      [csvEscape(label), '', '', 'summary', csvNumberCell(val), '', '', '', '', '', '', '', csvEscape(note)].join(','),
    ),
  ];

  const xlsxRows: XlsxCell[][] = [
    EXPORT_HEADERS,
    ...rows.map((r) => [
      r.date,
      r.description,
      r.category,
      r.type,
      r.originalAmount,
      r.method,
      r.member,
      r.inflow,
      r.outflow,
      r.signedAmount,
      r.countsAsSpending,
      r.dealSaved,
      r.notes,
    ]),
    [],
    ...summaryPairs.map(([label, val, note]) => [label, '', '', 'summary', val, '', '', '', '', '', '', '', note]),
  ];

  return {
    headers: EXPORT_HEADERS,
    rows,
    filteredMode,
    filterLabel: resolvedFilterLabel,
    summary,
    csvText: csvLines.join('\n'),
    xlsxRows,
  };
}
