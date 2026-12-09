import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  Camera,
  ChevronLeft,
  ChevronRight,
  Plus,
  ReceiptIndianRupee,
  ShoppingBasket,
  X,
} from 'lucide-react';
import { optimizeSmartBasket } from '@shared/smartBasket';
import { AppShell } from '@/components/layout/AppShell';
import { DashboardSkeleton } from '@/components/common/Skeleton';
import { EmptyState } from '@/components/common/EmptyState';
import { QuickExpenseForm } from '@/components/expenses/QuickExpenseForm';
import { CategoryBreakdownChart, MonthlyComparisonChart } from '@/components/charts/SpendingCharts';
import { useData } from '@/context/DataContext';
import { currentMonthPrefix, formatMoney, formatMoneyClean, todayIso } from '@/lib/format';
import { t } from '@/lib/i18n';

function shiftMonthPrefix(monthPrefix: string, delta: number): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = (Number(mStr) || 1) - 1;
  const shifted = new Date(year, month + delta, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

export const DashboardPage: React.FC = () => {
  const { data, loading } = useData();

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const today = todayIso();

  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthPrefix());
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  const stats = useMemo(() => {
    const monthlyExpenses = data.expenses
      .filter((e) => e.date.startsWith(selectedMonth))
      .sort((a, b) => b.date.localeCompare(a.date));
    const totalExpenses = monthlyExpenses.reduce((s, e) => s + e.amount, 0);

    const recordedMonthlyIncomes = data.incomes
      .filter((i) => i.frequency === 'monthly' || i.receivedDate.startsWith(selectedMonth))
      .reduce((s, i) => s + i.amount, 0);
    const effectiveIncome =
      recordedMonthlyIncomes > 0 ? recordedMonthlyIncomes : data.profile.monthlyIncome;

    const monthlyBudget = data.profile.monthlyBudget;
    const remainingBudget = monthlyBudget - totalExpenses;
    const budgetUsedPct =
      monthlyBudget > 0 ? Math.min(100, Math.round((totalExpenses / monthlyBudget) * 100)) : 0;

    // Only compute recorded savings when real income or real goal savings > 0 exist (no fake ₹0)
    const actualIncomeSavings =
      effectiveIncome !== null ? effectiveIncome - totalExpenses : null;
    const totalGoalSaved = data.goals.reduce((s, g) => s + g.savedAmount, 0);
    const hasRealSavingsData = effectiveIncome !== null || totalGoalSaved > 0;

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

    const monthBuckets: Array<{ month: string; spent: number; budget: number }> = [];
    const [selY, selM] = selectedMonth.split('-').map(Number);
    const anchor = new Date(selY || new Date().getFullYear(), (selM || 1) - 1, 1);
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(anchor.getFullYear(), anchor.getMonth() - offset, 1);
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

    return {
      monthlyExpenses,
      effectiveIncome,
      monthlyBudget,
      totalExpenses,
      remainingBudget,
      budgetUsedPct,
      actualIncomeSavings,
      totalGoalSaved,
      hasRealSavingsData,
      basket,
      categoryTotals,
      monthBuckets,
      upcomingBills,
      activeItemsCount: activeItems.length,
    };
  }, [data, selectedMonth, today]);

  return (
    <AppShell>
      {loading ? (
        <DashboardSkeleton />
      ) : (
        <div className="space-y-5">
          {/* Compact Monthly Summary Card (Kharcha, Budget Baki, Month Selector) */}
          <section
            aria-label="Monthly Summary"
            className="pb-card p-4 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {data.profile.name}
                </div>
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  {lang === 'hi'
                    ? 'मासिक सारांश'
                    : lang === 'hg'
                      ? 'Mahine ka Hisab'
                      : 'Monthly Summary'}
                </h1>
              </div>

              {/* Month Selector */}
              <div className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthPrefix(m, -1))}
                  aria-label="Previous month"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <input
                  type="month"
                  aria-label={t(lang, 'monthSelector')}
                  value={selectedMonth}
                  onChange={(e) => {
                    if (e.target.value) setSelectedMonth(e.target.value);
                  }}
                  className="min-h-[44px] max-w-[142px] bg-transparent px-1 text-center text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthPrefix(m, 1))}
                  aria-label="Next month"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Key 2 Numbers: Kharcha & Budget Baki */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#f5f8f6] p-3.5 sm:p-4 dark:bg-slate-950">
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t(lang, 'totalExpenses')}
                </div>
                <div className="mt-1 text-xl sm:text-3xl font-extrabold tabular-nums text-slate-900 dark:text-white break-words">
                  {formatMoneyClean(stats.totalExpenses, currency)}
                </div>
              </div>

              <div className="min-w-0 border-l border-slate-200 pl-3 sm:pl-4 dark:border-slate-800">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {stats.remainingBudget < 0
                    ? t(lang, 'overBudgetLabel')
                    : t(lang, 'remainingBudget')}
                </div>
                <div
                  className={`mt-1 text-xl sm:text-3xl font-extrabold tabular-nums break-words ${
                    stats.remainingBudget < 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-brand-600 dark:text-brand-400'
                  }`}
                >
                  {formatMoneyClean(
                    stats.remainingBudget < 0
                      ? Math.abs(stats.remainingBudget)
                      : stats.remainingBudget,
                    currency,
                  )}
                </div>
              </div>
            </div>

            {/* Budget Bar + Optional Real Savings (only when real income/goals exist) */}
            <div className="space-y-2">
              <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${
                    stats.remainingBudget < 0 ? 'bg-red-500' : 'bg-brand-600'
                  }`}
                  style={{ width: `${stats.budgetUsedPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  {t(lang, 'monthlyBudget')}:{' '}
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {formatMoneyClean(stats.monthlyBudget, currency)}
                  </strong>
                </span>

                <Link
                  to="/app/expenses"
                  className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 hover:underline dark:text-brand-300"
                >
                  {lang === 'hi' ? 'बजट बदलें' : lang === 'hg' ? 'Budget badlein' : 'Edit budget'}
                </Link>
              </div>

              {stats.hasRealSavingsData ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2 text-xs dark:border-brand-900 dark:bg-brand-950/30">
                  <span className="font-semibold text-brand-900 dark:text-brand-200">
                    {t(lang, 'actualSavings')}
                  </span>
                  <span className="font-bold tabular-nums text-brand-700 dark:text-brand-300">
                    {stats.actualIncomeSavings !== null
                      ? formatMoney(stats.actualIncomeSavings, currency)
                      : formatMoney(stats.totalGoalSaved, currency)}
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          {/* 2 Main Primary Actions: "Kharcha Add Karein" & "Grocery Compare Karein" */}
          <section aria-label="Main Actions" className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setQuickAddOpen((v) => !v)}
              className="flex min-h-[72px] items-center justify-between gap-3 rounded-2xl bg-brand-600 px-5 py-4 text-left text-white shadow-sm transition-colors hover:bg-brand-700"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <Plus className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="text-base font-bold leading-snug">
                    {t(lang, 'addExpenseAction')}
                  </div>
                  <div className="text-xs text-brand-100 leading-snug">
                    {t(lang, 'addExpenseSub')}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0 opacity-90" />
            </button>

            <Link
              to="/app/grocery"
              className="flex min-h-[72px] items-center justify-between gap-3 rounded-2xl border-2 border-brand-200 bg-white px-5 py-4 text-left text-slate-900 shadow-sm transition-colors hover:border-brand-500 hover:bg-brand-50/40 dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:hover:border-brand-600"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                  <ShoppingBasket className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="text-base font-bold leading-snug">
                    {t(lang, 'compareGroceryAction')}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                    {t(lang, 'compareGrocerySub')}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0 text-brand-600" />
            </Link>
          </section>

          {/* Inline Quick Add Drawer when "Kharcha Add Karein" is tapped */}
          {quickAddOpen ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {t(lang, 'quickAddTitle')}
                </span>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  aria-label="Close quick add"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <QuickExpenseForm compactHeader autoFocusAmount />
            </div>
          ) : null}

          {/* Secondary Shortcut Row (Bill Scan + Optional Real Basket Estimate) */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/app/scanner"
              className="pb-btn-secondary min-h-[44px] text-xs sm:text-sm"
            >
              <Camera className="h-4 w-4 text-brand-600" />
              <span>{t(lang, 'scanBillShortcut')}</span>
            </Link>

            {stats.basket.status === 'ok' && stats.basket.recommendedBasket ? (
              <Link
                to="/app/compare"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-brand-800 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-200"
              >
                <span>
                  {t(lang, 'lowestFinalBill')}:{' '}
                  <strong className="tabular-nums">
                    {formatMoney(stats.basket.recommendedBasket.totalPayable, currency)}
                  </strong>
                </span>
                {stats.basket.estimatedSavingsVsWorstSingleStore > 0 ? (
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-brand-700 dark:bg-slate-900 dark:text-brand-300">
                    Save {formatMoney(stats.basket.estimatedSavingsVsWorstSingleStore, currency)}
                  </span>
                ) : null}
              </Link>
            ) : null}
          </div>

          {/* Recent Expenses for Selected Month */}
          <section className="pb-card p-4 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <ReceiptIndianRupee className="h-4 w-4 text-brand-600" />
                {t(lang, 'recentExpenses')}
              </h2>
              <Link
                to="/app/expenses"
                className="inline-flex min-h-[44px] items-center text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
              >
                {t(lang, 'viewAll')}
              </Link>
            </div>

            {stats.monthlyExpenses.length === 0 ? (
              <EmptyState
                icon={ReceiptIndianRupee}
                title={t(lang, 'noExpensesTitle')}
                description={t(lang, 'noExpensesDesc')}
              />
            ) : (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {stats.monthlyExpenses.slice(0, 5).map((exp) => (
                  <li key={exp.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-white">
                        {exp.description}
                      </div>
                      <div className="text-xs text-slate-500">
                        {exp.category} • {exp.date}
                      </div>
                    </div>
                    <span className="shrink-0 font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatMoney(exp.amount, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Optional Upcoming Bills & Goals — only shown if user actually added them */}
          {stats.upcomingBills.length > 0 || data.goals.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {stats.upcomingBills.length > 0 ? (
                <section className="pb-card p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-base font-bold">
                      <CalendarClock className="h-4 w-4 text-brand-600" />
                      Upcoming Bills
                    </h2>
                    <Link
                      to="/app/expenses"
                      className="inline-flex min-h-[44px] items-center text-xs font-semibold text-brand-700 hover:underline"
                    >
                      Manage
                    </Link>
                  </div>
                  <ul className="space-y-2 text-sm">
                    {stats.upcomingBills.map((bill) => (
                      <li
                        key={bill.id}
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-950"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate font-medium">{bill.description}</div>
                          <div className="text-xs text-slate-500">Due {bill.nextDueDate}</div>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatMoney(bill.amount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {data.goals.length > 0 ? (
                <section className="pb-card p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold">Active Savings Goals</h2>
                    <Link
                      to="/app/expenses"
                      className="inline-flex min-h-[44px] items-center text-xs font-semibold text-brand-700 hover:underline"
                    >
                      Update
                    </Link>
                  </div>
                  <div className="space-y-3">
                    {data.goals.slice(0, 3).map((g) => {
                      const pct = Math.min(
                        100,
                        Math.round((g.savedAmount / Math.max(1, g.targetAmount)) * 100),
                      );
                      return (
                        <div key={g.id} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium">
                            <span className="truncate pr-2">{g.title}</span>
                            <span className="shrink-0 tabular-nums">
                              {formatMoney(g.savedAmount, currency)} /{' '}
                              {formatMoney(g.targetAmount, currency)}
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <div className="h-full bg-brand-600" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          {/* Charts — only shown once expenses exist */}
          {stats.monthlyExpenses.length > 0 ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="pb-card p-4 sm:p-6">
                <h2 className="text-base font-bold mb-2">Category Breakdown</h2>
                <CategoryBreakdownChart data={stats.categoryTotals} currency={currency} />
              </div>
              <div className="pb-card p-4 sm:p-6">
                <h2 className="text-base font-bold mb-2">Spend vs Budget (6 Months)</h2>
                <MonthlyComparisonChart data={stats.monthBuckets} currency={currency} />
              </div>
            </div>
          ) : null}
        </div>
      )}
    </AppShell>
  );
};
