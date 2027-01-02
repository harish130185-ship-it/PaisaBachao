import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Download,
  FileDown,
  FileSpreadsheet,
  Lock,
  Pencil,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { QuickExpenseForm } from '@/components/expenses/QuickExpenseForm';
import { ExpenseRowDetailSheet } from '@/components/expenses/ExpenseRowDetailSheet';
import { ReviewTransactionsPanel } from '@/components/expenses/ReviewTransactionsPanel';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { buildBrandExportPrefix } from '@/config/branding';
import { useData } from '@/context/DataContext';
import { REVIEW_DRAFTS_UPDATED_EVENT, syncAndroidQueueAndLoadDrafts } from '@/lib/androidReviewSync';
import { isAndroidNotificationBridgeAvailable } from '@/lib/androidBridge';
import { loadReviewDrafts } from '@/lib/reviewTransactionsStore';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import { fromPaise, toPaise } from '@/lib/finance';
import {
  compareExpensesLatestFirst,
  currentMonthPrefix,
  formatExpenseTime,
  formatIndianDate,
  formatMoney,
  formatShortIndianDate,
  todayIso,
} from '@/lib/format';
import { exportTextFile } from '@/lib/fileExport';
import { exportReportPdfFile, printReportDocument, type PrintableReportModel } from '@/lib/pdfExport';
import {
  buildReconciledReportExport,
  buildSafeExportSlug,
  getMonthDateRange,
  matchesExpenseCategoryFilter,
  type ReportCategoryFilterState,
} from '@/lib/reportExports';
import { exportXlsxFile } from '@/lib/xlsxExport';
import { isLinkedUdharExpense } from '@/lib/udharAccounting';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import { PAYMENT_METHODS, type ExpenseEntry, type IncomeEntry, type PaymentMethod } from '@/types/domain';

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';
type ExpensesSectionTab = 'expenses' | 'review' | 'budget';

const PAGE_SIZE = 25;

export const ExpensesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isGuest } = useAuth();
  const { brand } = useBranding();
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
  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [detailExpense, setDetailExpense] = useState<ExpenseEntry | null>(null);
  const [pendingDeleteExpense, setPendingDeleteExpense] = useState<ExpenseEntry | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const formDialogRef = useRef<HTMLDivElement | null>(null);
  const formHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const formAmountInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const closeExpenseForm = () => {
    setExpenseFormOpen(false);
    setEditingExpense(null);
  };

  const { maxHeightPx: formMaxHeightPx, backdropStyle: formBackdropStyle } = useAccessibleDialog({
    open: expenseFormOpen,
    dialogRef: formDialogRef,
    initialFocusRef: editingExpense ? formAmountInputRef : formHeadingRef,
    onClose: closeExpenseForm,
  });

  useEffect(() => {
    if (searchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [searchOpen]);

  // Explicit filters (null = no filter; NEVER use magic string "ALL" so a custom category named "ALL" works safely)
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<PaymentMethod | null>(null);
  const [memberFilter, setMemberFilter] = useState<string | null>(null);

  const selectedCategoryObj = useMemo(
    () => (selectedCategoryId ? data.categories.find((c) => c.id === selectedCategoryId) ?? null : null),
    [selectedCategoryId, data.categories],
  );
  const activeCategoryFilterState: ReportCategoryFilterState = selectedCategoryObj
    ? { mode: 'specific', categoryId: selectedCategoryObj.id, categoryName: selectedCategoryObj.name }
    : { mode: 'all_categories' };

  const isEasyMode = Boolean(data.profile.easyMode);
  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    selectedCategoryObj !== null ||
    paymentMethodFilter !== null ||
    memberFilter !== null ||
    period !== 'monthly';

  const clearFilters = () => {
    setSearchTerm('');
    setSelectedCategoryId(null);
    setPaymentMethodFilter(null);
    setMemberFilter(null);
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

  const startAdd = () => {
    setEditingExpense(null);
    setSectionTab('expenses');
    setExpenseFormOpen(true);
  };

  const startEdit = (exp: ExpenseEntry) => {
    setSectionTab('expenses');
    setEditingExpense(exp);
    setExpenseFormOpen(true);
  };

  const handleDeleteExpense = async (exp: ExpenseEntry) => {
    setPendingDeleteExpense(null);
    setDeletingId(exp.id);
    const snapshot = { ...exp };
    const res = await deleteExpense(exp.id);
    setDeletingId(null);
    if (res.ok) {
      if (editingExpense?.id === exp.id) {
        closeExpenseForm();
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
        if (
          activeCategoryFilterState.mode === 'specific' &&
          !matchesExpenseCategoryFilter(e, activeCategoryFilterState, data.categories)
        ) {
          return false;
        }
        if (paymentMethodFilter !== null && (e.paymentMethod ?? 'other') !== paymentMethodFilter) {
          return false;
        }
        if (memberFilter !== null && e.memberLabel !== memberFilter) return false;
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
      .sort((a, b) => compareExpensesLatestFirst(a, b, tz));
  }, [data.expenses, data.categories, period, today, monthPrefix, activeCategoryFilterState, paymentMethodFilter, memberFilter, searchTerm, tz]);

  const visibleExpenses = filteredExpenses.slice(0, visibleLimit);

  // Integer-paise SIGNED net spending (refunds subtract; negative = refund credit surplus;
  // transfers, goal contributions, Udhar & CC payments excluded).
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
    return fromPaise(netPaise);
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

  const buildExpensesExportBundle = () => {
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

    const isFiltered =
      selectedCategoryObj !== null ||
      paymentMethodFilter !== null ||
      memberFilter !== null ||
      Boolean(searchTerm.trim());
    const activeFilterLabel = [
      selectedCategoryObj ? `Category: ${selectedCategoryObj.name}` : null,
      paymentMethodFilter ? `Payment: ${getPaymentMethodLabel(paymentMethodFilter, lang)}` : null,
      memberFilter ? `Member: ${memberFilter}` : null,
      searchTerm.trim() ? `Search: ${searchTerm.trim()}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const bundle = buildReconciledReportExport({
      startDate,
      endDate,
      expenses: data.expenses,
      incomes: isFiltered ? [] : data.incomes,
      goals: isFiltered ? [] : data.goals,
      categories: data.categories,
      budgetAmount: !isFiltered && period === 'monthly' ? data.profile.monthlyBudget : null,
      categoryFilterState: activeCategoryFilterState,
      paymentMethodFilter,
      memberFilter,
      searchTerm: searchTerm.trim() || null,
      filteredMode: isFiltered,
      filterLabel: activeFilterLabel || null,
      timeZone: tz,
    });
    const suffix = isFiltered
      ? `-${buildSafeExportSlug(selectedCategoryObj ? selectedCategoryObj.name : 'filtered', 'filtered')}`
      : '';
    return { bundle, startDate, endDate, isFiltered, activeFilterLabel, suffix };
  };

  const buildExpensesPrintModel = (): PrintableReportModel => {
    const { bundle, startDate, endDate, activeFilterLabel } = buildExpensesExportBundle();
    return {
      brandName: brand.displayName,
      title: t(lang, 'expenses'),
      dateRangeLabel: period === 'all' ? 'All Dates' : `${formatIndianDate(startDate, tz)} – ${formatIndianDate(endDate, tz)}`,
      startDate,
      endDate,
      generatedAtLabel: formatIndianDate(today, tz),
      filterLabel: activeFilterLabel || null,
      currency,
      lang,
      bundle,
    };
  };

  const handleExportCsv = async () => {
    const { bundle, isFiltered, suffix } = buildExpensesExportBundle();
    const res = await exportTextFile({
      fileName: `${buildBrandExportPrefix(brand)}-transactions-${period}${suffix}-${today}.csv`,
      content: bundle.csvText,
      mimeType: 'text/csv;charset=utf-8;',
      action: 'save',
      addUtf8Bom: true,
    });
    if (res.ok) {
      pushToast(
        isFiltered
          ? 'Filtered CSV exported (selected records only; income & unrelated entries excluded).'
          : 'Reconciled CSV report exported.',
        'success',
      );
    } else if (!res.cancelled) {
      pushToast(res.error || 'Could not export CSV.', 'error');
    }
  };

  const handleExportXlsx = async () => {
    const { bundle, isFiltered, suffix } = buildExpensesExportBundle();
    const sheetTitle = selectedCategoryObj ? selectedCategoryObj.name : 'Transactions';
    const res = await exportXlsxFile(
      `${buildBrandExportPrefix(brand)}-transactions-${period}${suffix}-${today}.xlsx`,
      sheetTitle,
      bundle.xlsxRows,
      'save',
    );
    if (res.ok) {
      pushToast(
        isFiltered
          ? 'Filtered Excel (.xlsx) exported.'
          : 'Reconciled Excel (.xlsx) exported.',
        'success',
      );
    } else if (!res.cancelled) {
      pushToast(res.error || 'Could not export Excel file.', 'error');
    }
  };

  const handleExportPdf = async () => {
    const { suffix } = buildExpensesExportBundle();
    const res = await exportReportPdfFile({
      fileName: `${buildBrandExportPrefix(brand)}-transactions-${period}${suffix}-${today}.pdf`,
      model: buildExpensesPrintModel(),
      action: 'save',
    });
    if (res.ok) {
      pushToast('PDF exported successfully.', 'success');
    } else if (!res.cancelled) {
      pushToast(res.error || 'Could not generate PDF.', 'error');
    }
  };

  const handlePrint = async () => {
    const res = await printReportDocument(buildExpensesPrintModel());
    if (!res.ok) {
      pushToast(res.error || 'Could not open print preview.', 'error');
    }
  };

  return (
    <AppShell>
      <div className="space-y-2.5 sm:space-y-3">
        {/* Slim List-First Header: Title + Search + Filter + Add */}
        <div className="no-print flex items-center justify-between gap-2">
          <h1 className="pb-heading-screen min-w-0 truncate">{t(lang, 'expenses')}</h1>

          <div className="flex shrink-0 items-center gap-1">
            {sectionTab === 'expenses' ? (
              <>
                <button
                  type="button"
                  onClick={() => setSearchOpen((v) => !v)}
                  aria-label="Search transactions"
                  aria-expanded={searchOpen}
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                    searchOpen || searchTerm.trim()
                      ? 'border-[var(--pb-primary)] bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]'
                      : 'border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]'
                  }`}
                >
                  <Search className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setFilterOpen((v) => !v)}
                  aria-label="Filter transactions"
                  aria-expanded={filterOpen}
                  className={`relative inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                    filterOpen || selectedCategoryObj !== null || paymentMethodFilter !== null || memberFilter !== null || period !== 'monthly'
                      ? 'border-[var(--pb-primary)] bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]'
                      : 'border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]'
                  }`}
                >
                  <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
                  {selectedCategoryObj !== null || paymentMethodFilter !== null || memberFilter !== null || period !== 'monthly' ? (
                    <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--pb-primary)]" aria-hidden="true" />
                  ) : null}
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={startAdd}
              aria-label={t(lang, 'addExpenseAction')}
              className="inline-flex h-11 items-center justify-center gap-1 rounded-xl bg-[var(--pb-primary)] px-3 text-xs sm:text-sm font-bold text-[var(--pb-on-primary)] shadow-sm hover:bg-[var(--pb-primary-dark)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* Compact Section Tabs: Expenses | Review (with pending badge) | Budgets */}
        <div className="no-print flex items-center justify-between gap-2 border-b border-[var(--pb-border)] pb-2">
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
            {(
              [
                ['expenses', lang === 'hi' ? 'खर्च' : lang === 'hg' ? 'Kharcha' : lang === 'gu' ? 'ખર્ચ' : 'Expenses'],
                [
                  'review',
                  lang === 'hi' ? 'रिव्यू' : lang === 'hg' ? 'Review' : lang === 'gu' ? 'રિવ્યૂ' : 'Review',
                ],
                [
                  'budget',
                  lang === 'hi'
                    ? 'बजट व आय'
                    : lang === 'hg'
                      ? 'Budget'
                      : lang === 'gu'
                        ? 'બજેટ અને આવક'
                        : 'Budgets',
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
                aria-label={key === 'review' ? `${t(lang, 'reviewTabLabel')}${pendingReviewCount > 0 ? ` (${pendingReviewCount})` : ''}` : label}
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                  sectionTab === key
                    ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                    : 'border border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-[var(--pb-surface-muted)]'
                }`}
              >
                <span>{label}</span>
                {key === 'review' && pendingReviewCount > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold leading-none ${
                      sectionTab === key
                        ? 'bg-[var(--pb-on-primary)] text-[var(--pb-primary)]'
                        : 'bg-amber-100 text-[#B45309] dark:bg-amber-950/70 dark:text-amber-200'
                    }`}
                  >
                    {pendingReviewCount}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {sectionTab === 'expenses' ? (
            <div className="hidden sm:flex shrink-0 items-center gap-2 text-xs text-[var(--pb-text-secondary)]">
              <span
                className={`font-bold tabular-nums ${
                  periodTotal < 0
                    ? 'text-[#087F5B] dark:text-emerald-300'
                    : 'text-[var(--pb-text-primary)]'
                }`}
              >
                {periodTotal < 0
                  ? `−${formatMoney(Math.abs(periodTotal), currency)}`
                  : formatMoney(periodTotal, currency)}
              </span>
              <span>· {filteredExpenses.length}</span>
            </div>
          ) : null}
        </div>

        {sectionTab === 'review' ? (
          <ReviewTransactionsPanel onPendingCountChange={setPendingReviewCount} />
        ) : sectionTab === 'expenses' ? (
          <>
            {/* Collapsible Search Bar */}
            {searchOpen || searchTerm.trim() ? (
              <div className="no-print flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pb-text-secondary)]" aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    id="expenses-search"
                    type="search"
                    aria-label="Search transactions"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search description, category, notes..."
                    className="pb-input pl-8"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSearchOpen(false);
                  }}
                  aria-label="Close search"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-[var(--pb-surface-muted)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {/* Collapsible Filters & Export Panel */}
            {filterOpen ? (
              <div className="no-print pb-card p-3 space-y-2.5">
                <div className="flex flex-wrap gap-1">
                  {(['daily', 'weekly', 'monthly', 'yearly', 'all'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPeriod(p);
                        setVisibleLimit(PAGE_SIZE);
                      }}
                      className={`min-h-[38px] rounded-lg px-2.5 text-xs font-bold capitalize ${
                        period === p
                          ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                          : 'border border-[var(--pb-border)] bg-[var(--pb-surface)]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <select
                    aria-label="Filter by category"
                    value={selectedCategoryId ?? ''}
                    onChange={(e) => setSelectedCategoryId(e.target.value ? e.target.value : null)}
                    className="pb-input"
                  >
                    <option value="">All categories</option>
                    {data.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {getCategoryLabel(c.name, lang)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by payment method"
                    value={paymentMethodFilter ?? ''}
                    onChange={(e) =>
                      setPaymentMethodFilter(e.target.value ? (e.target.value as PaymentMethod) : null)
                    }
                    className="pb-input"
                  >
                    <option value="">All payment methods</option>
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm.id} value={pm.id}>
                        {getPaymentMethodLabel(pm.id, lang)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by family member"
                    value={memberFilter ?? ''}
                    onChange={(e) => setMemberFilter(e.target.value ? e.target.value : null)}
                    className="pb-input"
                  >
                    <option value="">All family members</option>
                    {data.localFamilyLabels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--pb-border)]">
                  <div className="flex flex-wrap gap-1.5">
                    <Link to="/app/reports" className="pb-btn-secondary min-h-[38px] px-2.5 text-xs">
                      <BarChart3 className="h-3.5 w-3.5 text-[var(--pb-primary-text)]" /> {t(lang, 'reports')}
                    </Link>
                    <button type="button" onClick={() => void handleExportXlsx()} className="pb-btn-secondary min-h-[38px] px-2.5 text-xs">
                      <FileSpreadsheet className="h-3.5 w-3.5" /> XLSX
                    </button>
                    <button type="button" onClick={() => void handleExportCsv()} className="pb-btn-secondary min-h-[38px] px-2.5 text-xs">
                      <Download className="h-3.5 w-3.5" /> CSV
                    </button>
                    <button type="button" onClick={() => void handleExportPdf()} className="pb-btn-secondary min-h-[38px] px-2.5 text-xs">
                      <FileDown className="h-3.5 w-3.5" /> PDF
                    </button>
                    <button type="button" onClick={() => void handlePrint()} className="pb-btn-secondary min-h-[38px] px-2.5 text-xs">
                      <Printer className="h-3.5 w-3.5" /> Print
                    </button>
                  </div>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="text-xs font-bold text-[var(--pb-primary-text)] hover:underline"
                    >
                      {t(lang, 'clearFilters')}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* History List Immediately Below Header */}
            <div className={`pb-card ${isEasyMode ? 'p-3.5 sm:p-5 space-y-3' : 'px-1.5 py-1.5 sm:p-4 space-y-1.5'}`}>
              <div className="flex items-center justify-between gap-2 px-1 sm:hidden text-[12px] text-[var(--pb-text-secondary)]">
                <span className="capitalize">{period} · {filteredExpenses.length} entries</span>
                <span
                  className={`font-bold tabular-nums ${
                    periodTotal < 0
                      ? 'text-[#087F5B] dark:text-emerald-300'
                      : 'text-[var(--pb-text-primary)]'
                  }`}
                >
                  {periodTotal < 0
                    ? `−${formatMoney(Math.abs(periodTotal), currency)}`
                    : formatMoney(periodTotal, currency)}
                </span>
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
                  {/* Mobile List: 1-line compact rows in Normal Mode; larger cards in Easy Mode */}
                  <ul
                    className={`md:hidden ${isEasyMode ? 'space-y-2.5' : 'divide-y divide-[var(--pb-border)]'}`}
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

                      if (isEasyMode) {
                        return (
                          <li
                            key={exp.id}
                            className="rounded-2xl border border-[var(--pb-border)] p-3.5 space-y-2"
                          >
                            <button
                              type="button"
                              onClick={() => setDetailExpense(exp)}
                              className="block w-full min-w-0 space-y-2 text-left"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${getCategoryAccentClass(exp.category)}`}
                                  >
                                    <Icon className="h-5 w-5" aria-hidden="true" />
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
                                {formatExpenseTime(exp, tz)
                                  ? ` · ${formatExpenseTime(exp, tz)}`
                                  : ''}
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
                            <div className="no-print flex items-center justify-end gap-1 border-t border-[var(--pb-border)] pt-2">
                              {isLinkedUdharExpense(exp) ? (
                                <Link
                                  to="/app/accounts?tab=udhar"
                                  className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
                                >
                                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{t(lang, 'manageInUdharBtn')}</span>
                                </Link>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEdit(exp)}
                                    aria-label={`Edit ${exp.description}`}
                                    className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--pb-border)] px-3 text-sm font-semibold hover:bg-[var(--pb-surface-muted)]"
                                  >
                                    <Pencil className="h-4 w-4" aria-hidden="true" />
                                    <span>{t(lang, 'editBtn')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingId === exp.id}
                                    onClick={() => setPendingDeleteExpense(exp)}
                                    aria-label={`Delete ${exp.description}`}
                                    className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-semibold text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:hover:bg-red-950/40"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    <span>{t(lang, 'deleteBtn')}</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      }

                      // Normal Mode: ONE compact line: [icon] Sabzi · 21 Dec     ₹240   [Edit] [Delete]
                      return (
                        <li key={exp.id} className="flex items-center min-w-0">
                          <button
                            type="button"
                            onClick={() => setDetailExpense(exp)}
                            className="flex min-h-[46px] min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1 pl-1 pr-1 text-left hover:bg-[var(--pb-surface-muted)]/60"
                          >
                            <Icon
                              className="h-4 w-4 shrink-0 text-[var(--pb-text-secondary)]"
                              aria-hidden="true"
                            />
                            <span className="flex min-w-0 flex-1 items-baseline gap-1">
                              <span className="min-w-0 truncate text-[13.5px] font-medium leading-tight text-[var(--pb-text-primary)]">
                                {exp.description}
                              </span>
                              <span className="shrink-0 whitespace-nowrap text-[12px] leading-tight text-[var(--pb-text-secondary)] tabular-nums">
                                · {formatShortIndianDate(exp.date, tz)}
                              </span>
                              {exp.syncStatus === 'pending' ? (
                                <span
                                  aria-label={t(lang, 'waitingInternet')}
                                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#B45309] align-middle"
                                />
                              ) : null}
                            </span>
                            <span
                              className={`ml-1 shrink-0 whitespace-nowrap text-right text-[13px] font-bold tabular-nums ${amountColor}`}
                            >
                              {amountPrefix}
                              {formatMoney(exp.amount, currency)}
                            </span>
                          </button>

                          <div className="no-print flex shrink-0 items-center">
                            {isLinkedUdharExpense(exp) ? (
                              <Link
                                to="/app/accounts?tab=udhar"
                                aria-label={t(lang, 'manageInUdharBtn')}
                                title={t(lang, 'udharProtectedNotice')}
                                className="inline-flex h-[44px] items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-amber-800 hover:bg-amber-50 dark:text-amber-200 dark:hover:bg-amber-950/40"
                              >
                                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Udhar</span>
                              </Link>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEdit(exp)}
                                  aria-label={`Edit ${exp.description}`}
                                  className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                                >
                                  <Pencil className="h-4 w-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === exp.id}
                                  onClick={() => setPendingDeleteExpense(exp)}
                                  aria-label={`Delete ${exp.description}`}
                                  className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>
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
                                <div>{formatIndianDate(exp.date, tz)}</div>
                                {formatExpenseTime(exp, tz) ? (
                                  <div className="text-[11px] font-normal text-[var(--pb-text-secondary)]">
                                    {formatExpenseTime(exp, tz)}
                                  </div>
                                ) : null}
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
                                {isLinkedUdharExpense(exp) ? (
                                  <Link
                                    to="/app/accounts?tab=udhar"
                                    title={t(lang, 'udharProtectedNotice')}
                                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
                                  >
                                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                    Udhar Khata
                                  </Link>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => startEdit(exp)}
                                      aria-label={`Edit ${exp.description}`}
                                      className="mr-0.5 inline-flex h-[44px] w-[44px] items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                                    >
                                      <Pencil className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingId === exp.id}
                                      onClick={() => setPendingDeleteExpense(exp)}
                                      aria-label={`Delete ${exp.description}`}
                                      className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-lg text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                                    >
                                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  </>
                                )}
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
                    {editingIncomeId
                      ? lang === 'hi'
                        ? 'आय बदलें'
                        : lang === 'gu'
                          ? 'આવક બદલો'
                          : lang === 'hg'
                            ? 'Income Edit Karein'
                            : 'Edit Income Entry'
                      : lang === 'hi'
                        ? 'आय प्रबंधन'
                        : lang === 'gu'
                          ? 'આવક વ્યવસ્થાપન'
                          : lang === 'hg'
                            ? 'Income Management'
                            : 'Income Management'}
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
                            <Pencil className="h-4 w-4" aria-hidden="true" />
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
                                over ? 'bg-[#C2413B]' : near ? 'bg-[#B45309]' : 'bg-[var(--pb-primary)]'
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

      {/* Accessible Add / Edit Expense Form Sheet (reuses QuickExpenseForm) */}
      {expenseFormOpen ? (
        <div
          style={formBackdropStyle}
          className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
          onClick={closeExpenseForm}
        >
          <div
            ref={formDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={editingExpense ? 'Edit Expense' : t(lang, 'addExpenseAction')}
            tabIndex={-1}
            style={formMaxHeightPx ? { maxHeight: `${formMaxHeightPx}px` } : undefined}
            className="flex w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface)] shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pb-focus-ring)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pb-border)] px-4 py-2.5">
              <h2
                ref={formHeadingRef}
                tabIndex={-1}
                className="pb-heading-section focus:outline-none"
              >
                {editingExpense
                  ? lang === 'hi'
                    ? 'खर्च बदलें'
                    : lang === 'hg'
                      ? 'Expense Edit Karein'
                      : 'Edit Expense'
                  : t(lang, 'addExpenseAction')}
              </h2>
              <button
                type="button"
                onClick={closeExpenseForm}
                aria-label={t(lang, 'closeBtn')}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <QuickExpenseForm
                key={editingExpense?.id ?? 'new'}
                editingExpense={editingExpense}
                onCancelEdit={closeExpenseForm}
                onSaved={closeExpenseForm}
                autoFocusAmount={Boolean(editingExpense)}
                compactHeader
                pinFooter
                amountInputRef={formAmountInputRef}
              />
            </div>
          </div>
        </div>
      ) : null}

      <ExpenseRowDetailSheet
        expense={detailExpense}
        lang={lang}
        currency={currency}
        timeZone={tz}
        deleting={Boolean(detailExpense && deletingId === detailExpense.id)}
        onClose={() => setDetailExpense(null)}
        onEdit={(exp) => startEdit(exp)}
        onDelete={(exp) => setPendingDeleteExpense(exp)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteExpense)}
        title={
          lang === 'hi'
            ? 'यह एंट्री हटाएं?'
            : lang === 'hg'
              ? 'Ye transaction delete karein?'
              : 'Delete transaction?'
        }
        description={
          pendingDeleteExpense
            ? lang === 'hi'
              ? `"${pendingDeleteExpense.description}" (${formatMoney(pendingDeleteExpense.amount, currency)}) हट जाएगा। हटाने के तुरंत बाद Undo कर सकते हैं।`
              : lang === 'hg'
                ? `"${pendingDeleteExpense.description}" (${formatMoney(pendingDeleteExpense.amount, currency)}) delete ho jayega. Baad mein Undo kar sakte hain.`
                : `Delete "${pendingDeleteExpense.description}" (${formatMoney(pendingDeleteExpense.amount, currency)})? You can undo right after deleting.`
            : ''
        }
        confirmLabel={t(lang, 'deleteBtn')}
        cancelLabel={lang === 'hi' ? 'रद्द करें' : lang === 'gu' ? 'રદ કરો' : 'Cancel'}
        destructive
        onCancel={() => setPendingDeleteExpense(null)}
        onConfirm={() => {
          if (pendingDeleteExpense) {
            void handleDeleteExpense(pendingDeleteExpense);
          }
        }}
      />
    </AppShell>
  );
};
