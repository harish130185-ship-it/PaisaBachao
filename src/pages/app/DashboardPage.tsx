import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  Heart,
  Lightbulb,
  PiggyBank,
  ShoppingBasket,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { optimizeSmartBasket } from '@shared/smartBasket';
import { AppShell } from '@/components/layout/AppShell';
import { DashboardSkeleton } from '@/components/common/Skeleton';
import { EmptyState } from '@/components/common/EmptyState';
import { CategoryBreakdownChart, MonthlyComparisonChart } from '@/components/charts/SpendingCharts';
import { useData } from '@/context/DataContext';
import { currentMonthPrefix, formatMoney, todayIso } from '@/lib/format';
import { t } from '@/lib/i18n';

export const DashboardPage: React.FC = () => {
  const { data, loading } = useData();

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const monthPrefix = currentMonthPrefix();
  const today = todayIso();

  const stats = useMemo(() => {
    const monthlyExpenses = data.expenses.filter((e) => e.date.startsWith(monthPrefix));
    const totalExpenses = monthlyExpenses.reduce((s, e) => s + e.amount, 0);

    const recordedMonthlyIncomes = data.incomes
      .filter((i) => i.frequency === 'monthly' || i.receivedDate.startsWith(monthPrefix))
      .reduce((s, i) => s + i.amount, 0);
    const effectiveIncome =
      recordedMonthlyIncomes > 0 ? recordedMonthlyIncomes : data.profile.monthlyIncome;

    const monthlyBudget = data.profile.monthlyBudget;
    const remainingBudget = monthlyBudget - totalExpenses;

    // Actual recorded savings: strictly computed from real recorded income minus real expenses (never fabricated)
    const actualIncomeSavings =
      effectiveIncome !== null ? effectiveIncome - totalExpenses : null;
    const totalGoalSaved = data.goals.reduce((s, g) => s + g.savedAmount, 0);

    // Estimated savings opportunity: strictly from Smart Basket quote difference when quotes exist
    const activeList = data.shoppingLists[0];
    const activeItems = activeList
      ? data.shoppingItems.filter((it) => it.listId === activeList.id)
      : [];
    const basket = optimizeSmartBasket({
      items: activeItems.map((it) => ({
        id: it.id,
        name: it.name,
        quantity: it.quantity,
        unit: it.unit,
      })),
      quotes: data.priceQuotes,
      storeConfigs: data.storeConfigs,
    });

    const categoryTotals = data.categories.map((cat) => ({
      name: cat.name,
      value: monthlyExpenses
        .filter((e) => e.category === cat.name)
        .reduce((s, e) => s + e.amount, 0),
    }));

    // Build last 6 months chart data
    const monthBuckets: Array<{ month: string; spent: number; budget: number }> = [];
    const now = new Date();
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const label = dt.toLocaleDateString('en-IN', { month: 'short' });
      const spent = data.expenses
        .filter((e) => e.date.startsWith(key))
        .reduce((s, e) => s + e.amount, 0);
      monthBuckets.push({ month: label, spent, budget: monthlyBudget });
    }

    const upcomingBills = data.expenses
      .filter((e) => e.isRecurring && e.nextDueDate && e.nextDueDate >= today)
      .sort((a, b) => (a.nextDueDate ?? '').localeCompare(b.nextDueDate ?? ''))
      .slice(0, 4);

    // Honest personalized suggestions grounded in actual user inputs
    const suggestions: string[] = [];
    if (data.profile.approxGroceryExpense && monthlyExpenses.length > 0) {
      const grocerySpent = monthlyExpenses
        .filter((e) => e.category === 'Grocery')
        .reduce((s, e) => s + e.amount, 0);
      if (grocerySpent > data.profile.approxGroceryExpense) {
        suggestions.push(
          `Your Grocery spending (${formatMoney(grocerySpent, currency)}) has crossed your target (${formatMoney(data.profile.approxGroceryExpense, currency)}). Compare your ration list in Smart Basket before your next order.`,
        );
      }
    }
    if (basket.status === 'ok' && basket.estimatedSavingsVsWorstSingleStore > 0) {
      suggestions.push(
        `Smart Basket shows an estimated ${formatMoney(basket.estimatedSavingsVsWorstSingleStore, currency)} difference between your optimal basket and the highest single-store basket for your current list.`,
      );
    }
    if (remainingBudget < 0) {
      suggestions.push(
        `You are ${formatMoney(Math.abs(remainingBudget), currency)} over your monthly budget. Review category limits in Expenses & Budget.`,
      );
    }
    if (data.rechargePlans.length === 0) {
      suggestions.push(
        'Compare your Jio, Airtel, Vi or BSNL recharge plans by ₹/day in Mobile Recharge to spot better long-validity plans.',
      );
    }
    if (suggestions.length === 0) {
      suggestions.push(
        'Add grocery items, observed store prices, or scan a bill to unlock real basket and budget insights.',
      );
    }

    return {
      effectiveIncome,
      monthlyBudget,
      totalExpenses,
      remainingBudget,
      actualIncomeSavings,
      totalGoalSaved,
      basket,
      categoryTotals,
      monthBuckets,
      upcomingBills,
      suggestions,
      activeListItems: activeItems,
    };
  }, [data, monthPrefix, today, currency]);

  return (
    <AppShell>
      {loading ? (
        <DashboardSkeleton />
      ) : (
        <div className="space-y-6">
          {/* Header Bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {t(lang, 'dashboard')} — {data.profile.name}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Real recorded figures are separated clearly from estimated savings opportunities.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/app/expenses" className="pb-btn-primary text-xs">
                + Add Expense
              </Link>
              <Link to="/app/scanner" className="pb-btn-secondary text-xs">
                Scan Bill
              </Link>
            </div>
          </div>

          {/* Core Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <div className="pb-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>{t(lang, 'monthlyIncome')}</span>
                <Wallet className="h-4 w-4 text-brand-600" />
              </div>
              <div className="mt-2 text-2xl font-extrabold">
                {stats.effectiveIncome !== null
                  ? formatMoney(stats.effectiveIncome, currency)
                  : 'Not set'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {stats.effectiveIncome !== null
                  ? 'Recorded monthly income'
                  : 'Optional — add in Expenses'}
              </div>
            </div>

            <div className="pb-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>{t(lang, 'monthlyBudget')}</span>
                <PiggyBank className="h-4 w-4 text-brand-600" />
              </div>
              <div className="mt-2 text-2xl font-extrabold text-brand-700 dark:text-brand-300">
                {formatMoney(stats.monthlyBudget, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Family size: {data.profile.familySize}
              </div>
            </div>

            <div className="pb-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>{t(lang, 'totalExpenses')}</span>
                <TrendingDown className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-extrabold">
                {formatMoney(stats.totalExpenses, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">This month ({monthPrefix})</div>
            </div>

            <div className="pb-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span>{t(lang, 'remainingBudget')}</span>
              </div>
              <div
                className={`mt-2 text-2xl font-extrabold ${
                  stats.remainingBudget < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {formatMoney(stats.remainingBudget, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {stats.remainingBudget < 0 ? 'Over monthly limit' : 'Available this month'}
              </div>
            </div>

            <div className="pb-card border-brand-200 bg-brand-50/50 p-5 dark:border-brand-900 dark:bg-brand-950/30">
              <div className="text-xs font-semibold uppercase tracking-wider text-brand-800 dark:text-brand-300">
                {t(lang, 'actualSavings')}
              </div>
              <div className="mt-2 text-2xl font-extrabold text-brand-700 dark:text-brand-200">
                {stats.actualIncomeSavings !== null
                  ? formatMoney(stats.actualIncomeSavings, currency)
                  : formatMoney(stats.totalGoalSaved, currency)}
              </div>
              <div className="mt-1 text-xs text-brand-800/80 dark:text-brand-300/80">
                {stats.actualIncomeSavings !== null
                  ? 'Income minus recorded expenses'
                  : 'Recorded in savings goals'}
              </div>
            </div>
          </div>

          {/* Estimated Opportunity Banner (Strictly separated from Actual Savings) */}
          <div className="pb-card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t(lang, 'estimatedSavings')} (Separate Estimate — Not Recorded Cash)
              </div>
              <div className="mt-1 text-lg font-bold">
                {stats.basket.status === 'ok'
                  ? `Smart Basket potential difference: ${formatMoney(stats.basket.estimatedSavingsVsWorstSingleStore, currency)} vs highest store`
                  : 'Add grocery items & quotes to calculate Smart Basket savings opportunities'}
              </div>
            </div>
            <Link to="/app/compare" className="pb-btn-secondary shrink-0 text-xs">
              Open Smart Basket <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="pb-card p-6">
              <h2 className="text-lg font-bold">Expense Category Breakdown (This Month)</h2>
              <CategoryBreakdownChart data={stats.categoryTotals} currency={currency} />
            </div>
            <div className="pb-card p-6">
              <h2 className="text-lg font-bold">Monthly Spend vs Budget (6 Months)</h2>
              <MonthlyComparisonChart data={stats.monthBuckets} currency={currency} />
            </div>
          </div>

          {/* Operational Widgets */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Recent Transactions */}
            <div className="pb-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Recent Transactions</h2>
                <Link to="/app/expenses" className="text-xs font-semibold text-brand-700 hover:underline">
                  View all
                </Link>
              </div>
              {data.expenses.length === 0 ? (
                <EmptyState
                  icon={Wallet}
                  title="No expenses yet"
                  description="Record your first expense or scan a receipt."
                />
              ) : (
                <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {data.expenses.slice(0, 5).map((exp) => (
                    <li key={exp.id} className="flex items-center justify-between py-2.5">
                      <div className="min-w-0 pr-3">
                        <div className="truncate font-medium">{exp.description}</div>
                        <div className="text-xs text-slate-500">
                          {exp.date} • {exp.category} • {exp.memberLabel}
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold">{formatMoney(exp.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Upcoming Bills & Active Goals */}
            <div className="pb-card p-6 space-y-5">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-bold">
                    <CalendarClock className="h-4 w-4 text-brand-600" />
                    Upcoming Recurring Bills
                  </h2>
                  <Link to="/app/expenses" className="text-xs font-semibold text-brand-700 hover:underline">
                    Manage
                  </Link>
                </div>
                {stats.upcomingBills.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">
                    Mark rent, electricity, or EMI as recurring in Expenses to see upcoming due dates.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {stats.upcomingBills.map((bill) => (
                      <li
                        key={bill.id}
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950"
                      >
                        <div>
                          <div className="font-medium">{bill.description}</div>
                          <div className="text-xs text-slate-500">Due {bill.nextDueDate}</div>
                        </div>
                        <span className="font-semibold">{formatMoney(bill.amount, currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">Active Savings Goals</h2>
                  <Link to="/app/expenses" className="text-xs font-semibold text-brand-700 hover:underline">
                    Update
                  </Link>
                </div>
                {data.goals.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No active goals yet.</p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {data.goals.slice(0, 3).map((g) => {
                      const pct = Math.min(100, Math.round((g.savedAmount / g.targetAmount) * 100));
                      return (
                        <div key={g.id} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium">
                            <span>{g.title}</span>
                            <span>
                              {formatMoney(g.savedAmount, currency)} / {formatMoney(g.targetAmount, currency)}
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <div
                              className="h-full bg-brand-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Grocery, Wishlist & Suggestions */}
            <div className="pb-card p-6 space-y-5">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-bold">
                    <ShoppingBasket className="h-4 w-4 text-brand-600" />
                    Grocery & Wishlist
                  </h2>
                  <Link to="/app/grocery" className="text-xs font-semibold text-brand-700 hover:underline">
                    Open list
                  </Link>
                </div>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  {stats.activeListItems.length} items in active list (
                  {stats.activeListItems.filter((i) => i.purchased).length} purchased).
                </p>
                <div className="mt-2 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                  <Heart className="h-4 w-4 text-rose-500" />
                  <span>
                    {data.wishlist.length} watched products •{' '}
                    {data.wishlist.filter((w) => w.currentPrice <= w.targetPrice).length} at target price
                  </span>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <h2 className="flex items-center gap-2 text-base font-bold">
                  <Lightbulb className="h-4 w-4 text-amber-500" />
                  Personalized Suggestions
                </h2>
                <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {stats.suggestions.map((s, idx) => (
                    <li key={idx} className="rounded-xl bg-brand-50/70 p-2.5 dark:bg-brand-950/40">
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
};
