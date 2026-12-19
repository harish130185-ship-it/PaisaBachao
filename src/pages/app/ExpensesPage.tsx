import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Download,
  Edit3,
  MoreHorizontal,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { QuickExpenseForm } from '@/components/expenses/QuickExpenseForm';
import { ExpenseRowDetailSheet } from '@/components/expenses/ExpenseRowDetailSheet';
import { ReviewTransactionsPanel } from '@/components/expenses/ReviewTransactionsPanel';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { REVIEW_DRAFTS_UPDATED_EVENT, syncAndroidQueueAndLoadDrafts } from '@/lib/androidReviewSync';
import { isAndroidNotificationBridgeAvailable } from '@/lib/androidBridge';
import { loadReviewDrafts } from '@/lib/reviewTransactionsStore';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import { fromPaise, toPaise } from '@/lib/finance';
import {
  currentMonthPrefix,
  downloadTextFile,
  formatIndianDate,
  formatMoney,
  formatShortIndianDate,
  todayIso,
} from '@/lib/format';
import { buildReconciledReportExport, getMonthDateRange } from '@/lib/reportExports';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import { PAYMENT_METHODS, type ExpenseEntry, type IncomeEntry, type PaymentMethod } from '@/types/domain';

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';
type ExpensesSectionTab = 'expenses' | 'review' | 'budget';

const PAGE_SIZE = 25;

export const ExpensesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isGuest } = useAuth();
  const scopeId = user?.id ?? 'guest';
  const {
    data,
    cloudLoadError,
    retryCloudLoad,
    updateProfile,
    addCategory,
    updateCategoryLimit,
    deleteCategory,
    addIncome,
    updateIncome,
    deleteIncome,
    restoreIncome,
    deleteExpense,
    restoreExpense,
    pushToast,
  } = useData();

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);
  const monthPrefix = currentMonthPrefix(tz);

  const tabParam = searchParams.get('tab');
  const [sectionTab, setSectionTab] = useState<ExpensesSectionTab>(
    tabParam === 'budget' ? 'budget' : tabParam === 'review' ? 'review' : 'expenses',
  );
  const [pendingReviewCount, setPendingReviewCount] = useState<number>(
    () => loadReviewDrafts(scopeId).length,
  );

  useEffect(() => {
    const nextParam = searchParams.get('tab');
    if (nextParam === 'budget') setSectionTab('budget');
    else if (nextParam === 'review') setSectionTab('review');
    else if (nextParam === 'expenses') setSectionTab('expenses');
  }, [searchParams]);

  useEffect(() => {
    const refreshBadge = () => {
      const synced = syncAndroidQueueAndLoadDrafts({
        userId: user?.id ?? null,
        isGuest,
        existingExpenses: data.expenses,
      });
      setPendingReviewCount(synced.drafts.length);
    };
    refreshBadge();
    window.addEventListener(REVIEW_DRAFTS_UPDATED_EVENT, refreshBadge);
    if (isAndroidNotificationBridgeAvailable()) {
      window.addEventListener('paisabachao-android-pending-updated', refreshBadge);
      window.addEventListener('paisabachao-android-resume', refreshBadge);
    }
    return () => {
      window.removeEventListener(REVIEW_DRAFTS_UPDATED_EVENT, refreshBadge);
      if (isAndroidNotificationBridgeAvailable()) {
        window.removeEventListener('paisabachao-android-pending-updated', refreshBadge);
        window.removeEventListener('paisabachao-android-resume', refreshBadge);
      }
    };
  }, [scopeId, user?.id, isGuest, data.expenses]);
  const [editingExpense, setEditingExpense] = useState<ExpenseEntry | null>(null);
  const [detailExpense, setDetailExpense] = useState<ExpenseEntry | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Close overflow row menu on outside click or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = (ev: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(ev.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenuId]);

  // Filters
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [memberFilter, setMemberFilter] = useState('ALL');

  const isEasyMode = Boolean(data.profile.easyMode);
  const hasActiveFilters =
    Boolean(searchTerm.trim()) || categoryFilter !== 'ALL' || memberFilter !== 'ALL' || period !== 'monthly';

  const clearFilters = () => {
    setSearchTerm('');
    setCategoryFilter('ALL');
    setMemberFilter('ALL');
    setPeriod('all');
    setVisibleLimit(PAGE_SIZE);
  };

  // Budget & Category Form (synced properly with async data hydration!)
  const [budgetInput, setBudgetInput] = useState(String(data.profile.monthlyBudget));
  useEffect(() => {
    setBudgetInput(String(data.profile.monthlyBudget));
  }, [data.profile.monthlyBudget]);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryLimit, setNewCategoryLimit] = useState('');

  // Income Form (supports Create + Edit with receivedDate, decimal amount & paymentMethod)
  const [editingIncomeId, setEditingIncomeId] = useState<string | null>(null);
  const [incomeSource, setIncomeSource] = useState('');
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeDate, setIncomeDate] = useState(today);
  const [incomeMethod, setIncomeMethod] = useState<PaymentMethod>(
    data.profile.lastPaymentMethod || 'netbanking',
  );
  const [incomeFrequency, setIncomeFrequency] = useState<'monthly' | 'weekly' | 'one-time'>(
    'monthly',
  );
  const [incomeError, setIncomeError] = useState<string | null>(null);

  const resetIncomeForm = () => {
    setEditingIncomeId(null);
    setIncomeSource('');
    setIncomeAmount('');
    setIncomeDate(today);
    setIncomeMethod(data.profile.lastPaymentMethod || 'netbanking');
    setIncomeFrequency('monthly');
    setIncomeError(null);
  };

  const startEditIncome = (inc: IncomeEntry) => {
    setEditingIncomeId(inc.id);
    setIncomeSource(inc.source);
    setIncomeAmount(String(inc.amount));
    setIncomeDate(inc.receivedDate || today);
    setIncomeMethod(inc.paymentMethod || 'netbanking');
    setIncomeFrequency(inc.frequency);
    setIncomeError(null);
  };

  const startEdit = (exp: ExpenseEntry) => {
    setOpenMenuId(null);
    setSectionTab('expenses');
    setEditingExpense(exp);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteExpense = async (exp: ExpenseEntry) => {
    setOpenMenuId(null);
    setDeletingId(exp.id);
    const snapshot = { ...exp };
    const res = await deleteExpense(exp.id);
    setDeletingId(null);
    if (res.ok) {
      if (editingExpense?.id === exp.id) {
        setEditingExpense(null);
      }
      pushToast(t(lang, 'expenseDeletedConfirm'), 'info', {
        label: t(lang, 'undoBtn'),
        onClick: () => {
          void restoreExpense(snapshot);
        },
      });
    }
  };

  const handleDeleteIncome = async (inc: IncomeEntry) => {
    const snapshot = { ...inc };
    const res = await deleteIncome(inc.id);
    if (res.ok) {
      if (editingIncomeId === inc.id) resetIncomeForm();
      pushToast(t(lang, 'incomeDeletedConfirm'), 'info', {
        label: t(lang, 'undoBtn'),
        onClick: () => {
          void restoreIncome(snapshot);
        },
      });
    }
  };

  const filteredExpenses = useMemo(() => {
    const dt = new Date(`${today}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 6);
    const weekAgo = dt.toISOString().slice(0, 10);
    const yearPrefix = today.slice(0, 4);

    return data.expenses
      .filter((e) => {
        if (period === 'daily' && e.date !== today) return false;
        if (period === 'weekly' && (e.date < weekAgo || e.date > today)) return false;
        if (period === 'monthly' && !e.date.startsWith(monthPrefix)) return false;
        if (period === 'yearly' && !e.date.startsWith(yearPrefix)) return false;
        if (categoryFilter !== 'ALL' && e.category !== categoryFilter) return false;
        if (memberFilter !== 'ALL' && e.memberLabel !== memberFilter) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.trim().toLowerCase();
          if (
            !(e.description ?? '').toLowerCase().includes(q) &&
            !(e.category ?? '').toLowerCase().includes(q) &&
            !(e.memberLabel ?? '').toLowerCase().includes(q) &&
            !(e.notes ?? '').toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data.expenses, period, today, monthPrefix, categoryFilter, memberFilter, searchTerm]);

  const visibleExpenses = filteredExpenses.slice(0, visibleLimit);

  // Integer-paise net spending (refunds subtract; transfers, goal contributions, Udhar & CC payments excluded)
  const periodTotal = useMemo(() => {
    let netPaise = 0;
    for (const e of filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (
        tx === 'transfer' ||
        tx === 'goal_contribution' ||
        tx === 'loan_given' ||
        tx === 'loan_received' ||
        tx === 'loan_repayment' ||
        tx === 'cc_payment'
      ) {
        continue;
      }
      if (tx === 'refund') netPaise -= toPaise(e.amount);
      else netPaise += toPaise(e.amount);
    }
    return fromPaise(Math.max(0, netPaise));
  }, [filteredExpenses]);

  const currentMonthExpenses = data.expenses.filter(
    (e) =>
      e.date.startsWith(monthPrefix) &&
      ((e.transactionType ?? 'expense') === 'expense' ||
        e.transactionType === 'interest' ||
        e.transactionType === 'refund'),
  );

  const categorySpendMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of currentMonthExpenses) {
      const delta = e.transactionType === 'refund' ? -toPaise(e.amount) : toPaise(e.amount);
      map.set(e.category, (map.get(e.category) ?? 0) + delta);
    }
    const rupeeMap = new Map<string, number>();
    for (const [k, v] of map.entries()) rupeeMap.set(k, fromPaise(Math.max(0, v)));
    return rupeeMap;
  }, [currentMonthExpenses]);

  const handleExportCsv = () => {
    const dt = new Date(`${today}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 6);
    const weekAgo = dt.toISOString().slice(0, 10);
    const yr = today.slice(0, 4);
    const { startDate, endDate } =
      period === 'daily'
        ? { startDate: today, endDate: today }
        : period === 'weekly'
          ? { startDate: weekAgo, endDate: today }
          : period === 'monthly'
            ? getMonthDateRange(monthPrefix)
            : period === 'yearly'
              ? { startDate: `${yr}-01-01`, endDate: `${yr}-12-31` }
              : { startDate: '1970-01-01', endDate: '2099-12-31' };

    const bundle = buildReconciledReportExport({
      startDate,
      endDate,
      expenses: filteredExpenses,
      incomes: data.incomes,
      goals: data.goals,
      budgetAmount: period === 'monthly' ? data.profile.monthlyBudget : null,
    });
    downloadTextFile(
      `paisabachao-transactions-${period}-${today}.csv`,
      bundle.csvText,
      'text/csv;charset=utf-8;',
    );
    pushToast('Reconciled CSV report (income, expenses, refunds & summary) downloaded.', 'success');
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="pb-heading-screen">{t(lang, 'expenses')}</h1>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              {lang === 'hi'
                ? 'खर्च जोड़ें, बजट सेट करें और खर्च इतिहास देखें।'
                : lang === 'hg'
                  ? 'Kharcha add karein, budget set karein aur history dekhein.'
                  : 'Add daily expenses, set budgets, and review category spending.'}
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <Link to="/app/reports" className="pb-btn-secondary text-xs">
              <BarChart3 className="h-4 w-4 text-[#087F5B]" /> {t(lang, 'reports')}
            </Link>
            <button type="button" onClick={handleExportCsv} className="pb-btn-secondary text-xs">
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button type="button" onClick={() => window.print()} className="pb-btn-secondary text-xs">
              <Printer className="h-4 w-4" /> Print
            </button>
          </div>
        </div>

        {/* Section Switcher */}
        <div className="no-print flex flex-wrap gap-2">
          {(
            [
              ['expenses', lang === 'hi' ? 'खर्च' : lang === 'hg' ? 'Kharcha' : 'Expenses'],
              [
                'review',
                t(lang, 'reviewTabLabel'),
              ],
              [
                'budget',
                lang === 'hi'
                  ? 'बजट और आय'
                  : lang === 'hg'
                    ? 'Budget & Limits'
                    : 'Budgets & Income',
              ],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSectionTab(key);
                setSearchParams(key === 'expenses' ? {} : { tab: key }, { replace: true });
              }}
              className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-5 py-2 text-sm font-bold transition-colors ${
                sectionTab === key
                  ? 'bg-[#087F5B] text-white'
                  : 'border border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-[var(--pb-surface-muted)]'
              }`}
            >
              <span>{label}</span>
              {key === 'review' && pendingReviewCount > 0 ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                    sectionTab === key
                      ? 'bg-white text-[#087F5B]'
                      : 'bg-amber-100 text-[#B45309] dark:bg-amber-950/70 dark:text-amber-200'
                  }`}
                >
                  {pendingReviewCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {sectionTab === 'review' ? (
          <ReviewTransactionsPanel onPendingCountChange={setPendingReviewCount} />
        ) : sectionTab === 'expenses' ? (
          <>
            <div className="no-print">
              <QuickExpenseForm
                editingExpense={editingExpense}
                onCancelEdit={() => setEditingExpense(null)}
              />
            </div>

            {/* History & Filters */}
            <div className={`pb-card ${isEasyMode ? 'p-4 sm:p-6 space-y-4' : 'p-3 sm:p-4 space-y-2.5'}`}>
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <h2 className="pb-heading-section tabular-nums">
                    {t(lang, 'totalExpenses')}: {formatMoney(periodTotal, currency)}
                  </h2>
                  <p className="pb-secondary-text">
                    Showing {visibleExpenses.length} of {filteredExpenses.length} entries
                  </p>
                </div>

                <div className="no-print flex flex-wrap gap-1">
                  {(['daily', 'weekly', 'monthly', 'yearly', 'all'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPeriod(p);
                        setVisibleLimit(PAGE_SIZE);
                      }}
                      className={`min-h-[40px] rounded-lg px-2.5 text-xs font-bold capitalize ${
                        period === p
                          ? 'bg-[#087F5B] text-white'
                          : 'border border-[var(--pb-border)] bg-[var(--pb-surface)]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="no-print grid gap-2 sm:grid-cols-3">
                <div className="relative min-w-0">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pb-text-secondary)]" />
                  <input
                    id="expenses-search"
                    type="search"
                    aria-label="Search transactions"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search description..."
                    className="pb-input pl-8"
                  />
                </div>
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="pb-input"
                >
                  <option value="ALL">All categories</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {getCategoryLabel(c.name, lang)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by family member"
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  className="pb-input"
                >
                  <option value="ALL">All family members</option>
                  {data.localFamilyLabels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {filteredExpenses.length === 0 ? (
                cloudLoadError && data.expenses.length === 0 ? (
                  <EmptyState
                    icon={AlertTriangle}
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
                ) : data.expenses.length > 0 || hasActiveFilters ? (
                  <EmptyState
                    icon={Search}
                    title={t(lang, 'noMatchingTitle')}
                    description={t(lang, 'noMatchingDesc')}
                    action={
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="pb-btn-secondary text-xs"
                      >
                        {t(lang, 'clearFilters')}
                      </button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={Search}
                    title={t(lang, 'noExpensesTitle')}
                    description={t(lang, 'noExpensesDesc')}
                  />
                )
              ) : (
                <>
                  {/* Mobile List: 1-line compact Khata rows in Normal Mode; larger wrapped rows in Easy Mode */}
                  <ul
                    ref={menuContainerRef as unknown as React.RefObject<HTMLUListElement>}
                    className={`md:hidden ${isEasyMode ? 'space-y-2.5' : 'divide-y divide-[var(--pb-border)] border-t border-[var(--pb-border)]'}`}
                  >
                    {visibleExpenses.map((exp) => {
                      const Icon = getCategoryIcon(exp.category);
                      const tx = exp.transactionType ?? 'expense';
                      const isRefund = tx === 'refund';
                      const isTransfer =
                        tx === 'transfer' ||
                        tx === 'cc_payment' ||
                        tx === 'goal_contribution' ||
                        tx === 'loan_given' ||
                        tx === 'loan_received' ||
                        tx === 'loan_repayment';
                      const amountColor = isRefund
                        ? 'text-[#087F5B] dark:text-emerald-300'
                        : isTransfer
                          ? 'text-[var(--pb-info)]'
                          : 'text-[var(--pb-text-primary)]';
                      const amountPrefix = isRefund ? '+' : isTransfer ? '⇄ ' : '';
                      const menuOpen = openMenuId === exp.id;

                      if (isEasyMode) {
                        return (
                          <li
                            key={exp.id}
                            className="relative rounded-2xl border border-[var(--pb-border)] p-3.5"
                          >
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() => setDetailExpense(exp)}
                                className="min-w-0 flex-1 space-y-2 text-left"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${getCategoryAccentClass(exp.category)}`}
                                    >
                                      <Icon className="h-5 w-5" />
                                    </span>
                                    <span className="truncate font-bold text-[var(--pb-text-secondary)]">
                                      {getCategoryLabel(exp.category, lang)}
                                    </span>
                                  </div>
                                  <span className={`shrink-0 whitespace-nowrap text-right font-extrabold tabular-nums ${amountColor}`}>
                                    {amountPrefix}
                                    {formatMoney(exp.amount, currency)}
                                  </span>
                                </div>
                                <div className="font-bold leading-snug break-words">
                                  {exp.description}
                                </div>
                                <div className="pb-secondary-text">
                                  {formatIndianDate(exp.date, tz)}
                                  {exp.paymentMethod && exp.paymentMethod !== 'other'
                                    ? ` · ${getPaymentMethodLabel(exp.paymentMethod, lang)}`
                                    : ''}
                                  {exp.memberLabel ? ` · ${exp.memberLabel}` : ''}
                                </div>
                                {isRefund || isTransfer || exp.syncStatus === 'pending' ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {isRefund ? (
                                      <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-bold text-[#065F46]">
                                        {t(lang, 'refundBadge')}
                                      </span>
                                    ) : null}
                                    {isTransfer ? (
                                      <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-bold text-[#1D4ED8]">
                                        {tx === 'transfer' ? t(lang, 'transferBadge') : tx.replace('_', ' ')}
                                      </span>
                                    ) : null}
                                    {exp.syncStatus === 'pending' ? (
                                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-[#B45309]">
                                        {t(lang, 'waitingInternet')}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </button>
                              <button
                                type="button"
                                aria-label={`${t(lang, 'moreActions')} ${exp.description}`}
                                aria-expanded={menuOpen}
                                onClick={() => setOpenMenuId(menuOpen ? null : exp.id)}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                              >
                                <MoreHorizontal className="h-5 w-5" />
                              </button>
                            </div>
                            {menuOpen ? (
                              <div
                                role="menu"
                                className="no-print absolute right-2 top-12 z-20 min-w-[144px] rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-1 shadow-xl"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => startEdit(exp)}
                                  className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold hover:bg-[var(--pb-surface-muted)]"
                                >
                                  <Edit3 className="h-4 w-4" /> {t(lang, 'editBtn')}
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={deletingId === exp.id}
                                  onClick={() => void handleDeleteExpense(exp)}
                                  className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-4 w-4" /> {t(lang, 'deleteBtn')}
                                </button>
                              </div>
                            ) : null}
                          </li>
                        );
                      }

                      // Normal Mode: ONE clean compact Khata line ("18 Dec · Sabzi · Grocery     ₹240.00   ⋯")
                      return (
                        <li key={exp.id} className="relative flex items-center gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => setDetailExpense(exp)}
                            className="pb-khata-row flex min-w-0 flex-1 items-center justify-between gap-2 text-left hover:bg-[var(--pb-surface-muted)]/70 rounded-lg px-1 -mx-1"
                          >
                            <span className="pb-list-text min-w-0 flex-1 truncate">
                              <span className="pb-secondary-text tabular-nums">
                                {formatShortIndianDate(exp.date, tz)}
                              </span>
                              <span className="mx-1 pb-secondary-text">·</span>
                              <span className="font-semibold">{exp.description}</span>
                              <span className="mx-1 pb-secondary-text">·</span>
                              <span className="pb-secondary-text">
                                {isTransfer
                                  ? tx === 'transfer'
                                    ? t(lang, 'transferBadge')
                                    : tx.replace('_', ' ')
                                  : isRefund
                                    ? t(lang, 'refundBadge')
                                    : getCategoryLabel(exp.category, lang)}
                              </span>
                              {exp.syncStatus === 'pending' ? (
                                <span
                                  aria-label={t(lang, 'waitingInternet')}
                                  className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[#B45309] align-middle"
                                />
                              ) : null}
                            </span>
                            <span
                              className={`pb-list-text shrink-0 whitespace-nowrap font-bold tabular-nums ${amountColor}`}
                            >
                              {amountPrefix}
                              {formatMoney(exp.amount, currency)}
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label={`${t(lang, 'moreActions')} ${exp.description}`}
                            aria-expanded={menuOpen}
                            aria-haspopup="menu"
                            onClick={() => setOpenMenuId(menuOpen ? null : exp.id)}
                            className="no-print flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>

                          {menuOpen ? (
                            <div
                              role="menu"
                              className="no-print absolute right-0 top-10 z-20 min-w-[136px] rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-1 shadow-xl"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setDetailExpense(exp);
                                }}
                                className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold hover:bg-[var(--pb-surface-muted)]"
                              >
                                {t(lang, 'detailsTitle')}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => startEdit(exp)}
                                className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold hover:bg-[var(--pb-surface-muted)]"
                              >
                                <Edit3 className="h-3.5 w-3.5" /> {t(lang, 'editBtn')}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={deletingId === exp.id}
                                onClick={() => void handleDeleteExpense(exp)}
                                className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> {t(lang, 'deleteBtn')}
                              </button>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left pb-list-text">
                      <thead>
                        <tr className="border-b border-[var(--pb-border)] pb-secondary-text uppercase">
                          <th className="py-2 pr-3 font-semibold">Date</th>
                          <th className="py-2 pr-3 font-semibold">Description</th>
                          <th className="py-2 pr-3 font-semibold">Category</th>
                          <th className="py-2 pr-3 font-semibold">Method</th>
                          <th className="py-2 pr-3 font-semibold">Member</th>
                          <th className="py-2 pr-3 text-right font-semibold">Amount</th>
                          <th className="no-print py-2 pl-3 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--pb-border)]">
                        {visibleExpenses.map((exp) => {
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
                            <tr
                              key={exp.id}
                              onClick={() => setDetailExpense(exp)}
                              className="cursor-pointer hover:bg-[var(--pb-surface-muted)]/60"
                            >
                              <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                                {formatIndianDate(exp.date, tz)}
                              </td>
                              <td className="py-2 pr-3 font-semibold">
                                {exp.description}
                                {isRefund ? (
                                  <span className="ml-2 rounded bg-[#E8F8F0] px-1.5 py-0.5 text-[10px] font-bold text-[#087F5B]">
                                    {t(lang, 'refundBadge')}
                                  </span>
                                ) : isTransfer ? (
                                  <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#2563EB]">
                                    {tx === 'transfer' ? t(lang, 'transferBadge') : tx.replace('_', ' ')}
                                  </span>
                                ) : null}
                              </td>
                              <td className="py-2 pr-3">{getCategoryLabel(exp.category, lang)}</td>
                              <td className="py-2 pr-3">
                                {getPaymentMethodLabel(exp.paymentMethod || 'other', lang)}
                              </td>
                              <td className="py-2 pr-3">{exp.memberLabel}</td>
                              <td
                                className={`py-2 pr-3 text-right font-bold tabular-nums whitespace-nowrap ${
                                  isRefund
                                    ? 'text-[#087F5B] dark:text-emerald-300'
                                    : isTransfer
                                      ? 'text-[var(--pb-info)]'
                                      : ''
                                }`}
                              >
                                {isRefund ? '+' : isTransfer ? '⇄ ' : ''}
                                {formatMoney(exp.amount, currency)}
                              </td>
                              <td
                                className="no-print py-1 pl-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => startEdit(exp)}
                                  aria-label={`Edit ${exp.description}`}
                                  className="mr-0.5 inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[var(--pb-surface-muted)]"
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === exp.id}
                                  onClick={() => void handleDeleteExpense(exp)}
                                  aria-label={`Delete ${exp.description}`}
                                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#C2413B] hover:bg-red-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {filteredExpenses.length > visibleLimit ? (
                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                        className="pb-btn-secondary text-xs"
                      >
                        Load more ({filteredExpenses.length - visibleLimit} remaining)
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await updateProfile({
                    monthlyBudget: Math.max(0, Number(budgetInput) || 0),
                  });
                  if (res.ok) pushToast('Monthly budget updated.', 'success');
                }}
                className="pb-card p-3.5 sm:p-5 space-y-3"
              >
                <h2 className="pb-heading-section">Monthly Household Budget</h2>
                <div>
                  <label htmlFor="budget-monthly-input" className="mb-1 block text-xs font-semibold">
                    Monthly budget amount ({currency})
                  </label>
                  <input
                    id="budget-monthly-input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(e.target.value)}
                    className="pb-input"
                  />
                </div>
                <button type="submit" className="pb-btn-primary w-full">
                  Set Budget
                </button>
              </form>

              <div className="pb-card p-3.5 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="pb-heading-section">
                    {editingIncomeId ? 'Edit Income Entry' : 'Income Management'}
                  </h2>
                  {editingIncomeId ? (
                    <button
                      type="button"
                      onClick={resetIncomeForm}
                      className="text-xs font-bold text-[var(--pb-text-secondary)] hover:underline"
                    >
                      {t(lang, 'cancelEditBtn')}
                    </button>
                  ) : null}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setIncomeError(null);
                    const val = Number(incomeAmount);
                    if (!incomeSource.trim()) {
                      setIncomeError('Please enter an income source (e.g. Salary, Freelance).');
                      return;
                    }
                    if (!Number.isFinite(val) || val <= 0) {
                      setIncomeError(t(lang, 'invalidAmountErr'));
                      return;
                    }
                    const payload = {
                      source: incomeSource.trim(),
                      amount: val,
                      frequency: incomeFrequency,
                      receivedDate: incomeDate || today,
                      paymentMethod: incomeMethod,
                    };
                    if (editingIncomeId) {
                      const res = await updateIncome(editingIncomeId, payload);
                      if (res.ok) {
                        resetIncomeForm();
                        pushToast(t(lang, 'incomeUpdatedConfirm'), 'success');
                      } else {
                        setIncomeError(res.error || 'Could not update income.');
                      }
                    } else {
                      const res = await addIncome(payload);
                      if (res.ok) {
                        resetIncomeForm();
                        pushToast(t(lang, 'incomeAddedUndo'), 'success', res.createdId ? {
                          label: t(lang, 'undoBtn'),
                          onClick: () => void deleteIncome(res.createdId!),
                        } : undefined);
                      } else {
                        setIncomeError(res.error || 'Could not save income.');
                      }
                    }
                  }}
                  noValidate
                  className="space-y-2.5"
                >
                  {incomeError ? (
                    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-[#C2413B] dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
                      {incomeError}
                    </div>
                  ) : null}
                  <div>
                    <label htmlFor="income-source-input" className="mb-1 block text-xs font-semibold">
                      Income Source
                    </label>
                    <input
                      id="income-source-input"
                      type="text"
                      required
                      value={incomeSource}
                      onChange={(e) => setIncomeSource(e.target.value)}
                      placeholder="Source (e.g. Salary, Freelance)"
                      className="pb-input"
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label htmlFor="income-amount-input" className="mb-1 block text-xs font-semibold">
                        Amount ({currency === 'USD' ? '$' : '₹'})
                      </label>
                      <input
                        id="income-amount-input"
                        type="number"
                        required
                        min="0.01"
                        step="0.01"
                        value={incomeAmount}
                        onChange={(e) => setIncomeAmount(e.target.value)}
                        placeholder="e.g. 1275.50"
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="income-date-input" className="mb-1 block text-xs font-semibold">
                        Received Date
                      </label>
                      <input
                        id="income-date-input"
                        type="date"
                        required
                        value={incomeDate}
                        onChange={(e) => setIncomeDate(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label htmlFor="income-frequency-select" className="mb-1 block text-xs font-semibold">
                        Frequency
                      </label>
                      <select
                        id="income-frequency-select"
                        value={incomeFrequency}
                        onChange={(e) =>
                          setIncomeFrequency(e.target.value as 'monthly' | 'weekly' | 'one-time')
                        }
                        className="pb-input"
                      >
                        <option value="monthly">Monthly</option>
                        <option value="weekly">Weekly</option>
                        <option value="one-time">One-time</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="income-method-select" className="mb-1 block text-xs font-semibold">
                        {t(lang, 'paymentMethodLabel')}
                      </label>
                      <select
                        id="income-method-select"
                        value={incomeMethod}
                        onChange={(e) => setIncomeMethod(e.target.value as PaymentMethod)}
                        className="pb-input"
                      >
                        {PAYMENT_METHODS.map((pm) => (
                          <option key={pm.id} value={pm.id}>
                            {getPaymentMethodLabel(pm.id, lang)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button type="submit" className={editingIncomeId ? 'pb-btn-primary w-full' : 'pb-btn-secondary w-full'}>
                    {editingIncomeId ? t(lang, 'saveChangesBtn') : '+ Record Income'}
                  </button>
                </form>

                {data.incomes.length > 0 ? (
                  <ul className="max-h-56 divide-y divide-[var(--pb-border)] overflow-y-auto pt-1 pb-list-text">
                    {data.incomes.map((inc) => (
                      <li
                        key={inc.id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold">{inc.source}</div>
                          <div className="pb-secondary-text">
                            {formatShortIndianDate(inc.receivedDate, tz)} · {inc.frequency}
                            {inc.paymentMethod && inc.paymentMethod !== 'other'
                              ? ` · ${getPaymentMethodLabel(inc.paymentMethod, lang)}`
                              : ''}
                          </div>
                        </div>
                        <span className="flex items-center gap-0.5 font-bold shrink-0 tabular-nums text-[#087F5B] dark:text-emerald-300">
                          {formatMoney(inc.amount, currency)}
                          <button
                            type="button"
                            onClick={() => startEditIncome(inc)}
                            aria-label={`Edit income ${inc.source}`}
                            className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteIncome(inc)}
                            aria-label={`Delete income ${inc.source}`}
                            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#C2413B] hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>

            {/* Category Budgets */}
            <div className="pb-card p-3.5 sm:p-5 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="pb-heading-section">Category Budgets & Custom Categories</h2>
                  <p className="pb-secondary-text">
                    Optional monthly limits trigger warnings at 85% and over-limit alerts.
                  </p>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newCategoryName.trim()) return;
                    const res = await addCategory(
                      newCategoryName.trim(),
                      newCategoryLimit.trim() ? Math.max(0, Number(newCategoryLimit)) : null,
                    );
                    if (res.ok) {
                      setNewCategoryName('');
                      setNewCategoryLimit('');
                      pushToast('Custom category added.', 'success');
                    }
                  }}
                  className="flex flex-wrap items-end gap-2"
                >
                  <div className="flex-1 min-w-[130px]">
                    <label htmlFor="new-cat-name" className="mb-1 block text-xs font-semibold">
                      New category
                    </label>
                    <input
                      id="new-cat-name"
                      type="text"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="New category"
                      className="pb-input"
                    />
                  </div>
                  <div className="w-full sm:w-36">
                    <label htmlFor="new-cat-limit" className="mb-1 block text-xs font-semibold">
                      Limit ₹ (opt)
                    </label>
                    <input
                      id="new-cat-limit"
                      type="number"
                      min={0}
                      step="0.01"
                      value={newCategoryLimit}
                      onChange={(e) => setNewCategoryLimit(e.target.value)}
                      placeholder="Limit ₹"
                      className="pb-input"
                    />
                  </div>
                  <button type="submit" className="pb-btn-primary w-full sm:w-auto text-xs">
                    Add Category
                  </button>
                </form>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {data.categories.map((cat) => {
                  const spent = categorySpendMap.get(cat.name) ?? 0;
                  const limit = cat.monthlyLimit;
                  const pct =
                    limit && limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
                  const over = limit !== null && spent > limit;
                  const near = limit !== null && !over && spent >= limit * 0.85;

                  return (
                    <div
                      key={cat.id}
                      className={`rounded-xl border p-3 ${
                        over
                          ? 'border-red-300 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30'
                          : near
                            ? 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30'
                            : 'border-[var(--pb-border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold pb-list-text">{getCategoryLabel(cat.name, lang)}</span>
                        {!cat.isDefault ? (
                          <button
                            type="button"
                            onClick={() => void deleteCategory(cat.id)}
                            aria-label={`Delete ${cat.name}`}
                            className="flex h-10 w-10 items-center justify-center text-[#C2413B]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums">
                        {formatMoney(spent, currency)}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 text-xs">
                        <label htmlFor={`cat-limit-${cat.id}`} className="pb-secondary-text shrink-0">
                          Limit:
                        </label>
                        <input
                          id={`cat-limit-${cat.id}`}
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="None"
                          defaultValue={limit ?? ''}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            void updateCategoryLimit(cat.id, v ? Math.max(0, Number(v)) : null);
                          }}
                          className="pb-input min-h-[38px] w-28 px-2 py-1 text-xs"
                        />
                      </div>
                      {limit !== null ? (
                        <>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]">
                            <div
                              className={`h-full ${
                                over ? 'bg-[#C2413B]' : near ? 'bg-[#B45309]' : 'bg-[#087F5B]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {over || near ? (
                            <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#C2413B]">
                              <AlertTriangle className="h-3 w-3" />
                              {over ? 'Limit exceeded' : 'Near monthly limit'}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      <ExpenseRowDetailSheet
        expense={detailExpense}
        lang={lang}
        currency={currency}
        timeZone={tz}
        deleting={Boolean(detailExpense && deletingId === detailExpense.id)}
        onClose={() => setDetailExpense(null)}
        onEdit={(exp) => startEdit(exp)}
        onDelete={(exp) => void handleDeleteExpense(exp)}
      />
    </AppShell>
  );
};
