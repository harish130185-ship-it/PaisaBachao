import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CalendarClock,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Inbox,
  Lightbulb,
  Mic,
  Plus,
  ReceiptIndianRupee,
  Scale,
  Search,
  SlidersHorizontal,
  Target,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { DashboardSkeleton } from '@/components/common/Skeleton';
import { EmptyState } from '@/components/common/EmptyState';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { QuickExpenseSheet } from '@/components/expenses/QuickExpenseSheet';
import { CategoryPickerSheet } from '@/components/expenses/CategoryPickerSheet';
import { VoiceEntrySheet } from '@/components/voice/VoiceEntrySheet';
import { EasyModeHome } from '@/components/dashboard/EasyModeHome';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { generateBachatDostInsights } from '@/lib/bachatDost';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import {
  buildQuickAddCategories,
  computeTotalAvailableBalance,
  DASHBOARD_SECTION_TOGGLES,
  resolveDashboardSections,
} from '@/lib/dashboardPrefs';
import { computeMonthlyFinancialSummary, fromPaise, toPaise } from '@/lib/finance';
import { loadReviewDrafts } from '@/lib/reviewTransactionsStore';
import {
  compareExpensesLatestFirst,
  currentMonthPrefix,
  formatIndianDate,
  formatMoneyClean,
  formatMonthHeading,
  formatShortMonthHeading,
  todayIso,
} from '@/lib/format';
import {
  getCategoryLabel,
  getTimeGreeting,
  t,
} from '@/lib/i18n';
import {
  DEFAULT_CATEGORIES,
  type DashboardSectionPrefs,
} from '@/types/domain';

function shiftMonthPrefix(monthPrefix: string, delta: number): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = (Number(mStr) || 1) - 1;
  const shifted = new Date(Date.UTC(year, month + delta, 15));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const DashboardPage: React.FC = () => {
  const { user, isGuest } = useAuth();
  const { brand } = useBranding();
  const { data, loading, cloudLoadError, retryCloudLoad, updateProfile, addCategory, pushToast } =
    useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);
  const hideAmounts = Boolean(data.profile.hideAmounts);

  const sections: Required<DashboardSectionPrefs> = resolveDashboardSections(
    data.profile.dashboardSections,
    data.profile.simpleMode,
  );

  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthPrefix(tz));
  const [accountScope, setAccountScope] = useState<'all' | 'personal' | 'family'>('all');
  const [sheetMode, setSheetMode] = useState<'expense' | 'income' | 'nl' | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [addCatOpen, setAddCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatLimit, setNewCatLimit] = useState('');
  const [newCatError, setNewCatError] = useState('');
  const [newCatSaving, setNewCatSaving] = useState(false);
  const addCatDialogRef = useRef<HTMLDivElement | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [allCatsOpen, setAllCatsOpen] = useState(false);

  const { maxHeightPx: addCatMaxHeightPx, backdropStyle: addCatBackdropStyle } =
    useAccessibleDialog({
      open: addCatOpen,
      dialogRef: addCatDialogRef,
      onClose: () => {
        if (!newCatSaving) {
          setAddCatOpen(false);
          setNewCatError('');
        }
      },
    });
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  const scopeId = user?.id ?? (isGuest ? 'guest' : 'guest');

  useEffect(() => {
    const refresh = () => setPendingApprovals(loadReviewDrafts(scopeId).length);
    refresh();
    window.addEventListener('paisabachao-review-drafts-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('paisabachao-review-drafts-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [scopeId]);

  const scopedExpenses = useMemo(() => {
    if (accountScope === 'personal') return data.expenses.filter((e) => e.visibility === 'private');
    if (accountScope === 'family') return data.expenses.filter((e) => e.visibility === 'family');
    return data.expenses;
  }, [data.expenses, accountScope]);

  const summary = useMemo(
    () =>
      computeMonthlyFinancialSummary({
        monthPrefix: selectedMonth,
        expenses: scopedExpenses,
        incomes: data.incomes,
        goals: data.goals,
        profile: data.profile,
        today,
      }),
    [scopedExpenses, data.incomes, data.goals, data.profile, selectedMonth, today],
  );

  // Overall available balance across ALL dates (independent of selectedMonth)
  const totalAvailableBalance = useMemo(
    () =>
      computeTotalAvailableBalance({
        accounts: data.accounts,
        expenses: scopedExpenses,
        incomes: data.incomes,
        udharEntries: data.udharEntries,
      }),
    [data.accounts, data.incomes, data.udharEntries, scopedExpenses],
  );

  const monthSavings = fromPaise(toPaise(summary.totalIncome) - toPaise(summary.netExpenses));

  const allCategoryNames = useMemo(
    () =>
      data.categories.length > 0
        ? data.categories.map((c) => c.name)
        : DEFAULT_CATEGORIES,
    [data.categories],
  );

  const quickCategories = useMemo(
    () =>
      buildQuickAddCategories({
        favoriteCategories: data.profile.favoriteCategories,
        availableCategories: allCategoryNames,
      }),
    [data.profile.favoriteCategories, allCategoryNames],
  );

  const handleCreateQuickCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newCatSaving) return;
    const clean = newCatName.trim();
    if (!clean) {
      setNewCatError(
        lang === 'hi'
          ? 'कृपया श्रेणी का नाम लिखें।'
          : lang === 'gu'
            ? 'કૃપા કરીને શ્રેણીનું નામ લખો.'
            : 'Please enter a category name.',
      );
      return;
    }
    const exists = data.categories.some((c) => c.name.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setNewCatError(
        lang === 'hi'
          ? 'यह श्रेणी पहले से मौजूद है।'
          : lang === 'gu'
            ? 'આ શ્રેણી પહેલેથી છે.'
            : 'This category already exists.',
      );
      return;
    }

    const parsedLimit =
      newCatLimit.trim() !== '' && Number.isFinite(Number(newCatLimit))
        ? Math.max(0, Number(newCatLimit))
        : null;

    setNewCatError('');
    setNewCatSaving(true);
    try {
      const res = await addCategory(clean, parsedLimit);
      if (!res.ok) {
        setNewCatError(res.error || 'Could not add category.');
        return;
      }
      const prevFavs = data.profile.favoriteCategories ?? [];
      const nextFavs = prevFavs.some((f) => f.toLowerCase() === clean.toLowerCase())
        ? prevFavs
        : [clean, ...prevFavs];
      void updateProfile({ favoriteCategories: nextFavs });
      setNewCatName('');
      setNewCatLimit('');
      setAddCatOpen(false);
      pushToast(
        lang === 'hi'
          ? `"${clean}" श्रेणी जोड़ी गई।`
          : lang === 'gu'
            ? `"${clean}" શ્રેણી ઉમેરાઈ.`
            : `Category "${clean}" added.`,
        'success',
      );
    } finally {
      setNewCatSaving(false);
    }
  };

  const recentTransactions = useMemo(
    () =>
      scopedExpenses
        .filter((e) => e.date.startsWith(selectedMonth))
        .sort((a, b) => compareExpensesLatestFirst(a, b, tz))
        .slice(0, 5),
    [scopedExpenses, selectedMonth, tz],
  );

  const upcomingBills = useMemo(() => {
    return data.billReminders
      .filter((b) => !b.isPaid && b.dueDate >= today)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 3);
  }, [data.billReminders, today]);

  const insights = useMemo(
    () => generateBachatDostInsights(data, lang, today),
    [data, lang, today],
  );
  const currentInsight = insights.length > 0 ? insights[tipIndex % insights.length] : null;

  const activeGoal = useMemo(
    () => data.goals.find((g) => g.status === 'active') ?? data.goals[0] ?? null,
    [data.goals],
  );

  const greeting = getTimeGreeting(lang, data.profile.name, tz);
  const masked = '₹ •••••';
  const localeForMonth = lang === 'hi' ? 'hi-IN' : lang === 'gu' ? 'gu-IN' : 'en-IN';

  const handleToggleSection = (key: keyof DashboardSectionPrefs) => {
    void updateProfile({
      dashboardSections: { ...sections, [key]: !sections[key] },
    });
  };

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
            showSuggestedDailySpend={sections.showSuggestedDailySpend}
            onToggleHide={() => void updateProfile({ hideAmounts: !hideAmounts })}
            onExitEasyMode={() => void updateProfile({ easyMode: false })}
            onOpenAddExpense={() => setSheetMode('expense')}
            onOpenVoiceEntry={() => setVoiceOpen(true)}
          />
          <QuickExpenseSheet
            open={sheetMode !== null}
            initialMode={sheetMode ?? 'expense'}
            onClose={() => setSheetMode(null)}
          />
          <VoiceEntrySheet
        open={voiceOpen}
        autoStartListening
        onClose={() => setVoiceOpen(false)}
      />
        </>
      ) : (
        <div className="space-y-2.5 sm:space-y-3.5">
          {/* 1. Compact Greeting + Customize Home (Simple/Advanced toggle removed) */}
          <div className="flex flex-nowrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold tracking-tight text-[var(--pb-text-primary)] sm:text-xl">
                {greeting.title}
              </h1>
              {brand.welcomeMessage ? (
                <p className="truncate text-[11px] font-medium text-[var(--pb-text-secondary)]">
                  {brand.welcomeMessage}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              aria-label="Customize Home"
              aria-expanded={customizeOpen}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-[var(--pb-surface-muted)]"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>

          {/* 2. Account scope selector + Notification + Hide/Show amounts (single row) */}
          <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2">
            <div
              role="group"
              aria-label="Account scope"
              className="inline-flex min-w-0 shrink items-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-0.5"
            >
              {([
                { id: 'all', label: lang === 'hi' ? 'सभी' : lang === 'gu' ? 'બધા' : 'All', icon: Wallet },
                { id: 'personal', label: lang === 'hi' ? 'निजी' : lang === 'gu' ? 'અંગત' : 'Personal', icon: User },
                { id: 'family', label: lang === 'hi' ? 'परिवार' : lang === 'gu' ? 'પરિવાર' : 'Family', icon: Users },
              ] as const).map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAccountScope(opt.id)}
                    aria-pressed={accountScope === opt.id}
                    className={`inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-bold transition-colors sm:px-2.5 sm:text-xs ${
                      accountScope === opt.id
                        ? 'bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]'
                        : 'text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]'
                    }`}
                  >
                    <Icon className="hidden h-3.5 w-3.5 shrink-0 min-[390px]:inline" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <Link
                to="/app/expenses?tab=review"
                aria-label="Pending notification approvals"
                className="relative inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2 text-xs font-bold hover:bg-[var(--pb-surface-muted)] sm:px-2.5"
              >
                <Bell className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" />
                {pendingApprovals > 0 ? (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--pb-mic-accent,#E65100)] px-1 text-[10px] font-extrabold text-white">
                    {pendingApprovals}
                  </span>
                ) : null}
              </Link>

              <button
                type="button"
                onClick={() => void updateProfile({ hideAmounts: !hideAmounts })}
                aria-label={hideAmounts ? t(lang, 'showAmounts') : t(lang, 'hideAmounts')}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2 text-[11px] font-bold hover:bg-[var(--pb-surface-muted)] sm:px-2.5 sm:text-xs"
              >
                {hideAmounts ? (
                  <Eye className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                )}
                <span className="whitespace-nowrap">
                  {hideAmounts ? t(lang, 'showAmounts') : 'Hide'}
                </span>
              </button>
            </div>
          </div>

          {/* Optional Customize Home Drawer */}
          {customizeOpen ? (
            <section className="pb-card p-3.5 sm:p-4 space-y-2.5 border-2 border-[var(--pb-primary)]/30">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold">Customize Home Dashboard</h2>
                <button
                  type="button"
                  onClick={() => setCustomizeOpen(false)}
                  aria-label="Close customize panel"
                  className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[var(--pb-surface-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {DASHBOARD_SECTION_TOGGLES.map((item) => (
                  <label
                    key={item.key}
                    className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--pb-border)] px-3 text-xs sm:text-sm font-semibold"
                  >
                    <span className="min-w-0">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={sections[item.key]}
                      onChange={() => handleToggleSection(item.key)}
                      className="h-5 w-5 shrink-0 accent-[var(--pb-primary)]"
                    />
                  </label>
                ))}
              </div>
            </section>
          ) : null}

          {/* 3. Total available balance + same-row Month selector + compact Income/Expense/Savings */}
          <section
            aria-label="Balance and Monthly Summary"
            className="pb-card overflow-hidden p-3 sm:p-4 space-y-2.5"
          >
            <div className="space-y-0.5">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[var(--pb-text-secondary)]">
                {lang === 'hi'
                  ? 'कुल उपलब्ध बैलेंस'
                  : lang === 'gu'
                    ? 'કુલ ઉપલબ્ધ બેલેન્સ'
                    : 'Total Available Balance'}
              </div>
              <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-3">
                <div className="min-w-0 flex-1 text-lg min-[360px]:text-xl min-[390px]:text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight text-[var(--pb-text-primary)] truncate">
                  {hideAmounts ? masked : formatMoneyClean(totalAvailableBalance, currency)}
                </div>
                <div className="flex shrink-0 items-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedMonth((m) => shiftMonthPrefix(m, -1))}
                    aria-label="Previous month"
                    className="flex h-11 w-8 sm:h-10 sm:w-9 items-center justify-center rounded-lg hover:bg-[var(--pb-surface)]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="relative flex min-h-[40px] items-center justify-center px-1 sm:px-2">
                    <span className="pointer-events-none whitespace-nowrap text-[11px] font-bold sm:hidden">
                      {formatShortMonthHeading(selectedMonth, localeForMonth)}
                    </span>
                    <span className="pointer-events-none hidden whitespace-nowrap text-xs font-bold sm:inline">
                      {formatMonthHeading(selectedMonth, localeForMonth)}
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
                    className="flex h-11 w-8 sm:h-10 sm:w-9 items-center justify-center rounded-lg hover:bg-[var(--pb-surface)]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <div className="rounded-xl bg-emerald-50/70 p-2 sm:p-2.5 dark:bg-emerald-950/35 min-w-0">
                <div className="truncate text-[10px] sm:text-[11px] font-bold text-[#065F46] dark:text-emerald-300">
                  {t(lang, 'reportIncomeLabel')}
                </div>
                <div
                  data-testid="dashboard-month-income"
                  className="mt-0.5 text-xs sm:text-sm font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-200 truncate"
                >
                  {hideAmounts ? '••••' : formatMoneyClean(summary.totalIncome, currency)}
                </div>
              </div>
              <div
                className={`rounded-xl p-2 sm:p-2.5 min-w-0 ${
                  summary.netExpenses < 0
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/35'
                    : 'bg-rose-50/70 dark:bg-rose-950/35'
                }`}
              >
                <div
                  className={`truncate text-[10px] sm:text-[11px] font-bold ${
                    summary.netExpenses < 0
                      ? 'text-[#065F46] dark:text-emerald-300'
                      : 'text-[#991B1B] dark:text-rose-300'
                  }`}
                >
                  {t(lang, 'totalExpenses')}
                </div>
                <div
                  data-testid="dashboard-month-expense"
                  className={`mt-0.5 text-xs sm:text-sm font-extrabold tabular-nums truncate ${
                    summary.netExpenses < 0
                      ? 'text-[#087F5B] dark:text-emerald-200'
                      : 'text-[#C2413B] dark:text-rose-200'
                  }`}
                >
                  {hideAmounts
                    ? '••••'
                    : summary.netExpenses < 0
                      ? `−${formatMoneyClean(Math.abs(summary.netExpenses), currency)}`
                      : formatMoneyClean(summary.netExpenses, currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--pb-surface-muted)] p-2 sm:p-2.5 min-w-0">
                <div className="truncate text-[10px] sm:text-[11px] font-bold text-[var(--pb-text-secondary)]">
                  {lang === 'hi' ? 'बचत' : lang === 'gu' ? 'બચત' : 'Savings'}
                </div>
                <div
                  data-testid="dashboard-month-savings"
                  className={`mt-0.5 text-xs sm:text-sm font-extrabold tabular-nums truncate ${
                    monthSavings < 0
                      ? 'text-[#C2413B] dark:text-red-300'
                      : monthSavings > 0 && summary.netExpenses < 0
                        ? 'text-[#087F5B] dark:text-emerald-300'
                        : 'text-[var(--pb-text-primary)]'
                  }`}
                >
                  {hideAmounts
                    ? '••••'
                    : monthSavings < 0
                      ? `−${formatMoneyClean(Math.abs(monthSavings), currency)}`
                      : formatMoneyClean(monthSavings, currency)}
                </div>
              </div>
            </div>
            {summary.expectedRecurringIncome > 0 ? (
              <div
                data-testid="dashboard-expected-income-note"
                className="flex flex-wrap items-center justify-between gap-1 rounded-lg border border-dashed border-emerald-300/80 bg-emerald-50/40 px-2.5 py-1 text-[11px] text-[#065F46] dark:border-emerald-800 dark:bg-emerald-950/25 dark:text-emerald-200"
              >
                <span>
                  {t(lang, 'expectedRecurringIncomeLabel')}:{' '}
                  <strong className="tabular-nums">
                    {hideAmounts ? '••••' : formatMoneyClean(summary.expectedRecurringIncome, currency)}
                  </strong>
                </span>
                <span className="opacity-85">({t(lang, 'notYetReceivedShort')})</span>
              </div>
            ) : null}
          </section>

          {/* 4. Slim compact Voice Entry action row (48px, >=44px touch target, one-tap listening) */}
          <section aria-label="Voice Expense Entry">
            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              className="flex h-12 min-h-[48px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[#E65100]/25 bg-[#FFF3E0]/85 px-3 text-left text-[#9A3412] transition-colors hover:bg-[#FFE0B2]/70 active:scale-[0.99] dark:border-orange-700/60 dark:bg-orange-950/35 dark:text-orange-100 dark:hover:bg-orange-950/55"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E65100] text-white">
                  <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span className="truncate text-[13px] font-bold sm:text-sm">
                  {lang === 'hi'
                    ? 'बोलकर एंट्री करें'
                    : lang === 'gu'
                      ? 'બોલીને એન્ટ્રી કરો'
                      : 'Bolkar Entry Karein'}
                </span>
                <span className="hidden truncate text-xs font-medium opacity-80 sm:inline">
                  —{' '}
                  {lang === 'hi'
                    ? 'बस बोलिए, हिसाब हो जाएगा'
                    : lang === 'gu'
                      ? 'બસ બોલો, હિસાબ થઈ જશે'
                      : 'Bas boliye, hisaab ho jayega'}
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            </button>
          </section>

          {/* 5. Suggested Daily Spend (hidden by default; opt-in via Settings → Customize Home) */}
          {sections.showSuggestedDailySpend ? (
            <section
              aria-label="Daily Spending Budget"
              className={`pb-card p-3.5 sm:p-4 space-y-2 ${
                summary.budgetSource !== 'unavailable' && summary.remainingBudget < 0
                  ? 'border-red-300 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30'
                  : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="pb-secondary-text font-bold uppercase tracking-wider">
                    {t(lang, 'dailyBudgetLimit')}
                  </div>
                  <div className="mt-0.5 text-xl font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-300">
                    {summary.budgetSource === 'unavailable' || summary.suggestedDailyLimit === null
                      ? '—'
                      : hideAmounts
                        ? masked
                        : formatMoneyClean(summary.suggestedDailyLimit, currency)}
                  </div>
                </div>
                <div className="text-right text-xs text-[var(--pb-text-secondary)]">
                  <div
                    className={`font-bold tabular-nums ${
                      summary.remainingBudget < 0
                        ? 'text-[#C2413B] dark:text-red-300'
                        : 'text-[var(--pb-text-primary)]'
                    }`}
                  >
                    {hideAmounts
                      ? '••••'
                      : summary.remainingBudget < 0
                        ? `${formatMoneyClean(Math.abs(summary.remainingBudget), currency)} over`
                        : `${formatMoneyClean(summary.remainingBudget, currency)} left`}
                  </div>
                  <div>
                    {summary.monthState === 'past'
                      ? t(lang, 'monthEndedNote')
                      : `${summary.daysRemaining} ${summary.daysRemaining === 1 ? 'day' : 'days'} left`}
                  </div>
                </div>
              </div>

              {summary.budgetSource !== 'unavailable' ? (
                <div
                  role="progressbar"
                  aria-label="Budget used percentage"
                  aria-valuenow={summary.budgetUsedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2.5 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      summary.remainingBudget < 0
                        ? 'bg-[#C2413B]'
                        : summary.budgetUsedPct >= 80
                          ? 'bg-[#B45309]'
                          : 'bg-[#087F5B]'
                    }`}
                    style={{ width: `${summary.budgetUsedPct}%` }}
                  />
                </div>
              ) : null}
            </section>
          ) : null}

          {/* 6. Quick Add Category (4 cols on small phones so labels never clip, 5 cols >=430px) */}
          {sections.showQuickCategories ? (
            <section aria-label="Quick Expense Categories" className="pb-card p-3 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold">
                  {lang === 'hi' ? 'झटपट खर्च जोड़ें' : lang === 'gu' ? 'ઝડપી ખર્ચ ઉમેરો' : 'Quick Add Category'}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllCatsOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2.5 text-xs font-bold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <Search className="h-3.5 w-3.5 text-[var(--pb-primary-text)]" aria-hidden="true" />
                    <span>
                      {lang === 'hi'
                        ? `सभी (${allCategoryNames.length})`
                        : lang === 'gu'
                          ? `બધી (${allCategoryNames.length})`
                          : `All (${allCategoryNames.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(null);
                      setSheetMode('expense');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-[var(--pb-primary-text)]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> Manual
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5 min-[430px]:grid-cols-5 sm:gap-2">
                {quickCategories.map((cat) => {
                  const Icon = getCategoryIcon(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        setSheetMode('expense');
                      }}
                      className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-1 py-1.5 text-center hover:bg-[var(--pb-surface-muted)] sm:min-h-[68px] sm:rounded-2xl sm:p-2"
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 sm:rounded-xl ${getCategoryAccentClass(cat)}`}
                      >
                        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                      </span>
                      <span className="line-clamp-2 break-words text-[10.5px] font-bold leading-tight min-[390px]:text-[11px] sm:text-xs">
                        {getCategoryLabel(cat, lang)}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setNewCatError('');
                    setAddCatOpen(true);
                  }}
                  aria-label="Add new category"
                  className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--pb-primary)]/60 bg-[var(--pb-primary-light)]/50 px-1 py-1.5 text-center text-[var(--pb-primary-text)] hover:bg-[var(--pb-primary-light)] sm:min-h-[68px] sm:rounded-2xl sm:p-2"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--pb-primary)] text-[var(--pb-on-primary)] sm:h-9 sm:w-9 sm:rounded-xl">
                    <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  </span>
                  <span className="line-clamp-2 break-words text-[10.5px] font-bold leading-tight min-[390px]:text-[11px] sm:text-xs">
                    {lang === 'hi' ? 'नई श्रेणी' : lang === 'gu' ? 'નવી શ્રેણી' : 'New Cat'}
                  </span>
                </button>
              </div>
            </section>
          ) : null}

          {/* 9. Pending transaction approvals */}
          {sections.showPendingApprovals ? (
            <section aria-label="Pending Transaction Approvals">
              <Link
                to="/app/expenses?tab=review"
                className={`pb-card flex min-h-[64px] items-center justify-between gap-3 p-4 hover:bg-[var(--pb-surface-muted)] ${
                  pendingApprovals > 0 ? 'border-[var(--pb-mic-accent,#E65100)]/50 bg-orange-50/40 dark:bg-orange-950/20' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--pb-mic-accent-light,#FFF3E0)] text-[var(--pb-mic-accent,#E65100)]">
                    <Inbox className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold">
                      {pendingApprovals > 0
                        ? `${pendingApprovals} ${t(lang, 'pendingApprovalsTitle')}`
                        : t(lang, 'approvalInboxTitle')}
                    </div>
                    <div className="truncate text-xs text-[var(--pb-text-secondary)]">
                      {pendingApprovals > 0
                        ? t(lang, 'approvalInboxDescPending')
                        : t(lang, 'approvalInboxDescEmpty')}
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-[var(--pb-text-secondary)]" />
              </Link>
            </section>
          ) : null}

          {/* 10. Recent five transactions */}
          {sections.showRecentTransactions ? (
            <section className="pb-card p-3.5 sm:p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="pb-heading-section flex items-center gap-1.5">
                  <ReceiptIndianRupee className="h-4 w-4 text-[var(--pb-primary-text)]" />
                  {t(lang, 'recentExpenses')}
                </h2>
                <Link
                  to="/app/expenses"
                  className="inline-flex min-h-[40px] items-center text-xs font-bold text-[var(--pb-primary-text)] hover:underline dark:text-emerald-300"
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
                  />
                )
              ) : (
                <ul className="divide-y divide-[var(--pb-border)]">
                  {recentTransactions.map((exp) => {
                    const tx = exp.transactionType ?? 'expense';
                    const isRefund = tx === 'refund';
                    const isTransfer =
                      tx === 'transfer' ||
                      tx === 'cc_payment' ||
                      tx === 'goal_contribution' ||
                      tx === 'loan_given' ||
                      tx === 'loan_received' ||
                      tx === 'loan_repayment';
                    return (
                      <li key={exp.id}>
                        <Link
                          to="/app/expenses"
                          className="pb-khata-row flex min-w-0 items-center justify-between gap-2 hover:bg-[var(--pb-surface-muted)]/60 rounded-lg px-1 -mx-1"
                        >
                          <span className="pb-list-text min-w-0 flex-1 truncate">
                            <span className="pb-secondary-text tabular-nums">
                              {formatIndianDate(exp.date, tz).replace(/\s+\d{4}$/, '')}
                            </span>
                            <span className="mx-1 pb-secondary-text">·</span>
                            <span className="font-semibold">{exp.description}</span>
                            <span className="mx-1 pb-secondary-text">·</span>
                            <span className="pb-secondary-text">
                              {isTransfer ? 'Transfer' : isRefund ? 'Refund' : getCategoryLabel(exp.category, lang)}
                            </span>
                          </span>
                          <span
                            className={`pb-list-text shrink-0 whitespace-nowrap font-bold tabular-nums ${
                              isRefund
                                ? 'text-[#087F5B] dark:text-emerald-300'
                                : isTransfer
                                  ? 'text-[var(--pb-info)]'
                                  : 'text-[var(--pb-text-primary)]'
                            }`}
                          >
                            {hideAmounts
                              ? masked
                              : `${isRefund ? '+' : isTransfer ? '⇄ ' : ''}${formatMoneyClean(exp.amount, currency)}`}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {/* 11. Upcoming bills when relevant */}
          {sections.showUpcomingBills && upcomingBills.length > 0 ? (
            <section className="pb-card p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-[#B45309]" />
                  Upcoming Bills
                </h2>
                <Link to="/app/bills" className="text-xs font-bold text-[var(--pb-primary-text)] hover:underline">
                  Manage
                </Link>
              </div>
              <ul className="divide-y divide-[var(--pb-border)]">
                {upcomingBills.map((bill) => (
                  <li key={bill.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-bold">{bill.title}</div>
                      <div className="text-xs text-[var(--pb-text-secondary)]">
                        Due {formatIndianDate(bill.dueDate, tz)}
                      </div>
                    </div>
                    <span className="shrink-0 font-extrabold tabular-nums">
                      {hideAmounts ? '••••' : formatMoneyClean(bill.amount, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Optional merged dashboard sections (controlled individually via Settings → Customize Home) */}
          {sections.showQuickShortcuts ? (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSheetMode('income')}
                className="pb-card flex min-h-[60px] flex-col items-center justify-center gap-1 p-2.5 text-center text-[11px] sm:text-xs font-bold hover:bg-[var(--pb-surface-muted)]"
              >
                <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5 text-[#087F5B]" />
                <span className="truncate max-w-full">{t(lang, 'addIncomeAction')}</span>
              </button>
              <Link
                to="/app/scanner"
                className="pb-card flex min-h-[60px] flex-col items-center justify-center gap-1 p-2.5 text-center text-[11px] sm:text-xs font-bold hover:bg-[var(--pb-surface-muted)]"
              >
                <Camera className="h-4 w-4 sm:h-5 sm:w-5 text-[#2563EB]" />
                <span className="truncate max-w-full">{t(lang, 'scanBillShortcut')}</span>
              </Link>
              <Link
                to="/app/compare"
                className="pb-card flex min-h-[60px] flex-col items-center justify-center gap-1 p-2.5 text-center text-[11px] sm:text-xs font-bold hover:bg-[var(--pb-surface-muted)]"
              >
                <Scale className="h-4 w-4 sm:h-5 sm:w-5 text-[var(--pb-primary-text)]" />
                <span className="truncate max-w-full">{t(lang, 'compareTab')}</span>
              </Link>
            </div>
          ) : null}

          {sections.showBachatDost && currentInsight ? (
            <section
              aria-label="Bachat Dost Smart Saving Tip"
              className="pb-card p-4 sm:p-5 space-y-2 border-l-4 border-l-[var(--pb-primary)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--pb-primary-text)]">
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
                      Next ({(tipIndex % insights.length) + 1}/{insights.length})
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
              <h2 className="text-base font-bold">{currentInsight.title}</h2>
              <p className="text-sm">{currentInsight.message}</p>
              <p className="text-xs text-[var(--pb-text-secondary)]">
                Calculation: {currentInsight.calculationSource}
              </p>
              <Link
                to={currentInsight.actionTo}
                className="inline-flex min-h-[40px] items-center gap-1 text-sm font-bold text-[var(--pb-primary-text)] hover:underline dark:text-emerald-300"
              >
                {currentInsight.actionLabel} <ArrowRight className="h-4 w-4" />
              </Link>
            </section>
          ) : null}

          {sections.showActiveGoal && activeGoal ? (
            <section className="pb-card p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold flex items-center gap-2">
                  <Target className="h-4 w-4 text-[var(--pb-primary-text)]" />
                  {t(lang, 'activeSavingGoal')}
                </h2>
                <Link to="/app/goals" className="text-xs font-bold text-[var(--pb-primary-text)] hover:underline">
                  Manage
                </Link>
              </div>
              {(() => {
                const pct = Math.min(
                  100,
                  Math.round((activeGoal.savedAmount / Math.max(1, activeGoal.targetAmount)) * 100),
                );
                return (
                  <>
                    <div className="flex justify-between text-sm font-bold">
                      <span>{activeGoal.title}</span>
                      <span className="tabular-nums text-[var(--pb-primary-text)]">{pct}%</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]">
                      <div className="h-full rounded-full bg-[var(--pb-primary)]" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-xs text-[var(--pb-text-secondary)]">
                      {hideAmounts
                        ? '••••'
                        : `${formatMoneyClean(activeGoal.savedAmount, currency)} / ${formatMoneyClean(activeGoal.targetAmount, currency)}`}
                    </div>
                  </>
                );
              })()}
            </section>
          ) : null}
        </div>
      )}

      <QuickExpenseSheet
        open={sheetMode !== null}
        initialMode={sheetMode ?? 'expense'}
        initialCategory={selectedCategory}
        onClose={() => {
          setSheetMode(null);
          setSelectedCategory(null);
        }}
      />
      <VoiceEntrySheet
        open={voiceOpen}
        autoStartListening
        onClose={() => setVoiceOpen(false)}
      />

      <CategoryPickerSheet
        open={allCatsOpen}
        categories={allCategoryNames}
        selectedCategory={selectedCategory}
        lang={lang}
        onClose={() => setAllCatsOpen(false)}
        onSelect={(cat) => {
          setSelectedCategory(cat);
          setSheetMode('expense');
        }}
        onAddNewCategory={() => {
          setNewCatError('');
          setAddCatOpen(true);
        }}
      />

      {addCatOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          style={addCatBackdropStyle}
          onClick={() => {
            if (!newCatSaving) {
              setAddCatOpen(false);
              setNewCatError('');
            }
          }}
        >
          <div
            ref={addCatDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-quick-cat-title"
            style={{ maxHeight: addCatMaxHeightPx ?? undefined }}
            className="pb-card w-full max-w-sm overflow-y-auto p-4 sm:p-5 space-y-3.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="add-quick-cat-title" className="text-base font-extrabold">
                {lang === 'hi'
                  ? 'नई श्रेणी जोड़ें'
                  : lang === 'gu'
                    ? 'નવી શ્રેણી ઉમેરો'
                    : 'Add New Category'}
              </h2>
              <button
                type="button"
                disabled={newCatSaving}
                onClick={() => {
                  setAddCatOpen(false);
                  setNewCatError('');
                }}
                aria-label="Close add category dialog"
                className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[var(--pb-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateQuickCategory(e)} className="space-y-3">
              <div>
                <label htmlFor="quick-new-cat-name" className="mb-1 block text-xs font-semibold">
                  {lang === 'hi'
                    ? 'श्रेणी का नाम'
                    : lang === 'gu'
                      ? 'શ્રેણીનું નામ'
                      : 'Category Name'}
                </label>
                <input
                  id="quick-new-cat-name"
                  type="text"
                  required
                  maxLength={40}
                  value={newCatName}
                  onChange={(e) => {
                    setNewCatName(e.target.value);
                    if (newCatError) setNewCatError('');
                  }}
                  placeholder="e.g. Milk, Tea, Gym"
                  className="pb-input"
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="quick-new-cat-limit" className="mb-1 block text-xs font-semibold">
                  {lang === 'hi'
                    ? 'मासिक सीमा (₹, वैकल्पिक)'
                    : lang === 'gu'
                      ? 'માસિક મર્યાદા (₹, વૈકલ્પિક)'
                      : 'Monthly Limit (₹, optional)'}
                </label>
                <input
                  id="quick-new-cat-limit"
                  type="number"
                  min={0}
                  step="0.01"
                  value={newCatLimit}
                  onChange={(e) => setNewCatLimit(e.target.value)}
                  placeholder="Optional"
                  className="pb-input"
                />
              </div>
              {newCatError ? (
                <p role="alert" className="text-xs font-semibold text-[#C2413B]">
                  {newCatError}
                </p>
              ) : null}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={newCatSaving}
                  onClick={() => {
                    setAddCatOpen(false);
                    setNewCatError('');
                  }}
                  className="pb-btn-secondary min-h-[44px] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={newCatSaving}
                  className="pb-btn-primary min-h-[44px] px-4 text-xs"
                >
                  {newCatSaving
                    ? 'Saving...'
                    : lang === 'hi'
                      ? 'जोड़ें'
                      : lang === 'gu'
                        ? 'ઉમેરો'
                        : 'Add Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
};
