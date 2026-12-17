import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Download,
  Edit3,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { QuickExpenseForm } from '@/components/expenses/QuickExpenseForm';
import { ReviewTransactionsPanel } from '@/components/expenses/ReviewTransactionsPanel';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { REVIEW_DRAFTS_UPDATED_EVENT, syncAndroidQueueAndLoadDrafts } from '@/lib/androidReviewSync';
import { isAndroidNotificationBridgeAvailable } from '@/lib/androidBridge';
import { loadReviewDrafts } from '@/lib/reviewTransactionsStore';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import { fromPaise, toPaise } from '@/lib/finance';
import {
  csvEscape,
  currentMonthPrefix,
  downloadTextFile,
  formatIndianDate,
  formatMoney,
  todayIso,
} from '@/lib/format';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import type { ExpenseEntry } from '@/types/domain';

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
    deleteIncome,
    deleteExpense,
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
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Filters
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [memberFilter, setMemberFilter] = useState('ALL');

  // Budget & Category Form (synced properly with async data hydration!)
  const [budgetInput, setBudgetInput] = useState(String(data.profile.monthlyBudget));
  useEffect(() => {
    setBudgetInput(String(data.profile.monthlyBudget));
  }, [data.profile.monthlyBudget]);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryLimit, setNewCategoryLimit] = useState('');

  // Income Form
  const [incomeSource, setIncomeSource] = useState('');
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeFrequency, setIncomeFrequency] = useState<'monthly' | 'weekly' | 'one-time'>(
    'monthly',
  );

  const startEdit = (exp: ExpenseEntry) => {
    setSectionTab('expenses');
    setEditingExpense(exp);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteExpense = async (exp: ExpenseEntry) => {
    setDeletingId(exp.id);
    const res = await deleteExpense(exp.id);
    setDeletingId(null);
    if (res.ok) {
      if (editingExpense?.id === exp.id) {
        setEditingExpense(null);
      }
      pushToast(t(lang, 'expenseDeletedConfirm'), 'info');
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
          const q = searchTerm.toLowerCase();
          if (
            !e.description.toLowerCase().includes(q) &&
            !e.category.toLowerCase().includes(q) &&
            !e.memberLabel.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data.expenses, period, today, monthPrefix, categoryFilter, memberFilter, searchTerm]);

  const visibleExpenses = filteredExpenses.slice(0, visibleLimit);

  // Integer-paise net spending (refunds subtract, transfers/goal_contributions excluded)
  const periodTotal = useMemo(() => {
    let netPaise = 0;
    for (const e of filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx === 'transfer' || tx === 'goal_contribution') continue;
      if (tx === 'refund') netPaise -= toPaise(e.amount);
      else netPaise += toPaise(e.amount);
    }
    return fromPaise(Math.max(0, netPaise));
  }, [filteredExpenses]);

  const currentMonthExpenses = data.expenses.filter(
    (e) => e.date.startsWith(monthPrefix) && (e.transactionType ?? 'expense') === 'expense',
  );

  const categorySpendMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of currentMonthExpenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + toPaise(e.amount));
    }
    const rupeeMap = new Map<string, number>();
    for (const [k, v] of map.entries()) rupeeMap.set(k, fromPaise(v));
    return rupeeMap;
  }, [currentMonthExpenses]);

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Description',
      'Category',
      'Type',
      'PaymentMethod',
      'Member',
      'Amount',
      'Visibility',
      'Recurring',
    ];
    const rows = filteredExpenses.map((e) =>
      [
        csvEscape(e.date),
        csvEscape(e.description),
        csvEscape(e.category),
        csvEscape(e.transactionType || 'expense'),
        csvEscape(e.paymentMethod || 'other'),
        csvEscape(e.memberLabel),
        csvEscape(e.amount.toFixed(2)),
        csvEscape(e.visibility),
        csvEscape(e.isRecurring ? e.recurrenceInterval || 'yes' : 'no'),
      ].join(','),
    );
    downloadTextFile(
      `paisabachao-expenses-${period}-${today}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8;',
    );
    pushToast('CSV expense report downloaded.', 'success');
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
            <div className="pb-card p-4 sm:p-6 space-y-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 className="pb-heading-section tabular-nums">
                    {t(lang, 'totalExpenses')}: {formatMoney(periodTotal, currency)}
                  </h2>
                  <p className="text-xs text-[var(--pb-text-secondary)]">
                    Showing {visibleExpenses.length} of {filteredExpenses.length} entries
                  </p>
                </div>

                <div className="no-print flex flex-wrap gap-1.5">
                  {(['daily', 'weekly', 'monthly', 'yearly', 'all'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPeriod(p);
                        setVisibleLimit(PAGE_SIZE);
                      }}
                      className={`min-h-[44px] rounded-xl px-3.5 text-xs font-bold capitalize ${
                        period === p
                          ? 'bg-[#087F5B] text-white'
                          : 'border border-[var(--pb-border)]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="no-print grid gap-3 sm:grid-cols-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pb-text-secondary)]" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search description..."
                    className="pb-input pl-9"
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
                ) : (
                  <EmptyState
                    icon={Search}
                    title={t(lang, 'noExpensesTitle')}
                    description={t(lang, 'noExpensesDesc')}
                  />
                )
              ) : (
                <>
                  {/* Mobile Card List */}
                  <ul className="space-y-2.5 md:hidden">
                    {visibleExpenses.map((exp) => {
                      const Icon = getCategoryIcon(exp.category);
                      const isRefund = exp.transactionType === 'refund';
                      return (
                        <li
                          key={exp.id}
                          className="rounded-2xl border border-[var(--pb-border)] p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${getCategoryAccentClass(exp.category)}`}
                              >
                                <Icon className="h-5 w-5" />
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold break-words">{exp.description}</div>
                                <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
                                  {getCategoryLabel(exp.category, lang)} • {formatIndianDate(exp.date, tz)}
                                  {exp.paymentMethod && exp.paymentMethod !== 'other'
                                    ? ` • ${getPaymentMethodLabel(exp.paymentMethod, lang)}`
                                    : ''}
                                  {exp.memberLabel ? ` • ${exp.memberLabel}` : ''}
                                </div>
                                {exp.syncStatus === 'pending' ? (
                                  <span className="mt-1 inline-block rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-[#B45309]">
                                    {t(lang, 'waitingInternet')}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div
                              className={`shrink-0 text-right font-extrabold tabular-nums text-base ${
                                isRefund ? 'text-[#087F5B]' : ''
                              }`}
                            >
                              {isRefund ? '+' : ''}
                              {formatMoney(exp.amount, currency)}
                            </div>
                          </div>

                          <div className="no-print mt-2.5 flex items-center justify-end gap-2 border-t border-[var(--pb-border)] pt-2">
                            <button
                              type="button"
                              onClick={() => startEdit(exp)}
                              aria-label={`Edit ${exp.description}`}
                              className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                            >
                              <Edit3 className="h-4 w-4" /> Edit
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === exp.id}
                              onClick={() => void handleDeleteExpense(exp)}
                              aria-label={`Delete ${exp.description}`}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-bold text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:border-red-900"
                            >
                              <Trash2 className="h-4 w-4" /> Delete
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-[var(--pb-border)] text-xs uppercase text-[var(--pb-text-secondary)]">
                          <th className="py-3 pr-3">Date</th>
                          <th className="py-3 pr-3">Description</th>
                          <th className="py-3 pr-3">Category</th>
                          <th className="py-3 pr-3">Method</th>
                          <th className="py-3 pr-3">Member</th>
                          <th className="py-3 pr-3 text-right">Amount</th>
                          <th className="no-print py-3 pl-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--pb-border)]">
                        {visibleExpenses.map((exp) => (
                          <tr key={exp.id}>
                            <td className="py-3 pr-3 whitespace-nowrap">
                              {formatIndianDate(exp.date, tz)}
                            </td>
                            <td className="py-3 pr-3 font-semibold">
                              {exp.description}
                              {exp.transactionType === 'refund' ? (
                                <span className="ml-2 rounded bg-[#E8F8F0] px-1.5 py-0.5 text-[10px] font-bold text-[#087F5B]">
                                  Refund
                                </span>
                              ) : exp.transactionType === 'transfer' ? (
                                <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#2563EB]">
                                  Transfer
                                </span>
                              ) : null}
                            </td>
                            <td className="py-3 pr-3">{getCategoryLabel(exp.category, lang)}</td>
                            <td className="py-3 pr-3">
                              {getPaymentMethodLabel(exp.paymentMethod || 'other', lang)}
                            </td>
                            <td className="py-3 pr-3">{exp.memberLabel}</td>
                            <td className="py-3 pr-3 text-right font-bold tabular-nums">
                              {exp.transactionType === 'refund' ? '+' : ''}
                              {formatMoney(exp.amount, currency)}
                            </td>
                            <td className="no-print py-3 pl-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => startEdit(exp)}
                                aria-label={`Edit ${exp.description}`}
                                className="mr-1 inline-flex h-11 w-11 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === exp.id}
                                onClick={() => void handleDeleteExpense(exp)}
                                aria-label={`Delete ${exp.description}`}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#C2413B] hover:bg-red-50 disabled:opacity-50"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {filteredExpenses.length > visibleLimit ? (
                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                        className="pb-btn-secondary text-sm"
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
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await updateProfile({
                    monthlyBudget: Math.max(0, Number(budgetInput) || 0),
                  });
                  if (res.ok) pushToast('Monthly budget updated.', 'success');
                }}
                className="pb-card p-5 space-y-3"
              >
                <h2 className="pb-heading-section">Monthly Household Budget</h2>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className="pb-input"
                />
                <button type="submit" className="pb-btn-primary w-full">
                  Set Budget
                </button>
              </form>

              <div className="pb-card p-5 space-y-3">
                <h2 className="pb-heading-section">Income Management</h2>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const val = Number(incomeAmount);
                    if (!incomeSource.trim() || !Number.isFinite(val) || val <= 0) return;
                    const res = await addIncome({
                      source: incomeSource.trim(),
                      amount: val,
                      frequency: incomeFrequency,
                      receivedDate: today,
                    });
                    if (res.ok) {
                      setIncomeSource('');
                      setIncomeAmount('');
                      pushToast('Income recorded.', 'success');
                    }
                  }}
                  className="space-y-2.5"
                >
                  <input
                    type="text"
                    value={incomeSource}
                    onChange={(e) => setIncomeSource(e.target.value)}
                    placeholder="Source (e.g. Salary, Freelance)"
                    className="pb-input"
                  />
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={incomeAmount}
                      onChange={(e) => setIncomeAmount(e.target.value)}
                      placeholder="Amount ₹"
                      className="pb-input flex-1 min-w-[120px]"
                    />
                    <select
                      value={incomeFrequency}
                      onChange={(e) =>
                        setIncomeFrequency(e.target.value as 'monthly' | 'weekly' | 'one-time')
                      }
                      className="pb-input sm:w-36"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="one-time">One-time</option>
                    </select>
                  </div>
                  <button type="submit" className="pb-btn-secondary w-full">
                    + Record Income
                  </button>
                </form>

                {data.incomes.length > 0 ? (
                  <ul className="max-h-40 space-y-1.5 overflow-y-auto text-xs pt-2">
                    {data.incomes.map((inc) => (
                      <li
                        key={inc.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--pb-surface-muted)] px-3 py-2"
                      >
                        <span className="truncate pr-2">
                          {inc.source} ({inc.frequency})
                        </span>
                        <span className="flex items-center gap-1 font-bold shrink-0">
                          {formatMoney(inc.amount, currency)}
                          <button
                            type="button"
                            onClick={() => void deleteIncome(inc.id)}
                            aria-label="Delete income"
                            className="flex h-10 w-10 items-center justify-center text-[#C2413B]"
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
            <div className="pb-card p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="pb-heading-section">Category Budgets & Custom Categories</h2>
                  <p className="text-xs text-[var(--pb-text-secondary)]">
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
                  className="flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="New category"
                    className="pb-input flex-1 min-w-[140px]"
                  />
                  <input
                    type="number"
                    min={0}
                    value={newCategoryLimit}
                    onChange={(e) => setNewCategoryLimit(e.target.value)}
                    placeholder="Limit ₹ (optional)"
                    className="pb-input w-full sm:w-36"
                  />
                  <button type="submit" className="pb-btn-primary w-full sm:w-auto text-xs">
                    Add Category
                  </button>
                </form>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
                      className={`rounded-2xl border p-3.5 ${
                        over
                          ? 'border-red-300 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30'
                          : near
                            ? 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30'
                            : 'border-[var(--pb-border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{getCategoryLabel(cat.name, lang)}</span>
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
                      <div className="mt-1 text-base font-extrabold tabular-nums">
                        {formatMoney(spent, currency)}
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span className="text-[var(--pb-text-secondary)]">Limit:</span>
                        <input
                          type="number"
                          min={0}
                          placeholder="None"
                          defaultValue={limit ?? ''}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            void updateCategoryLimit(cat.id, v ? Math.max(0, Number(v)) : null);
                          }}
                          className="pb-input min-h-[40px] w-28 px-2.5 py-1 text-xs"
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
                            <div className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-[#C2413B]">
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
    </AppShell>
  );
};
