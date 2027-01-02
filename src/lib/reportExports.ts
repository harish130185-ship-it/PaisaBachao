import type {
  ExpenseCategory,
  ExpenseEntry,
  IncomeEntry,
  PaymentMethod,
  SavingsGoal,
} from '@/types/domain';
import {
  computeDateRangeSummary,
  fromPaise,
  getDaysInMonth,
  toPaise,
  type CategoryBreakdownItem,
  type PaymentMethodBreakdownItem,
} from './finance';
import { csvEscape, stripInternalLedgerMarkers } from './format';
import type { XlsxCell } from './xlsxExport';

export function getMonthDateRange(monthPrefix: string): { startDate: string; endDate: string } {
  const days = getDaysInMonth(monthPrefix);
  return {
    startDate: `${monthPrefix}-01`,
    endDate: `${monthPrefix}-${String(days).padStart(2, '0')}`,
  };
}

/**
 * Explicit category filter state — NEVER uses magic text sentinel like "ALL"
 * so a custom category literally named "ALL" can never bypass filtering.
 */
export type ReportCategoryFilterState =
  | { mode: 'all_categories' }
  | { mode: 'specific'; categoryId?: string | null; categoryName: string };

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
  categoryTotals: CategoryBreakdownItem[];
  paymentMethodTotals: PaymentMethodBreakdownItem[];
  incomes: IncomeEntry[];
  filteredExpenses: ExpenseEntry[];
  summary: {
    totalIncome: number;
    grossExpenses: number;
    refundsTotal: number;
    netExpenses: number;
    spendingLimitUsed: number;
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
 * Matches an expense strictly against an explicit category filter state.
 * - When `categoryId` is set on the filter AND the expense carries a `categoryId`,
 *   matches strictly by ID (protecting duplicate category names).
 * - When the category has a duplicate name across `allCategories`, refuses to leak
 *   rows that explicitly carry a different `categoryId`.
 * - Falls back to trimmed case-insensitive name match only for legacy rows lacking `categoryId`.
 */
export function matchesExpenseCategoryFilter(
  expense: Pick<ExpenseEntry, 'category' | 'categoryId'>,
  filter: Extract<ReportCategoryFilterState, { mode: 'specific' }>,
  allCategories?: ExpenseCategory[],
): boolean {
  const filterId = filter.categoryId?.trim() || null;
  const expId = expense.categoryId?.trim() || null;

  if (filterId && expId) {
    return expId === filterId;
  }

  const targetName = filter.categoryName.trim().toLowerCase();
  const expName = expense.category.trim().toLowerCase();
  if (!targetName || expName !== targetName) {
    return false;
  }

  // If filter targets a specific ID and multiple categories share this name,
  // only match legacy rows with NO categoryId when the target is the sole matching row or matches ID.
  if (filterId && allCategories && allCategories.length > 0) {
    const dupCount = allCategories.filter(
      (c) => c.name.trim().toLowerCase() === targetName,
    ).length;
    if (dupCount > 1 && expId !== filterId) {
      return false;
    }
  }
  return true;
}

/**
 * Builds reconciled CSV + XLSX + Print/PDF/JSON report exports that:
 * - Use explicit category filter state / category ID (custom category "ALL" NEVER bypasses filter)
 * - Preserve signed net expense and cash flow for refund-only / refund-heavy periods
 * - Track zero-floored `spendingLimitUsed` separately from actual cash flow
 * - Include both income and expense/refund/transfer/Udhar/CC-payment rows in full exports
 * - Never count Udhar or internal transfers as spending
 */
export function buildReconciledReportExport(params: {
  startDate: string;
  endDate: string;
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  goals?: SavingsGoal[];
  categories?: ExpenseCategory[];
  budgetAmount?: number | null;
  timeZone?: string;
  /** Preferred explicit filter state (never interprets category name "ALL" as wildcard). */
  categoryFilterState?: ReportCategoryFilterState | null;
  /** Legacy literal category filter string — ANY non-empty string filters literally (even "ALL"). */
  categoryFilter?: string | null;
  paymentMethodFilter?: PaymentMethod | null;
  memberFilter?: string | null;
  searchTerm?: string | null;
  filteredMode?: boolean;
  filterLabel?: string | null;
}): ReconciledReportExport {
  const {
    startDate,
    endDate,
    expenses,
    incomes,
    goals = [],
    categories,
    budgetAmount = null,
    timeZone,
    categoryFilterState = null,
    categoryFilter = null,
    paymentMethodFilter = null,
    memberFilter = null,
    searchTerm = null,
    filterLabel = null,
  } = params;

  const resolvedCatFilter: ReportCategoryFilterState =
    categoryFilterState !== null
      ? categoryFilterState
      : typeof categoryFilter === 'string' && categoryFilter.trim().length > 0
        ? { mode: 'specific', categoryName: categoryFilter.trim() }
        : { mode: 'all_categories' };

  const activeCategoryFilter =
    resolvedCatFilter.mode === 'specific' ? resolvedCatFilter : null;
  const activeMethodFilter = paymentMethodFilter ?? null;
  const activeMemberFilter = memberFilter?.trim() ? memberFilter.trim() : null;
  const activeSearch = searchTerm?.trim() ? searchTerm.trim().toLowerCase() : null;

  const filteredMode = Boolean(
    params.filteredMode ||
      activeCategoryFilter ||
      activeMethodFilter ||
      activeMemberFilter ||
      activeSearch,
  );

  const labelParts: string[] = [];
  if (filterLabel?.trim()) {
    labelParts.push(filterLabel.trim());
  } else {
    if (activeCategoryFilter) labelParts.push(`Category: ${activeCategoryFilter.categoryName}`);
    if (activeMethodFilter) labelParts.push(`Payment: ${activeMethodFilter.toUpperCase()}`);
    if (activeMemberFilter) labelParts.push(`Member: ${activeMemberFilter}`);
    if (activeSearch) labelParts.push(`Search: ${searchTerm!.trim()}`);
  }
  const resolvedFilterLabel = labelParts.length > 0 ? labelParts.join(' · ') : null;

  const scopedExpenses = expenses.filter((e) => {
    if (activeCategoryFilter && !matchesExpenseCategoryFilter(e, activeCategoryFilter, categories)) {
      return false;
    }
    if (activeMethodFilter && (e.paymentMethod ?? 'other') !== activeMethodFilter) {
      return false;
    }
    if (activeMemberFilter && (e.memberLabel ?? '').trim().toLowerCase() !== activeMemberFilter.toLowerCase()) {
      return false;
    }
    if (activeSearch) {
      const hay = `${e.description ?? ''} ${e.category ?? ''} ${e.memberLabel ?? ''} ${e.notes ?? ''} ${e.merchant ?? ''}`.toLowerCase();
      if (!hay.includes(activeSearch)) return false;
    }
    return true;
  });

  // Never include unrelated income, goals, or account budget in filtered exports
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
      notes: stripInternalLedgerMarkers(inc.notes) || `${inc.frequency} income`,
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
      notes: stripInternalLedgerMarkers(e.notes),
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));

  // Cap remaining budget at the configured budget when net spending is negative
  // (spendingLimitUsed is zero-floored; signed netExpenses and netSavings stay unchanged).
  const budgetVariance =
    scopedBudget !== null ? fromPaise(toPaise(scopedBudget) - toPaise(calc.spendingLimitUsed)) : null;

  const summary = {
    totalIncome: calc.totalIncome,
    grossExpenses: calc.grossExpenses,
    refundsTotal: calc.refundsTotal,
    netExpenses: calc.netExpenses,
    spendingLimitUsed: calc.spendingLimitUsed,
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
        ['Summary: Filtered Net Spending', summary.netExpenses, 'Gross Expenses minus Refunds (signed)'],
      ]
    : [
        ['Summary: Total Income', summary.totalIncome, 'Actual income received in selected period'],
        ['Summary: Gross Expenses', summary.grossExpenses, 'Outflow before refunds'],
        ['Summary: Refunds', summary.refundsTotal, 'Reduces spending / adds cash surplus'],
        ['Summary: Net Spending', summary.netExpenses, 'Gross Expenses minus Refunds (signed)'],
        ['Summary: Spending Limit Used (Zero Floor)', summary.spendingLimitUsed, 'Non-negative floor for budget limits only'],
        ['Summary: Net Savings', summary.netSavings, 'Actual Income minus signed Net Spending'],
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
      budgetVariance < 0
        ? `Over budget by ${Math.abs(budgetVariance).toFixed(2)}`
        : `Remaining ${budgetVariance.toFixed(2)}`,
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
    categoryTotals: calc.categoryTotals,
    paymentMethodTotals: calc.paymentMethodTotals,
    incomes: matchingIncomes,
    filteredExpenses: calc.filteredExpenses,
    summary,
    csvText: csvLines.join('\n'),
    xlsxRows,
  };
}

const SECRET_JSON_KEY_RE =
  /(password|passwd|secret|token|refresh_?token|access_?token|api_?key|service_?role|authorization|private_?key|passphrase)/i;

export function stripSecretsFromJson<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsFromJson(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_JSON_KEY_RE.test(k)) continue;
      out[k] = stripSecretsFromJson(v);
    }
    return out as T;
  }
  return value;
}

export function buildReportJsonPayload(params: {
  range: { startDate: string; endDate: string; label: string };
  bundle: ReconciledReportExport;
  netWorth?: number | null;
}): Record<string, unknown> {
  const { range, bundle, netWorth = null } = params;
  return stripSecretsFromJson({
    format: 'paisabachao-report-json',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    scope: bundle.filteredMode ? 'filtered_report' : 'period_report',
    filterLabel: bundle.filterLabel,
    range,
    summary: bundle.filteredMode
      ? bundle.summary
      : {
          ...bundle.summary,
          ...(netWorth !== null ? { netWorth } : {}),
        },
    categoryTotals: bundle.categoryTotals,
    paymentMethodTotals: bundle.paymentMethodTotals,
    incomes: bundle.filteredMode
      ? []
      : bundle.incomes.map((inc) => {
          const cleaned = stripInternalLedgerMarkers(inc.notes);
          const { clientMutationId: _cm, ...rest } = inc;
          return cleaned ? { ...rest, notes: cleaned } : { ...rest, notes: undefined };
        }),
    transactions: bundle.filteredExpenses.map((e) => {
      const cleaned = stripInternalLedgerMarkers(e.notes);
      const { udharEntryId: _u, clientMutationId: _cm, ...rest } = e;
      return cleaned ? { ...rest, notes: cleaned } : { ...rest, notes: undefined };
    }),
  });
}

export function buildSafeExportSlug(raw: string, fallback = 'export'): string {
  const stripped = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\u0A80-\u0AFF]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (stripped || fallback).slice(0, 48);
}
