import type {
  ExpenseEntry,
  IncomeEntry,
  PaymentMethod,
  SavingsGoal,
  UserProfile,
} from '@/types/domain';
import { currentMonthPrefix, todayIso } from './format';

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
  usedProfileIncomeFallback: boolean;
  grossExpenses: number;
  refundsTotal: number;
  netExpenses: number;
  transfersTotal: number;
  goalContributionsTotal: number;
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
  categoryTotals: Array<{ category: string; amount: number }>;
  paymentMethodTotals: Array<{ method: PaymentMethod; amount: number }>;
}

/**
 * Computes strictly accurate monthly financial figures.
 * - Refunds reduce netExpenses.
 * - Transfers & goal contributions are tracked separately and never double-counted as spending or income.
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
  let dealSavingsPaise = 0;

  const categoryPaise = new Map<string, number>();
  const methodPaise = new Map<PaymentMethod, number>();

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
    if (txType === 'refund') {
      refundsPaise += amtPaise;
      categoryPaise.set(exp.category, (categoryPaise.get(exp.category) ?? 0) - amtPaise);
      continue;
    }

    grossExpensesPaise += amtPaise;
    categoryPaise.set(exp.category, (categoryPaise.get(exp.category) ?? 0) + amtPaise);
    const pm: PaymentMethod = exp.paymentMethod ?? 'other';
    methodPaise.set(pm, (methodPaise.get(pm) ?? 0) + amtPaise);
  }

  const netExpensesPaise = Math.max(0, grossExpensesPaise - refundsPaise);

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

  // Incomes matching month (monthly recurring incomes only count from/after their received month)
  let recordedIncomePaise = 0;
  for (const inc of incomes) {
    const incMonth = inc.receivedDate.slice(0, 7);
    if (inc.frequency === 'monthly') {
      if (incMonth <= monthPrefix) {
        recordedIncomePaise += Math.max(0, toPaise(inc.amount));
      }
    } else if (incMonth === monthPrefix) {
      recordedIncomePaise += Math.max(0, toPaise(inc.amount));
    }
  }

  const curMonth = currentMonthPrefix(profile.timezone);
  const usedProfileIncomeFallback =
    recordedIncomePaise === 0 &&
    monthPrefix >= curMonth &&
    profile.monthlyIncome !== null &&
    profile.monthlyIncome > 0;

  const totalIncomePaise =
    recordedIncomePaise > 0
      ? recordedIncomePaise
      : usedProfileIncomeFallback
        ? toPaise(profile.monthlyIncome ?? 0)
        : 0;

  const budgetRes = resolveMonthlyBudget(profile, monthPrefix);
  const budgetPaise = toPaise(budgetRes.amount);
  const remainingBudgetPaise = budgetPaise - netExpensesPaise;
  const budgetUsedPct =
    budgetPaise > 0 ? Math.min(100, Math.round((netExpensesPaise / budgetPaise) * 100)) : 0;

  const netCashBalance =
    totalIncomePaise > 0 || recordedIncomePaise > 0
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

  const categoryTotals = Array.from(categoryPaise.entries())
    .map(([category, paise]) => ({ category, amount: fromPaise(Math.max(0, paise)) }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const paymentMethodTotals = Array.from(methodPaise.entries())
    .map(([method, paise]) => ({ method, amount: fromPaise(Math.max(0, paise)) }))
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  return {
    totalIncome: fromPaise(totalIncomePaise),
    recordedIncomeTotal: fromPaise(recordedIncomePaise),
    usedProfileIncomeFallback,
    grossExpenses: fromPaise(grossExpensesPaise),
    refundsTotal: fromPaise(refundsPaise),
    netExpenses: fromPaise(netExpensesPaise),
    transfersTotal: fromPaise(transfersPaise),
    goalContributionsTotal,
    actualDealSavings: fromPaise(dealSavingsPaise),
    budgetAmount: budgetRes.amount,
    budgetSource: budgetRes.source,
    remainingBudget: fromPaise(remainingBudgetPaise),
    budgetUsedPct,
    netCashBalance,
    ...dayMeta,
    suggestedDailyLimit,
    categoryTotals,
    paymentMethodTotals,
  };
}

/**
 * Evaluates a date range (for Reports: Today, This Week, This Month, Last Month, Custom Range, Financial Year).
 */
export function computeDateRangeSummary(params: {
  startDate: string;
  endDate: string;
  expenses: ExpenseEntry[];
  incomes: IncomeEntry[];
  goals: SavingsGoal[];
}): {
  totalIncome: number;
  grossExpenses: number;
  refundsTotal: number;
  netExpenses: number;
  transfersTotal: number;
  goalContributionsTotal: number;
  actualDealSavings: number;
  netBalance: number;
  categoryTotals: Array<{ category: string; amount: number }>;
  paymentMethodTotals: Array<{ method: PaymentMethod; amount: number }>;
  filteredExpenses: ExpenseEntry[];
} {
  const { startDate, endDate, expenses, incomes, goals } = params;
  const filteredExpenses = expenses
    .filter((e) => e.date >= startDate && e.date <= endDate)
    .sort((a, b) => b.date.localeCompare(a.date));

  let grossPaise = 0;
  let refundPaise = 0;
  let transferPaise = 0;
  let goalExpPaise = 0;
  let dealPaise = 0;
  const catMap = new Map<string, number>();
  const pmMap = new Map<PaymentMethod, number>();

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
    if (txType === 'refund') {
      refundPaise += amt;
      catMap.set(e.category, (catMap.get(e.category) ?? 0) - amt);
      continue;
    }
    grossPaise += amt;
    catMap.set(e.category, (catMap.get(e.category) ?? 0) + amt);
    const pm = e.paymentMethod ?? 'other';
    pmMap.set(pm, (pmMap.get(pm) ?? 0) + amt);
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

  const netExpensesPaise = Math.max(0, grossPaise - refundPaise);

  return {
    totalIncome: fromPaise(incomePaise),
    grossExpenses: fromPaise(grossPaise),
    refundsTotal: fromPaise(refundPaise),
    netExpenses: fromPaise(netExpensesPaise),
    transfersTotal: fromPaise(transferPaise),
    goalContributionsTotal: fromPaise(Math.max(0, goalExpPaise + goalTxPaise)),
    actualDealSavings: fromPaise(dealPaise),
    netBalance: fromPaise(incomePaise - netExpensesPaise),
    categoryTotals: Array.from(catMap.entries())
      .map(([category, p]) => ({ category, amount: fromPaise(Math.max(0, p)) }))
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount),
    paymentMethodTotals: Array.from(pmMap.entries())
      .map(([method, p]) => ({ method, amount: fromPaise(Math.max(0, p)) }))
      .filter((m) => m.amount > 0)
      .sort((a, b) => b.amount - a.amount),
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
