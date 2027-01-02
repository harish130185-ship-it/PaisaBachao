import type {
  ExpenseEntry,
  FinanceAccount,
  IncomeEntry,
  PaymentMethod,
  SavingsGoal,
  UdharEntry,
  UserProfile,
} from '@/types/domain';
import { currentMonthPrefix, DEFAULT_TIMEZONE, compareExpensesLatestFirst, todayIso } from './format';

/**
 * Convert a rupee/dollar amount to integer minor units (paise/cents)
 * to eliminate IEEE-754 floating-point drift across financial sums.
 */
export function toPaise(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100);
}

export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function addMoney(...amounts: number[]): number {
  let sum = 0;
  for (const a of amounts) {
    sum += toPaise(a);
  }
  return fromPaise(sum);
}

export function subtractMoney(a: number, b: number): number {
  return fromPaise(toPaise(a) - toPaise(b));
}

export const UDHAR_REPAY_OUT_MARKER = '[udhar:repay_out]';
export const UDHAR_REPAY_IN_MARKER = '[udhar:repay_in]';

/**
 * Determines whether a `loan_repayment` ledger entry represents money leaving the user's
 * account (repaying someone you borrowed from) vs entering the user's account (receiving
 * repayment from someone who owed you).
 * Preserves full backward compatibility with historical rows without rewriting them.
 */
export function isOutgoingLoanRepayment(
  expense: Pick<ExpenseEntry, 'transactionType' | 'udharEntryId' | 'notes'>,
  udharEntries?: UdharEntry[],
): boolean {
  if ((expense.transactionType ?? 'expense') !== 'loan_repayment') return false;
  if (expense.notes?.includes(UDHAR_REPAY_OUT_MARKER)) return true;
  if (expense.notes?.includes(UDHAR_REPAY_IN_MARKER)) return false;
  if (expense.udharEntryId && udharEntries && udharEntries.length > 0) {
    const linked = udharEntries.find((u) => u.id === expense.udharEntryId);
    if (linked) {
      return linked.direction === 'received';
    }
  }
  return false;
}

/**
 * Largest Remainder (Hamilton) method so rounded integer percentages sum to
 * exactly 100 whenever the total is positive (never 99% or 103%).
 */
export function allocateRoundedPercentages(values: number[]): number[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return clean.map(() => 0);

  const raw = clean.map((v) => (v / total) * 100);
  const floors = raw.map((r) => Math.floor(r));
  let remainderPoints = 100 - floors.reduce((sum, f) => sum + f, 0);

  const order = raw
    .map((r, idx) => ({ idx, frac: r - floors[idx]!, val: clean[idx]! }))
    .filter((item) => item.val > 0)
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : b.val !== a.val ? b.val - a.val : a.idx - b.idx));

  for (let i = 0; i < order.length && remainderPoints > 0; i++) {
    floors[order[i]!.idx] = (floors[order[i]!.idx] ?? 0) + 1;
    remainderPoints -= 1;
  }
  return floors;
}

export interface CategoryBreakdownItem {
  category: string;
  /** Non-negative net spend for charts/backward compatibility (0 for refund-only credits). */
  amount: number;
  grossAmount: number;
  refundAmount: number;
  /** Signed net spend (negative when refunds exceed gross spending in this category). */
  netAmount: number;
  /** Integer share (0–100) across positive net categories; sums to exactly 100 when >0. */
  pct: number;
}

export interface PaymentMethodBreakdownItem {
  method: PaymentMethod;
  /** Non-negative net spend for charts/backward compatibility (0 for refund-only credits). */
  amount: number;
  grossAmount: number;
  refundAmount: number;
  /** Signed net spend (negative when refunds exceed gross spending on this method). */
  netAmount: number;
  /** Integer share (0–100) across positive net methods; sums to exactly 100 when >0. */
  pct: number;
}

export function getDaysInMonth(monthPrefix: string): number {
  const [yStr, mStr] = monthPrefix.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function getRemainingDaysInMonth(monthPrefix: string, referenceTodayIso: string): {
  daysInMonth: number;
  daysElapsed: number;
  daysRemaining: number;
  monthState: 'past' | 'current' | 'future';
} {
  const daysInMonth = getDaysInMonth(monthPrefix);
  const currentMonth = referenceTodayIso.slice(0, 7);

  if (monthPrefix < currentMonth) {
    return { daysInMonth, daysElapsed: daysInMonth, daysRemaining: 0, monthState: 'past' };
  }
  if (monthPrefix > currentMonth) {
    return { daysInMonth, daysElapsed: 0, daysRemaining: daysInMonth, monthState: 'future' };
  }

  const dayOfMonth = Math.max(1, Math.min(daysInMonth, Number(referenceTodayIso.slice(8, 10)) || 1));
  const daysRemaining = Math.max(1, daysInMonth - dayOfMonth + 1); // inclusive of today
  return {
    daysInMonth,
    daysElapsed: dayOfMonth,
    daysRemaining,
    monthState: 'current',
  };
}

export interface MonthlyBudgetResolution {
  amount: number;
  source: 'recorded_month' | 'current_profile' | 'unavailable';
}

export function resolveMonthlyBudget(
  profile: Pick<UserProfile, 'monthlyBudget' | 'monthlyBudgets' | 'timezone'>,
  monthPrefix: string,
): MonthlyBudgetResolution {
  const recorded = profile.monthlyBudgets?.[monthPrefix];
  if (typeof recorded === 'number' && Number.isFinite(recorded) && recorded >= 0) {
    return { amount: fromPaise(toPaise(recorded)), source: 'recorded_month' };
  }

  const curMonth = currentMonthPrefix(profile.timezone);
  if (monthPrefix >= curMonth) {
    return { amount: fromPaise(toPaise(profile.monthlyBudget)), source: 'current_profile' };
  }

  // Past month with no recorded snapshot: do NOT silently pretend today's budget applied historically
  return { amount: 0, source: 'unavailable' };
}

export interface PeriodFinancialSummary {
  totalIncome: number;
  recordedIncomeTotal: number;
  expectedRecurringIncome: number;
  expectedIncomeSource: 'recurring_prior_month' | 'profile_estimate' | 'none';
  usedProfileIncomeFallback: boolean;
  grossExpenses: number;
  refundsTotal: number;
  /** Signed net expenses (gross minus refunds; negative when refunds exceed gross spending). */
  netExpenses: number;
  /** Zero-floored net spending used strictly for budget/spending limit bars and gauges. */
  spendingLimitUsed: number;
  transfersTotal: number;
  goalContributionsTotal: number;
  loansGivenTotal: number;
  loansReceivedTotal: number;
  loanRepaymentsTotal: number;
  ccPaymentsTotal: number;
  actualDealSavings: number;
  budgetAmount: number;
  budgetSource: MonthlyBudgetResolution['source'];
  remainingBudget: number;
  budgetUsedPct: number;
  netCashBalance: number | null;
  daysInMonth: number;
  daysElapsed: number;
  daysRemaining: number;
  monthState: 'past' | 'current' | 'future';
  suggestedDailyLimit: number | null;
  categoryTotals: CategoryBreakdownItem[];
  paymentMethodTotals: PaymentMethodBreakdownItem[];
  positiveCategoryNetTotal: number;
  refundOnlyCategoryCreditsTotal: number;
  positiveMethodNetTotal: number;
  refundOnlyMethodCreditsTotal: number;
}

function buildCategoryBreakdown(
  grossMap: Map<string, number>,
  refundMap: Map<string, number>,
): {
  items: CategoryBreakdownItem[];
  positiveNetTotal: number;
  refundOnlyCreditsTotal: number;
} {
  const keys = new Set<string>([...grossMap.keys(), ...refundMap.keys()]);
  const rows = Array.from(keys)
    .map((category) => {
      const grossP = grossMap.get(category) ?? 0;
      const refundP = refundMap.get(category) ?? 0;
      const netP = grossP - refundP;
      return { category, grossP, refundP, netP };
    })
    .filter((r) => r.grossP > 0 || r.refundP > 0)
    .sort((a, b) => {
      if (a.netP !== b.netP) return b.netP - a.netP;
      return b.refundP - a.refundP;
    });

  const positivePaise = rows.map((r) => (r.netP > 0 ? r.netP : 0));
  const pcts = allocateRoundedPercentages(positivePaise);
  let posSumP = 0;
  let negCreditsP = 0;
  const items: CategoryBreakdownItem[] = rows.map((r, i) => {
    if (r.netP > 0) posSumP += r.netP;
    else if (r.netP < 0) negCreditsP += Math.abs(r.netP);
    return {
      category: r.category,
      amount: fromPaise(Math.max(0, r.netP)),
      grossAmount: fromPaise(r.grossP),
      refundAmount: fromPaise(r.refundP),
      netAmount: fromPaise(r.netP),
      pct: pcts[i] ?? 0,
    };
  });
  return {
    items,
    positiveNetTotal: fromPaise(posSumP),
    refundOnlyCreditsTotal: fromPaise(negCreditsP),
  };
}

function buildPaymentMethodBreakdown(
  grossMap: Map<PaymentMethod, number>,
  refundMap: Map<PaymentMethod, number>,
): {
  items: PaymentMethodBreakdownItem[];
  positiveNetTotal: number;
  refundOnlyCreditsTotal: number;
} {
  const keys = new Set<PaymentMethod>([...grossMap.keys(), ...refundMap.keys()]);
  const rows = Array.from(keys)
    .map((method) => {
      const grossP = grossMap.get(method) ?? 0;
      const refundP = refundMap.get(method) ?? 0;
      const netP = grossP - refundP;
      return { method, grossP, refundP, netP };
    })
    .filter((r) => r.grossP > 0 || r.refundP > 0)
    .sort((a, b) => {
      if (a.netP !== b.netP) return b.netP - a.netP;
      return b.refundP - a.refundP;
    });

  const positivePaise = rows.map((r) => (r.netP > 0 ? r.netP : 0));
  const pcts = allocateRoundedPercentages(positivePaise);
  let posSumP = 0;
  let negCreditsP = 0;
  const items: PaymentMethodBreakdownItem[] = rows.map((r, i) => {
    if (r.netP > 0) posSumP += r.netP;
    else if (r.netP < 0) negCreditsP += Math.abs(r.netP);
    return {
      method: r.method,
      amount: fromPaise(Math.max(0, r.netP)),
      grossAmount: fromPaise(r.grossP),
      refundAmount: fromPaise(r.refundP),
      netAmount: fromPaise(r.netP),
      pct: pcts[i] ?? 0,
    };
  });
  return {
    items,
    positiveNetTotal: fromPaise(posSumP),
    refundOnlyCreditsTotal: fromPaise(negCreditsP),
  };
}

/**
 * Computes strictly accurate monthly financial figures.
 * - Refunds reduce netExpenses.
 * - Transfers, goal contributions, loan principal, loan repayments, and credit card
 *   bill payments are tracked separately so they are NEVER double-counted as spending or income.
 */
export function computeMonthlyFinancialSummary(params: {
  monthPrefix: string;
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  goals: SavingsGoal[];
  profile: Pick<UserProfile, 'monthlyBudget' | 'monthlyIncome' | 'monthlyBudgets' | 'timezone'>;
  today?: string;
}): PeriodFinancialSummary {
  const { monthPrefix, expenses, incomes, goals, profile } = params;
  const referenceToday = params.today || todayIso(profile.timezone);

  let grossExpensesPaise = 0;
  let refundsPaise = 0;
  let transfersPaise = 0;
  let goalContribFromExpensesPaise = 0;
  let loansGivenPaise = 0;
  let loansReceivedPaise = 0;
  let loanRepaymentsPaise = 0;
  let ccPaymentsPaise = 0;
  let dealSavingsPaise = 0;

  const categoryGrossPaise = new Map<string, number>();
  const categoryRefundPaise = new Map<string, number>();
  const methodGrossPaise = new Map<PaymentMethod, number>();
  const methodRefundPaise = new Map<PaymentMethod, number>();

  for (const exp of expenses) {
    if (!exp.date.startsWith(monthPrefix)) continue;
    const amtPaise = Math.max(0, toPaise(exp.amount));
    const txType = exp.transactionType ?? 'expense';
    const dealPaise = Math.max(0, toPaise(exp.dealSavedAmount ?? 0));
    dealSavingsPaise += dealPaise;

    if (txType === 'transfer') {
      transfersPaise += amtPaise;
      continue;
    }
    if (txType === 'goal_contribution') {
      goalContribFromExpensesPaise += amtPaise;
      continue;
    }
    if (txType === 'loan_given') {
      loansGivenPaise += amtPaise;
      continue;
    }
    if (txType === 'loan_received') {
      loansReceivedPaise += amtPaise;
      continue;
    }
    if (txType === 'loan_repayment') {
      loanRepaymentsPaise += amtPaise;
      continue;
    }
    if (txType === 'cc_payment') {
      ccPaymentsPaise += amtPaise;
      continue;
    }
    if (txType === 'refund') {
      refundsPaise += amtPaise;
      categoryRefundPaise.set(exp.category, (categoryRefundPaise.get(exp.category) ?? 0) + amtPaise);
      const pm: PaymentMethod = exp.paymentMethod ?? 'other';
      methodRefundPaise.set(pm, (methodRefundPaise.get(pm) ?? 0) + amtPaise);
      continue;
    }

    grossExpensesPaise += amtPaise;
    categoryGrossPaise.set(exp.category, (categoryGrossPaise.get(exp.category) ?? 0) + amtPaise);
    const pm: PaymentMethod = exp.paymentMethod ?? 'other';
    methodGrossPaise.set(pm, (methodGrossPaise.get(pm) ?? 0) + amtPaise);
  }

  // Signed net expenses: gross minus refunds (negative when refunds exceed gross spending,
  // e.g. a refund-only month of ₹300 yields netExpenses = -₹300 and cash surplus = +₹300).
  const netExpensesPaise = grossExpensesPaise - refundsPaise;
  // Zero-floored spending strictly for spending-limit bars/percentages.
  const spendingLimitUsedPaise = Math.max(0, netExpensesPaise);

  // Goal contributions logged directly in Savings Goals for this month
  let goalContribFromGoalsPaise = 0;
  for (const g of goals) {
    for (const tx of g.transactions ?? []) {
      if (tx.date.startsWith(monthPrefix)) {
        if (tx.type === 'contribution') {
          goalContribFromGoalsPaise += Math.max(0, toPaise(tx.amount));
        } else if (tx.type === 'withdrawal') {
          goalContribFromGoalsPaise -= Math.max(0, toPaise(tx.amount));
        }
      }
    }
  }
  const goalContributionsTotal = fromPaise(
    Math.max(0, goalContribFromExpensesPaise + goalContribFromGoalsPaise),
  );

  // Strictly ACTUAL income received during this month (never carry forward prior recurring receipts).
  let recordedIncomePaise = 0;
  const receivedMonthlySources = new Set<string>();
  for (const inc of incomes) {
    const incMonth = inc.receivedDate.slice(0, 7);
    if (incMonth === monthPrefix) {
      recordedIncomePaise += Math.max(0, toPaise(inc.amount));
      if (inc.frequency === 'monthly') {
        receivedMonthlySources.add(inc.source.trim().toLowerCase());
      }
    }
  }

  // Compute expected/recurring monthly income SEPARATELY (informational only; never added to actual income).
  const curMonth = referenceToday.slice(0, 7) || currentMonthPrefix(profile.timezone);
  const latestRecurringBySource = new Map<string, { date: string; amountPaise: number }>();
  for (const inc of incomes) {
    if (inc.frequency !== 'monthly') continue;
    const incMonth = inc.receivedDate.slice(0, 7);
    if (incMonth >= monthPrefix) continue;
    const key = inc.source.trim().toLowerCase();
    if (receivedMonthlySources.has(key)) continue;
    const prev = latestRecurringBySource.get(key);
    if (!prev || inc.receivedDate >= prev.date) {
      latestRecurringBySource.set(key, {
        date: inc.receivedDate,
        amountPaise: Math.max(0, toPaise(inc.amount)),
      });
    }
  }

  let expectedRecurringPaise = 0;
  let expectedIncomeSource: PeriodFinancialSummary['expectedIncomeSource'] = 'none';
  if (monthPrefix >= curMonth && latestRecurringBySource.size > 0) {
    for (const item of latestRecurringBySource.values()) {
      expectedRecurringPaise += item.amountPaise;
    }
    if (expectedRecurringPaise > 0) {
      expectedIncomeSource = 'recurring_prior_month';
    }
  } else if (
    recordedIncomePaise === 0 &&
    monthPrefix >= curMonth &&
    profile.monthlyIncome !== null &&
    profile.monthlyIncome > 0
  ) {
    expectedRecurringPaise = toPaise(profile.monthlyIncome);
    expectedIncomeSource = 'profile_estimate';
  }

  const totalIncomePaise = recordedIncomePaise;
  const usedProfileIncomeFallback = false;

  const budgetRes = resolveMonthlyBudget(profile, monthPrefix);
  const budgetPaise = toPaise(budgetRes.amount);
  // Cap remaining budget at configured budget when net spending is negative
  // (actual signed netExpenses and netCashBalance stay unchanged).
  const remainingBudgetPaise = budgetPaise - spendingLimitUsedPaise;
  const budgetUsedPct =
    budgetPaise > 0 ? Math.min(100, Math.round((spendingLimitUsedPaise / budgetPaise) * 100)) : 0;

  const netCashBalance =
    totalIncomePaise > 0 || refundsPaise > 0 || grossExpensesPaise > 0
      ? fromPaise(totalIncomePaise - netExpensesPaise)
      : null;

  const dayMeta = getRemainingDaysInMonth(monthPrefix, referenceToday);
  let suggestedDailyLimit: number | null = null;
  if (budgetPaise > 0 && dayMeta.daysRemaining > 0) {
    if (remainingBudgetPaise <= 0) {
      suggestedDailyLimit = 0;
    } else {
      // Floor to whole rupees so users never overshoot total budget across remaining days
      suggestedDailyLimit = Math.floor(fromPaise(remainingBudgetPaise) / dayMeta.daysRemaining);
    }
  }

  const catBreakdown = buildCategoryBreakdown(categoryGrossPaise, categoryRefundPaise);
  const methodBreakdown = buildPaymentMethodBreakdown(methodGrossPaise, methodRefundPaise);

  return {
    totalIncome: fromPaise(totalIncomePaise),
    recordedIncomeTotal: fromPaise(recordedIncomePaise),
    expectedRecurringIncome: fromPaise(expectedRecurringPaise),
    expectedIncomeSource,
    usedProfileIncomeFallback,
    grossExpenses: fromPaise(grossExpensesPaise),
    refundsTotal: fromPaise(refundsPaise),
    netExpenses: fromPaise(netExpensesPaise),
    spendingLimitUsed: fromPaise(spendingLimitUsedPaise),
    transfersTotal: fromPaise(transfersPaise),
    goalContributionsTotal,
    loansGivenTotal: fromPaise(loansGivenPaise),
    loansReceivedTotal: fromPaise(loansReceivedPaise),
    loanRepaymentsTotal: fromPaise(loanRepaymentsPaise),
    ccPaymentsTotal: fromPaise(ccPaymentsPaise),
    actualDealSavings: fromPaise(dealSavingsPaise),
    budgetAmount: budgetRes.amount,
    budgetSource: budgetRes.source,
    remainingBudget: fromPaise(remainingBudgetPaise),
    budgetUsedPct,
    netCashBalance,
    ...dayMeta,
    suggestedDailyLimit,
    categoryTotals: catBreakdown.items,
    paymentMethodTotals: methodBreakdown.items,
    positiveCategoryNetTotal: catBreakdown.positiveNetTotal,
    refundOnlyCategoryCreditsTotal: catBreakdown.refundOnlyCreditsTotal,
    positiveMethodNetTotal: methodBreakdown.positiveNetTotal,
    refundOnlyMethodCreditsTotal: methodBreakdown.refundOnlyCreditsTotal,
  };
}

/**
 * Evaluates a date range (for Reports: Today, Yesterday, This Week, Last Week,
 * This Month, Last Month, Calendar Year, Custom Range, Financial Year).
 */
export function computeDateRangeSummary(params: {
  startDate: string;
  endDate: string;
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  goals: SavingsGoal[];
  timeZone?: string;
}): {
  totalIncome: number;
  grossExpenses: number;
  refundsTotal: number;
  /** Signed net expenses (gross minus refunds; negative when refunds exceed gross spending). */
  netExpenses: number;
  /** Zero-floored net spending used strictly for budget/spending limit bars and gauges. */
  spendingLimitUsed: number;
  transfersTotal: number;
  goalContributionsTotal: number;
  loansGivenTotal: number;
  loansReceivedTotal: number;
  loanRepaymentsTotal: number;
  ccPaymentsTotal: number;
  actualDealSavings: number;
  netBalance: number;
  categoryTotals: CategoryBreakdownItem[];
  paymentMethodTotals: PaymentMethodBreakdownItem[];
  positiveCategoryNetTotal: number;
  refundOnlyCategoryCreditsTotal: number;
  positiveMethodNetTotal: number;
  refundOnlyMethodCreditsTotal: number;
  filteredExpenses: ExpenseEntry[];
} {
  const { startDate, endDate, expenses, incomes, goals, timeZone = DEFAULT_TIMEZONE } = params;
  const filteredExpenses = expenses
    .filter((e) => e.date >= startDate && e.date <= endDate)
    .sort((a, b) => compareExpensesLatestFirst(a, b, timeZone));

  let grossPaise = 0;
  let refundPaise = 0;
  let transferPaise = 0;
  let goalExpPaise = 0;
  let loansGivenPaise = 0;
  let loansReceivedPaise = 0;
  let loanRepaymentsPaise = 0;
  let ccPaymentsPaise = 0;
  let dealPaise = 0;
  const catGrossMap = new Map<string, number>();
  const catRefundMap = new Map<string, number>();
  const pmGrossMap = new Map<PaymentMethod, number>();
  const pmRefundMap = new Map<PaymentMethod, number>();

  for (const e of filteredExpenses) {
    const amt = Math.max(0, toPaise(e.amount));
    const txType = e.transactionType ?? 'expense';
    dealPaise += Math.max(0, toPaise(e.dealSavedAmount ?? 0));

    if (txType === 'transfer') {
      transferPaise += amt;
      continue;
    }
    if (txType === 'goal_contribution') {
      goalExpPaise += amt;
      continue;
    }
    if (txType === 'loan_given') {
      loansGivenPaise += amt;
      continue;
    }
    if (txType === 'loan_received') {
      loansReceivedPaise += amt;
      continue;
    }
    if (txType === 'loan_repayment') {
      loanRepaymentsPaise += amt;
      continue;
    }
    if (txType === 'cc_payment') {
      ccPaymentsPaise += amt;
      continue;
    }
    if (txType === 'refund') {
      refundPaise += amt;
      catRefundMap.set(e.category, (catRefundMap.get(e.category) ?? 0) + amt);
      const pm = e.paymentMethod ?? 'other';
      pmRefundMap.set(pm, (pmRefundMap.get(pm) ?? 0) + amt);
      continue;
    }
    grossPaise += amt;
    catGrossMap.set(e.category, (catGrossMap.get(e.category) ?? 0) + amt);
    const pm = e.paymentMethod ?? 'other';
    pmGrossMap.set(pm, (pmGrossMap.get(pm) ?? 0) + amt);
  }

  let incomePaise = 0;
  for (const inc of incomes) {
    if (inc.receivedDate >= startDate && inc.receivedDate <= endDate) {
      incomePaise += Math.max(0, toPaise(inc.amount));
    }
  }

  let goalTxPaise = 0;
  for (const g of goals) {
    for (const tx of g.transactions ?? []) {
      if (tx.date >= startDate && tx.date <= endDate) {
        goalTxPaise += tx.type === 'contribution' ? toPaise(tx.amount) : -toPaise(tx.amount);
      }
    }
  }

  const netExpensesPaise = grossPaise - refundPaise;
  const spendingLimitUsedPaise = Math.max(0, netExpensesPaise);
  const catBreakdown = buildCategoryBreakdown(catGrossMap, catRefundMap);
  const methodBreakdown = buildPaymentMethodBreakdown(pmGrossMap, pmRefundMap);

  return {
    totalIncome: fromPaise(incomePaise),
    grossExpenses: fromPaise(grossPaise),
    refundsTotal: fromPaise(refundPaise),
    netExpenses: fromPaise(netExpensesPaise),
    spendingLimitUsed: fromPaise(spendingLimitUsedPaise),
    transfersTotal: fromPaise(transferPaise),
    goalContributionsTotal: fromPaise(Math.max(0, goalExpPaise + goalTxPaise)),
    loansGivenTotal: fromPaise(loansGivenPaise),
    loansReceivedTotal: fromPaise(loansReceivedPaise),
    loanRepaymentsTotal: fromPaise(loanRepaymentsPaise),
    ccPaymentsTotal: fromPaise(ccPaymentsPaise),
    actualDealSavings: fromPaise(dealPaise),
    netBalance: fromPaise(incomePaise - netExpensesPaise),
    categoryTotals: catBreakdown.items,
    paymentMethodTotals: methodBreakdown.items,
    positiveCategoryNetTotal: catBreakdown.positiveNetTotal,
    refundOnlyCategoryCreditsTotal: catBreakdown.refundOnlyCreditsTotal,
    positiveMethodNetTotal: methodBreakdown.positiveNetTotal,
    refundOnlyMethodCreditsTotal: methodBreakdown.refundOnlyCreditsTotal,
    filteredExpenses,
  };
}

/**
 * Indian Financial Year (April 1 to March 31) start/end ISO dates.
 */
export function getIndianFinancialYearRange(today: string): {
  startDate: string;
  endDate: string;
  label: string;
} {
  const year = Number(today.slice(0, 4)) || new Date().getFullYear();
  const month = Number(today.slice(5, 7)) || 1;
  const fyStartYear = month >= 4 ? year : year - 1;
  const fyEndYear = fyStartYear + 1;
  return {
    startDate: `${fyStartYear}-04-01`,
    endDate: `${fyEndYear}-03-31`,
    label: `FY ${fyStartYear}-${String(fyEndYear).slice(-2)}`,
  };
}

export interface AccountBalanceItem {
  account: FinanceAccount;
  balance: number; // For credit_card/liability, positive = outstanding debt owed
  isLiability: boolean;
}

/**
 * Computes exact live balance per account using integer paise arithmetic.
 * - Asset accounts (cash, savings, current, wallet, asset): opening + inflows - outflows.
 * - Credit cards / liabilities: opening owed + charges/expenses - bill payments/refunds.
 * - Credit card bill payment (cc_payment) moves cash from source bank (accountId) to card
 *   (toAccountId) WITHOUT creating a second expense.
 */
export function computeAccountBalances(
  accounts: FinanceAccount[],
  expenses: ExpenseEntry[],
  incomes: IncomeEntry[],
  udharEntries: UdharEntry[] = [],
): AccountBalanceItem[] {
  const active = accounts.filter((a) => !a.isArchived);
  const paiseMap = new Map<string, number>();
  const kindMap = new Map<string, FinanceAccount['kind']>();
  for (const acc of active) {
    paiseMap.set(acc.id, toPaise(acc.openingBalance));
    kindMap.set(acc.id, acc.kind);
  }

  const defaultBank =
    active.find((a) => a.isDefault && (a.kind === 'savings' || a.kind === 'current')) ??
    active.find((a) => a.kind === 'savings' || a.kind === 'current') ??
    active[0];
  const defaultCash = active.find((a) => a.kind === 'cash');

  for (const inc of incomes) {
    const target = inc.paymentMethod === 'cash' && defaultCash ? defaultCash : defaultBank;
    if (target) {
      const k = kindMap.get(target.id);
      if (k !== 'credit_card' && k !== 'liability') {
        paiseMap.set(target.id, (paiseMap.get(target.id) ?? 0) + toPaise(inc.amount));
      }
    }
  }

  for (const e of expenses) {
    const amt = Math.max(0, toPaise(e.amount));
    const tx = e.transactionType ?? 'expense';
    const srcId =
      e.accountId && paiseMap.has(e.accountId)
        ? e.accountId
        : e.paymentMethod === 'cash' && defaultCash
          ? defaultCash.id
          : e.paymentMethod === 'card'
            ? (active.find((a) => a.kind === 'credit_card')?.id ?? defaultBank?.id)
            : defaultBank?.id;
    const dstId = e.toAccountId && paiseMap.has(e.toAccountId) ? e.toAccountId : null;

    if (tx === 'transfer' || tx === 'cc_payment') {
      if (srcId) {
        const srcKind = kindMap.get(srcId);
        const delta = srcKind === 'credit_card' || srcKind === 'liability' ? amt : -amt;
        paiseMap.set(srcId, (paiseMap.get(srcId) ?? 0) + delta);
      }
      if (dstId) {
        const dstKind = kindMap.get(dstId);
        const delta = dstKind === 'credit_card' || dstKind === 'liability' ? -amt : amt;
        paiseMap.set(dstId, (paiseMap.get(dstId) ?? 0) + delta);
      }
      continue;
    }

    if (!srcId) continue;
    const srcKind = kindMap.get(srcId);
    const isLiab = srcKind === 'credit_card' || srcKind === 'liability';
    if (
      tx === 'expense' ||
      tx === 'interest' ||
      tx === 'loan_given' ||
      tx === 'goal_contribution' ||
      (tx === 'loan_repayment' && isOutgoingLoanRepayment(e, udharEntries))
    ) {
      paiseMap.set(srcId, (paiseMap.get(srcId) ?? 0) + (isLiab ? amt : -amt));
    } else if (tx === 'refund' || tx === 'loan_received' || tx === 'loan_repayment') {
      paiseMap.set(srcId, (paiseMap.get(srcId) ?? 0) + (isLiab ? -amt : amt));
    }
  }

  return active.map((account) => {
    const isLiability = account.kind === 'credit_card' || account.kind === 'liability';
    return {
      account,
      balance: fromPaise(paiseMap.get(account.id) ?? 0),
      isLiability,
    };
  });
}

export interface UdharPersonLedger {
  personName: string;
  totalGivenOpen: number;
  totalReceivedOpen: number;
  netReceivable: number; // >0 = they owe you; <0 = you owe them
  entryCount: number;
}

export function computeUdharSummary(entries: UdharEntry[]): {
  totalReceivable: number;
  totalPayable: number;
  netPosition: number;
  byPerson: UdharPersonLedger[];
} {
  let receivableP = 0;
  let payableP = 0;
  const map = new Map<string, { name: string; givenP: number; recvP: number; count: number }>();

  for (const u of entries) {
    if (u.status === 'settled') continue;
    const openP = Math.max(0, toPaise(u.principalAmount - u.repaidAmount));
    if (openP === 0) continue;
    const key = u.personName.trim().toLowerCase();
    const cur = map.get(key) ?? { name: u.personName.trim(), givenP: 0, recvP: 0, count: 0 };
    cur.count += 1;
    if (u.direction === 'given') {
      cur.givenP += openP;
      receivableP += openP;
    } else {
      cur.recvP += openP;
      payableP += openP;
    }
    map.set(key, cur);
  }

  const byPerson: UdharPersonLedger[] = Array.from(map.values())
    .map((p) => ({
      personName: p.name,
      totalGivenOpen: fromPaise(p.givenP),
      totalReceivedOpen: fromPaise(p.recvP),
      netReceivable: fromPaise(p.givenP - p.recvP),
      entryCount: p.count,
    }))
    .sort((a, b) => Math.abs(b.netReceivable) - Math.abs(a.netReceivable));

  return {
    totalReceivable: fromPaise(receivableP),
    totalPayable: fromPaise(payableP),
    netPosition: fromPaise(receivableP - payableP),
    byPerson,
  };
}

export function computeNetWorth(params: {
  accounts: FinanceAccount[];
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  udharEntries: UdharEntry[];
}): {
  assetsTotal: number;
  liabilitiesTotal: number;
  udharReceivable: number;
  udharPayable: number;
  netWorth: number;
} {
  const balances = computeAccountBalances(
    params.accounts,
    params.expenses,
    params.incomes,
    params.udharEntries,
  );
  let assetsP = 0;
  let liabilitiesP = 0;
  for (const b of balances) {
    if (b.isLiability) {
      liabilitiesP += Math.max(0, toPaise(b.balance));
    } else {
      assetsP += toPaise(b.balance);
    }
  }
  const udhar = computeUdharSummary(params.udharEntries);
  const netP = assetsP + toPaise(udhar.totalReceivable) - liabilitiesP - toPaise(udhar.totalPayable);
  return {
    assetsTotal: fromPaise(assetsP),
    liabilitiesTotal: fromPaise(liabilitiesP),
    udharReceivable: udhar.totalReceivable,
    udharPayable: udhar.totalPayable,
    netWorth: fromPaise(netP),
  };
}

export function computeNoSpendDays(
  monthPrefix: string,
  expenses: ExpenseEntry[],
  referenceToday: string,
): { noSpendDays: number; elapsedDays: number; spendingDays: number } {
  const meta = getRemainingDaysInMonth(monthPrefix, referenceToday);
  const spendDates = new Set<string>();
  for (const e of expenses) {
    if (!e.date.startsWith(monthPrefix)) continue;
    if (meta.monthState === 'current' && e.date > referenceToday) continue;
    if ((e.transactionType ?? 'expense') === 'expense' && toPaise(e.amount) > 0) {
      spendDates.add(e.date);
    }
  }
  const spendingDays = spendDates.size;
  const noSpendDays = Math.max(0, meta.daysElapsed - spendingDays);
  return { noSpendDays, elapsedDays: meta.daysElapsed, spendingDays };
}
