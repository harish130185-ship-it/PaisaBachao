import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Lightbulb,
  MessageSquareText,
  Plus,
  ReceiptIndianRupee,
  Scale,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { DashboardSkeleton } from '@/components/common/Skeleton';
import { EmptyState } from '@/components/common/EmptyState';
import { QuickExpenseSheet } from '@/components/expenses/QuickExpenseSheet';
import { EasyModeHome } from '@/components/dashboard/EasyModeHome';
import { useData } from '@/context/DataContext';
import { generateBachatDostInsights } from '@/lib/bachatDost';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import { computeMonthlyFinancialSummary } from '@/lib/finance';
import {
  currentMonthPrefix,
  formatIndianDate,
  formatMoneyClean,
  formatMonthHeading,
  todayIso,
} from '@/lib/format';
import {
  getCategoryLabel,
  getPaymentMethodLabel,
  getTimeGreeting,
  t,
} from '@/lib/i18n';

function shiftMonthPrefix(monthPrefix: string, delta: number): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = (Number(mStr) || 1) - 1;
  const shifted = new Date(year, month + delta, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

export const DashboardPage: React.FC = () => {
  const { data, loading, cloudLoadError, retryCloudLoad, updateProfile } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);
  const hideAmounts = Boolean(data.profile.hideAmounts);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthPrefix(tz));
  const [sheetMode, setSheetMode] = useState<'expense' | 'income' | 'nl' | null>(null);
  const [tipIndex, setTipIndex] = useState(0);

  const summary = useMemo(
    () =>
      computeMonthlyFinancialSummary({
        monthPrefix: selectedMonth,
        expenses: data.expenses,
        incomes: data.incomes,
        goals: data.goals,
        profile: data.profile,
        today,
      }),
    [data.expenses, data.incomes, data.goals, data.profile, selectedMonth, today],
  );

  const recentTransactions = useMemo(
    () =>
      data.expenses
        .filter((e) => e.date.startsWith(selectedMonth))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5),
    [data.expenses, selectedMonth],
  );

  const insights = useMemo(
    () => generateBachatDostInsights(data, lang, today),
    [data, lang, today],
  );
  const currentInsight = insights.length > 0 ? insights[tipIndex % insights.length] : null;

  const activeGoal = useMemo(
    () => data.goals.find((g) => g.status === 'active') ?? data.goals[0] ?? null,
    [data.goals],
  );

  const upcomingReminder = useMemo(() => {
    return (
      data.billReminders
        .filter((b) => !b.isPaid && b.dueDate >= today)
        .filter((b) => {
          const diff = Math.ceil(
            (new Date(`${b.dueDate}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) /
              (1000 * 60 * 60 * 24),
          );
          return diff <= b.reminderDaysBefore;
        })
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null
    );
  }, [data.billReminders, today]);

  const greeting = getTimeGreeting(lang, data.profile.name, tz);
  const masked = '₹ •••••';

  const handleDismissInsight = (id: string) => {
    const prev = data.profile.dismissedInsights ?? [];
    if (!prev.includes(id)) {
      void updateProfile({ dismissedInsights: [...prev, id] });
    }
  };

  return (
    <AppShell>
      {loading ? (
        <DashboardSkeleton />
      ) : data.profile.easyMode ? (
        <>
          <EasyModeHome
            name={data.profile.name}
            lang={lang}
            currency={currency}
            timezone={tz}
            hideAmounts={hideAmounts}
            summary={summary}
            onToggleHide={() => void updateProfile({ hideAmounts: !hideAmounts })}
            onExitEasyMode={() => void updateProfile({ easyMode: false })}
            onOpenAddExpense={() => setSheetMode('expense')}
          />
          <QuickExpenseSheet
            open={sheetMode !== null}
            initialMode={sheetMode ?? 'expense'}
            onClose={() => setSheetMode(null)}
          />
        </>
      ) : (
        <div className="space-y-5">
          {/* Friendly Greeting Header + Hide/Show Amounts */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="pb-heading-screen truncate">{greeting.title}</h1>
              <p className="text-sm text-[var(--pb-text-secondary)]">{greeting.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => void updateProfile({ hideAmounts: !hideAmounts })}
              aria-label={hideAmounts ? t(lang, 'showAmounts') : t(lang, 'hideAmounts')}
              className="pb-btn-secondary min-h-[48px] px-3.5 text-xs sm:text-sm"
            >
              {hideAmounts ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              <span>{hideAmounts ? t(lang, 'showAmounts') : t(lang, 'hideAmounts')}</span>
            </button>
          </div>

          {/* Primary Budget Card */}
          <section aria-label="Monthly Budget Overview" className="pb-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[var(--pb-text-secondary)]">
                {formatMonthHeading(selectedMonth, lang === 'hi' ? 'hi-IN' : 'en-IN')}
              </div>

              <div className="flex items-center gap-0.5 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthPrefix(m, -1))}
                  aria-label="Previous month"
                  className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[var(--pb-surface)]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="relative flex min-h-[44px] items-center justify-center rounded-lg px-2.5 hover:bg-[var(--pb-surface)]">
                  <span className="pointer-events-none whitespace-nowrap text-sm font-bold text-[var(--pb-text-primary)]">
                    {formatMonthHeading(selectedMonth, lang === 'hi' ? 'hi-IN' : 'en-IN')}
                  </span>
                  <input
                    type="month"
                    aria-label={t(lang, 'monthSelector')}
                    value={selectedMonth}
                    onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthPrefix(m, 1))}
                  aria-label="Next month"
                  className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[var(--pb-surface)]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {summary.budgetSource === 'unavailable' ? (
              <div className="space-y-1">
                <div className="pb-amount-hero">
                  {hideAmounts ? masked : formatMoneyClean(summary.netExpenses, currency)}
                </div>
                <p className="text-sm text-[var(--pb-text-secondary)]">
                  {t(lang, 'totalExpenses')} • Historical monthly budget was not recorded for{' '}
                  {formatMonthHeading(selectedMonth)}.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <div
                    className={`pb-amount-hero ${
                      summary.remainingBudget < 0
                        ? 'text-[#C2413B]'
                        : 'text-[#087F5B] dark:text-emerald-300'
                    }`}
                  >
                    {hideAmounts
                      ? masked
                      : formatMoneyClean(Math.abs(summary.remainingBudget), currency)}
                  </div>
                  <div className="text-sm font-bold text-[var(--pb-text-primary)]">
                    {summary.remainingBudget < 0
                      ? t(lang, 'overBudgetLabel')
                      : t(lang, 'remainingBudget')}
                  </div>
                  <p className="text-sm text-[var(--pb-text-secondary)]">
                    {hideAmounts
                      ? '••••'
                      : lang === 'hi'
                        ? `${formatMoneyClean(summary.budgetAmount, currency)} में से ${formatMoneyClean(summary.netExpenses, currency)} खर्च`
                        : lang === 'hg'
                          ? `${formatMoneyClean(summary.budgetAmount, currency)} mein se ${formatMoneyClean(summary.netExpenses, currency)} kharch`
                          : `${formatMoneyClean(summary.netExpenses, currency)} spent out of ${formatMoneyClean(summary.budgetAmount, currency)}`}
                  </p>
                </div>

                {/* Accessible Progress Bar */}
                <div
                  role="progressbar"
                  aria-label="Budget used percentage"
                  aria-valuenow={summary.budgetUsedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-3 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      summary.remainingBudget < 0
                        ? 'bg-[#C2413B]'
                        : summary.budgetUsedPct >= 85
                          ? 'bg-[#B45309]'
                          : 'bg-[#087F5B]'
                    }`}
                    style={{ width: `${summary.budgetUsedPct}%` }}
                  />
                </div>

                {/* 3 Key Guidance Pills: Budget Remaining | Days Left | Suggested Daily Spend */}
                <div className="grid grid-cols-3 gap-2.5 pt-1 text-center sm:text-left">
                  <div className="pb-surface-muted p-3">
                    <div className="text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {summary.remainingBudget < 0
                        ? t(lang, 'overBudgetLabel')
                        : t(lang, 'remainingBudget')}
                    </div>
                    <div className="mt-0.5 text-sm sm:text-base font-extrabold tabular-nums">
                      {hideAmounts
                        ? masked
                        : formatMoneyClean(Math.abs(summary.remainingBudget), currency)}
                    </div>
                  </div>

                  <div className="pb-surface-muted p-3">
                    <div className="text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {t(lang, 'daysRemaining')}
                    </div>
                    <div className="mt-0.5 text-sm sm:text-base font-extrabold tabular-nums">
                      {summary.monthState === 'past'
                        ? t(lang, 'monthEndedNote')
                        : lang === 'hi'
                          ? `${summary.daysRemaining} दिन`
                          : lang === 'hg'
                            ? `${summary.daysRemaining} din`
                            : `${summary.daysRemaining} ${summary.daysRemaining === 1 ? 'day' : 'days'}`}
                    </div>
                  </div>

                  <div className="pb-surface-muted p-3">
                    <div className="text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {t(lang, 'dailyBudgetLimit')}
                    </div>
                    <div className="mt-0.5 text-xs sm:text-base font-extrabold tabular-nums text-[#065F46] dark:text-emerald-300 whitespace-nowrap">
                      {summary.monthState === 'past' || summary.suggestedDailyLimit === null
                        ? '—'
                        : hideAmounts
                          ? masked
                          : `${formatMoneyClean(summary.suggestedDailyLimit, currency)}/${lang === 'hi' ? 'दिन' : lang === 'hg' ? 'din' : 'day'}`}
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* 4 Large Quick Actions */}
          <section aria-label="Quick Actions" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setSheetMode('expense')}
              className="flex min-h-[84px] flex-col items-start justify-between rounded-2xl bg-[#087F5B] p-4 text-left text-white shadow-sm hover:bg-[#065F46]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
                <Plus className="h-5 w-5" />
              </span>
              <span className="mt-2 text-sm font-bold leading-tight">
                {t(lang, 'addExpenseAction')}
              </span>
            </button>

            <Link
              to="/app/compare"
              className="pb-card flex min-h-[84px] flex-col items-start justify-between p-4 hover:bg-[var(--pb-surface-muted)]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950 dark:text-emerald-300">
                <Scale className="h-5 w-5" />
              </span>
              <span className="mt-2 text-sm font-bold leading-tight">
                {t(lang, 'compareGroceryAction')}
              </span>
            </Link>

            <Link
              to="/app/scanner"
              className="pb-card flex min-h-[84px] flex-col items-start justify-between p-4 hover:bg-[var(--pb-surface-muted)]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-300">
                <Camera className="h-5 w-5" />
              </span>
              <span className="mt-2 text-sm font-bold leading-tight">
                {t(lang, 'scanBillShortcut')}
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setSheetMode('income')}
              className="pb-card flex min-h-[84px] flex-col items-start justify-between p-4 text-left hover:bg-[var(--pb-surface-muted)]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950 dark:text-emerald-300">
                <TrendingUp className="h-5 w-5" />
              </span>
              <span className="mt-2 text-sm font-bold leading-tight">
                {t(lang, 'addIncomeAction')}
              </span>
            </button>
          </section>

          {/* 1-Tap Natural Language Quick Entry Prompt */}
          <button
            type="button"
            onClick={() => setSheetMode('nl')}
            className="pb-card flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--pb-surface-muted)]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950 dark:text-emerald-300">
                <MessageSquareText className="h-5 w-5" />
              </span>
              <span className="truncate text-sm font-medium text-[var(--pb-text-secondary)]">
                {lang === 'hi'
                  ? 'बोलें या लिखें: "आज पेट्रोल 500 खर्च किए"'
                  : lang === 'hg'
                    ? 'Type ya bolein: "Aaj petrol mein 500 kharch kiye"'
                    : 'Quick type or speak: "Petrol 500 UPI" or "Milk 60 & Sabji 120"'}
              </span>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#087F5B]" />
          </button>

          {/* Upcoming Due Bill Reminder (only when actually due soon) */}
          {upcomingReminder ? (
            <Link
              to="/app/bills"
              className="pb-card flex items-center justify-between gap-3 border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/30"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CalendarClock className="h-5 w-5 shrink-0 text-[#B45309]" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">
                    {upcomingReminder.title} • {formatMoneyClean(upcomingReminder.amount, currency)}
                  </div>
                  <div className="text-xs text-[var(--pb-text-secondary)]">
                    Due {formatIndianDate(upcomingReminder.dueDate, tz)}
                  </div>
                </div>
              </div>
              <span className="shrink-0 text-xs font-bold text-[#B45309]">Pay / Mark Paid →</span>
            </Link>
          ) : null}

          {/* Smart Saving Card (1 Bachat Dost insight at a time) */}
          {currentInsight ? (
            <section
              aria-label="Bachat Dost Smart Saving Tip"
              className="pb-card p-5 space-y-3 border-l-4 border-l-[#087F5B]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#087F5B] dark:text-emerald-300">
                  <Lightbulb className="h-4 w-4" />
                  <span>{t(lang, 'bachatDostTitle')}</span>
                </div>
                <div className="flex items-center gap-1">
                  {insights.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setTipIndex((i) => i + 1)}
                      className="rounded-lg px-2 py-1 text-xs font-bold text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                    >
                      Next tip ({(tipIndex % insights.length) + 1}/{insights.length})
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleDismissInsight(currentInsight.id)}
                    aria-label="Dismiss tip"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div>
                <h2 className="text-base font-bold">{currentInsight.title}</h2>
                <p className="mt-1 text-sm text-[var(--pb-text-primary)]">{currentInsight.message}</p>
                <p className="mt-1 text-xs text-[var(--pb-text-secondary)]">
                  Source: {currentInsight.calculationSource}
                </p>
              </div>

              <div>
                <Link
                  to={currentInsight.actionTo}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#087F5B] hover:underline dark:text-emerald-300"
                >
                  {currentInsight.actionLabel} <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </section>
          ) : null}

          {/* Recent Transactions (latest 3-5) */}
          <section className="pb-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="pb-heading-section flex items-center gap-2">
                <ReceiptIndianRupee className="h-5 w-5 text-[#087F5B]" />
                {t(lang, 'recentExpenses')}
              </h2>
              <Link
                to="/app/expenses"
                className="inline-flex min-h-[44px] items-center text-sm font-bold text-[#087F5B] hover:underline dark:text-emerald-300"
              >
                {t(lang, 'viewAll')}
              </Link>
            </div>

            {recentTransactions.length === 0 ? (
              cloudLoadError && data.expenses.length === 0 ? (
                <EmptyState
                  icon={ReceiptIndianRupee}
                  title="Unable to load your cloud expenses"
                  description={cloudLoadError}
                  action={
                    <button
                      type="button"
                      onClick={() => void retryCloudLoad()}
                      className="pb-btn-secondary text-sm"
                    >
                      {t(lang, 'retry')}
                    </button>
                  }
                />
              ) : (
                <EmptyState
                  icon={ReceiptIndianRupee}
                  title={t(lang, 'noExpensesTitle')}
                  description={t(lang, 'noExpensesDesc')}
                  action={
                    <button
                      type="button"
                      onClick={() => setSheetMode('expense')}
                      className="pb-btn-primary text-sm"
                    >
                      <Plus className="h-4 w-4" />
                      {t(lang, 'addExpenseAction')}
                    </button>
                  }
                />
              )
            ) : (
              <ul className="divide-y divide-[var(--pb-border)]">
                {recentTransactions.map((exp) => {
                  const Icon = getCategoryIcon(exp.category);
                  const isRefund = exp.transactionType === 'refund';
                  return (
                    <li key={exp.id} className="flex items-center justify-between gap-3 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${getCategoryAccentClass(exp.category)}`}
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-bold text-sm sm:text-base">
                            {exp.description}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--pb-text-secondary)]">
                            <span>{getCategoryLabel(exp.category, lang)}</span>
                            <span>•</span>
                            <span>{formatIndianDate(exp.date, tz)}</span>
                            {exp.paymentMethod && exp.paymentMethod !== 'other' ? (
                              <>
                                <span>•</span>
                                <span className="rounded bg-[var(--pb-surface-muted)] px-1.5 py-0.5 font-semibold">
                                  {getPaymentMethodLabel(exp.paymentMethod, lang)}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`shrink-0 text-base font-extrabold tabular-nums ${
                          isRefund ? 'text-[#087F5B]' : 'text-[var(--pb-text-primary)]'
                        }`}
                      >
                        {hideAmounts
                          ? masked
                          : `${isRefund ? '+' : ''}${formatMoneyClean(exp.amount, currency)}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Most Relevant Active Saving Goal */}
          <section className="pb-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="pb-heading-section flex items-center gap-2">
                <Target className="h-5 w-5 text-[#087F5B]" />
                {t(lang, 'activeSavingGoal')}
              </h2>
              <Link
                to="/app/goals"
                className="inline-flex min-h-[44px] items-center text-sm font-bold text-[#087F5B] hover:underline dark:text-emerald-300"
              >
                {activeGoal ? 'Manage Goals' : 'Create Goal'}
              </Link>
            </div>

            {activeGoal ? (
              (() => {
                const pct = Math.min(
                  100,
                  Math.round((activeGoal.savedAmount / Math.max(1, activeGoal.targetAmount)) * 100),
                );
                const rem = Math.max(0, activeGoal.targetAmount - activeGoal.savedAmount);
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-base">{activeGoal.title}</span>
                      <span className="rounded-lg bg-[#E8F8F0] px-2.5 py-1 text-xs font-extrabold text-[#065F46] dark:bg-emerald-950 dark:text-emerald-300">
                        {pct}% completed
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]">
                      <div className="h-full rounded-full bg-[#087F5B]" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-xs sm:text-sm text-[var(--pb-text-secondary)]">
                      <span>
                        {hideAmounts
                          ? '••••'
                          : `${formatMoneyClean(activeGoal.savedAmount, currency)} saved out of ${formatMoneyClean(activeGoal.targetAmount, currency)}`}
                      </span>
                      <span className="font-semibold">
                        {hideAmounts ? '' : `${formatMoneyClean(rem, currency)} remaining`}
                      </span>
                    </div>
                  </div>
                );
              })()
            ) : (
              <p className="text-sm text-[var(--pb-text-secondary)]">
                Set a saving goal (New Mobile, Emergency Fund, Family Trip) and track contributions without mixing them into your monthly expenses.
              </p>
            )}
          </section>
        </div>
      )}

      <QuickExpenseSheet
        open={sheetMode !== null}
        initialMode={sheetMode ?? 'expense'}
        onClose={() => setSheetMode(null)}
      />
    </AppShell>
  );
};
