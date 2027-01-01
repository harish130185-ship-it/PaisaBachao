import type {
  DashboardSectionPrefs,
  ExpenseEntry,
  FinanceAccount,
  IncomeEntry,
  UdharEntry,
} from '@/types/domain';
import { fromPaise, isOutgoingLoanRepayment, toPaise } from './finance';

export const QUICK_ADD_MAX_CATEGORIES = 14; // 14 categories + 1 "Add More" tile = 5 x 3 (15 slots)

/**
 * Builds the ordered Quick Add Category list (favorites first, then remaining
 * available categories, deduplicated case-insensitively) capped so the grid
 * fits neatly into 5 x 3 with the "Add More" tile right after the last item.
 */
export function buildQuickAddCategories(params: {
  favoriteCategories?: string[] | null;
  availableCategories?: string[] | null;
  maxCategories?: number;
}): string[] {
  const limit = params.maxCategories ?? QUICK_ADD_MAX_CATEGORIES;
  const seen = new Set<string>();
  const out: string[] = [];

  const pushUnique = (raw?: string | null) => {
    if (out.length >= limit) return;
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  for (const fav of params.favoriteCategories ?? []) {
    pushUnique(fav);
  }
  for (const cat of params.availableCategories ?? []) {
    pushUnique(cat);
  }
  return out;
}

export const DEFAULT_DASHBOARD_SECTIONS: Required<DashboardSectionPrefs> = {
  showSuggestedDailySpend: false,
  showQuickShortcuts: false,
  showPendingApprovals: true,
  showQuickCategories: true,
  showRecentTransactions: true,
  showUpcomingBills: true,
  showBachatDost: true,
  showActiveGoal: true,
};

export interface DashboardSectionToggleMeta {
  key: keyof Required<DashboardSectionPrefs>;
  label: string;
  description: string;
}

export const DASHBOARD_SECTION_TOGGLES: DashboardSectionToggleMeta[] = [
  {
    key: 'showSuggestedDailySpend',
    label: 'Show Suggested Daily Spend',
    description: 'Daily budget limit and remaining-days card (default OFF)',
  },
  {
    key: 'showQuickShortcuts',
    label: 'Quick Shortcuts (Income, Scan, Compare)',
    description: 'Compact shortcuts row for Add Income, Scan Bill, and Compare',
  },
  {
    key: 'showQuickCategories',
    label: 'Quick Categories',
    description: 'Favorite categories grid for fast manual expense entry',
  },
  {
    key: 'showPendingApprovals',
    label: 'Pending Approvals',
    description: 'Review detected UPI/bank alerts before adding to ledger',
  },
  {
    key: 'showRecentTransactions',
    label: 'Recent Transactions',
    description: 'Latest 5 transactions for the selected month',
  },
  {
    key: 'showUpcomingBills',
    label: 'Upcoming Bills',
    description: 'Next unpaid bills and EMI reminders',
  },
  {
    key: 'showBachatDost',
    label: 'Bachat Dost Tips',
    description: 'Rule-based smart saving tip card',
  },
  {
    key: 'showActiveGoal',
    label: 'Active Saving Goal',
    description: 'Progress card for your active saving goal',
  },
];

/**
 * Resolves dashboard section visibility while strictly defaulting
 * showSuggestedDailySpend to OFF for both new and existing profiles without it,
 * and preserving all previously saved section preferences verbatim.
 */
export function resolveDashboardSections(
  saved: Partial<DashboardSectionPrefs> | null | undefined,
  legacySimpleMode?: boolean,
): Required<DashboardSectionPrefs> {
  const safe = saved && typeof saved === 'object' ? saved : {};
  const boolOr = (val: unknown, fallback: boolean): boolean =>
    typeof val === 'boolean' ? val : fallback;

  return {
    showSuggestedDailySpend: safe.showSuggestedDailySpend === true,
    showQuickShortcuts: boolOr(safe.showQuickShortcuts, legacySimpleMode === false),
    showPendingApprovals: boolOr(safe.showPendingApprovals, DEFAULT_DASHBOARD_SECTIONS.showPendingApprovals),
    showQuickCategories: boolOr(safe.showQuickCategories, DEFAULT_DASHBOARD_SECTIONS.showQuickCategories),
    showRecentTransactions: boolOr(safe.showRecentTransactions, DEFAULT_DASHBOARD_SECTIONS.showRecentTransactions),
    showUpcomingBills: boolOr(safe.showUpcomingBills, DEFAULT_DASHBOARD_SECTIONS.showUpcomingBills),
    showBachatDost: boolOr(safe.showBachatDost, DEFAULT_DASHBOARD_SECTIONS.showBachatDost),
    showActiveGoal: boolOr(safe.showActiveGoal, DEFAULT_DASHBOARD_SECTIONS.showActiveGoal),
  };
}

/**
 * Computes actual overall available balance across ALL dates (independent of selectedMonth)
 * so switching the dashboard month selector updates monthly figures & transactions without
 * incorrectly changing the user's real account balance.
 */
export function computeTotalAvailableBalance(params: {
  accounts: FinanceAccount[] | null | undefined;
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  udharEntries?: UdharEntry[];
}): number {
  const activeAccounts = (params.accounts ?? []).filter(
    (a) => !a.isArchived && a.kind !== 'credit_card' && a.kind !== 'liability',
  );
  if (activeAccounts.length > 0) {
    const openingP = activeAccounts.reduce((s, a) => s + toPaise(a.openingBalance), 0);
    const idSet = new Set(activeAccounts.map((a) => a.id));
    let deltaP = 0;
    for (const e of params.expenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx === 'transfer') {
        if (e.accountId && idSet.has(e.accountId)) deltaP -= toPaise(e.amount);
        if (e.toAccountId && idSet.has(e.toAccountId)) deltaP += toPaise(e.amount);
        continue;
      }
      const affects = e.accountId ? idSet.has(e.accountId) : true;
      if (!affects) continue;
      if (
        tx === 'expense' ||
        tx === 'loan_given' ||
        tx === 'cc_payment' ||
        tx === 'goal_contribution' ||
        (tx === 'loan_repayment' && isOutgoingLoanRepayment(e, params.udharEntries))
      ) {
        deltaP -= toPaise(e.amount);
      } else if (tx === 'refund' || tx === 'loan_received' || tx === 'loan_repayment') {
        deltaP += toPaise(e.amount);
      }
    }
    const incP = params.incomes.reduce((s, i) => s + toPaise(i.amount), 0);
    return fromPaise(openingP + incP + deltaP);
  }

  // Fallback when no asset accounts exist: overall net cash across ALL dates (never month-filtered)
  const totalIncP = params.incomes.reduce((s, i) => s + toPaise(i.amount), 0);
  let netExpP = 0;
  for (const e of params.expenses) {
    const tx = e.transactionType ?? 'expense';
    if (tx === 'expense') netExpP += toPaise(e.amount);
    else if (tx === 'refund') netExpP -= toPaise(e.amount);
  }
  return fromPaise(totalIncP - netExpP);
}
