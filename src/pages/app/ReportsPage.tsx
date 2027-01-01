import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Landmark,
  Pencil,
  PieChart,
  Printer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { ExpenseRowDetailSheet } from '@/components/expenses/ExpenseRowDetailSheet';
import { QuickExpenseForm } from '@/components/expenses/QuickExpenseForm';
import { useBranding } from '@/context/BrandingContext';
import { buildBrandExportPrefix } from '@/config/branding';
import { useData } from '@/context/DataContext';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import {
  computeAccountBalances,
  computeDateRangeSummary,
  computeNetWorth,
  computeUdharSummary,
  fromPaise,
  getIndianFinancialYearRange,
  resolveMonthlyBudget,
  toPaise,
} from '@/lib/finance';
import {
  compareExpensesLatestFirst,
  currentMonthPrefix,
  downloadTextFile,
  formatExpenseTime,
  formatIndianDate,
  formatMoney,
  formatMoneyClean,
  formatShortIndianDate,
  todayIso,
} from '@/lib/format';
import { buildReconciledReportExport, getMonthDateRange } from '@/lib/reportExports';
import { downloadXlsxFile } from '@/lib/xlsxExport';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import type { CurrencyCode, ExpenseEntry, LanguageCode } from '@/types/domain';

const CategoryBreakdownChart = lazy(() =>
  import('@/components/charts/SpendingCharts').then((m) => ({ default: m.CategoryBreakdownChart })),
);
const MonthlyComparisonChart = lazy(() =>
  import('@/components/charts/SpendingCharts').then((m) => ({ default: m.MonthlyComparisonChart })),
);

type RangePreset =
  | 'today'
  | 'yesterday'
  | 'week'
  | 'last_week'
  | 'month'
  | 'last_month'
  | 'fy'
  | 'cal_year'
  | 'custom';

type ReportViewTab = 'overview' | 'accounts_worth' | 'people_merchants' | 'calendar';

function isNonSpendTx(tx: ExpenseEntry['transactionType']): boolean {
  return (
    tx === 'transfer' ||
    tx === 'cc_payment' ||
    tx === 'goal_contribution' ||
    tx === 'loan_given' ||
    tx === 'loan_received' ||
    tx === 'loan_repayment'
  );
}

function shiftDate(iso: string, deltaDays: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function getLastMonthRange(today: string): { start: string; end: string; prefix: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const firstPrev = new Date(Date.UTC(y, m - 1, 1));
  const lastPrev = new Date(Date.UTC(y, m, 0));
  const start = firstPrev.toISOString().slice(0, 10);
  const end = lastPrev.toISOString().slice(0, 10);
  return { start, end, prefix: start.slice(0, 7) };
}

interface ReportTransactionRowProps {
  expense: ExpenseEntry;
  lang: LanguageCode;
  currency: CurrencyCode;
  timeZone: string;
  easyMode: boolean;
  deleting: boolean;
  onSelect: (expense: ExpenseEntry) => void;
  onEdit: (expense: ExpenseEntry) => void;
  onDelete: (expense: ExpenseEntry) => void;
}

const ReportTransactionRow: React.FC<ReportTransactionRowProps> = ({
  expense,
  lang,
  currency,
  timeZone,
  easyMode,
  deleting,
  onSelect,
  onEdit,
  onDelete,
}) => {
  const Icon = getCategoryIcon(expense.category);
  const tx = expense.transactionType ?? 'expense';
  const isRefund = tx === 'refund';
  const isTransfer = isNonSpendTx(tx);
  const amountColor = isRefund
    ? 'text-[#087F5B] dark:text-emerald-300'
    : isTransfer
      ? 'text-[var(--pb-info)]'
      : 'text-[var(--pb-text-primary)]';
  const amountPrefix = isRefund ? '+' : isTransfer ? '⇄ ' : '';

  if (easyMode) {
    return (
      <li
        data-testid="reports-drill-row"
        className="rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-3.5 space-y-2"
      >
        <button
          type="button"
          onClick={() => onSelect(expense)}
          className="block w-full min-w-0 space-y-2 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${getCategoryAccentClass(expense.category)}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="truncate text-sm font-bold text-[var(--pb-text-secondary)] tabular-nums">
                {formatShortIndianDate(expense.date, timeZone)}
              </span>
            </div>
            <span
              data-testid="tx-amount"
              className={`shrink-0 whitespace-nowrap text-right text-base font-extrabold tabular-nums ${amountColor}`}
            >
              {amountPrefix}
              {formatMoneyClean(expense.amount, currency)}
            </span>
          </div>
          <div
            data-testid="tx-name"
            className="text-base font-bold leading-snug break-words text-[var(--pb-text-primary)]"
          >
            {expense.description}
          </div>
          <div className="pb-secondary-text">
            {formatIndianDate(expense.date, timeZone)}
            {formatExpenseTime(expense, timeZone)
              ? ` · ${formatExpenseTime(expense, timeZone)}`
              : ''}
            {expense.paymentMethod && expense.paymentMethod !== 'other'
              ? ` · ${getPaymentMethodLabel(expense.paymentMethod, lang)}`
              : ''}
            {expense.memberLabel ? ` · ${expense.memberLabel}` : ''}
          </div>
          {isRefund || isTransfer || expense.syncStatus === 'pending' ? (
            <div className="flex flex-wrap gap-1.5">
              {isRefund ? (
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-bold text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200">
                  {t(lang, 'refundBadge')}
                </span>
              ) : null}
              {isTransfer ? (
                <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-bold text-[#1D4ED8] dark:bg-blue-950/60 dark:text-blue-200">
                  {tx === 'transfer' ? t(lang, 'transferBadge') : tx.replace('_', ' ')}
                </span>
              ) : null}
              {expense.syncStatus === 'pending' ? (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-[#B45309] dark:bg-amber-950/60 dark:text-amber-200">
                  {t(lang, 'waitingInternet')}
                </span>
              ) : null}
            </div>
          ) : null}
        </button>
        <div className="no-print flex items-center justify-end gap-1.5 border-t border-[var(--pb-border)] pt-2">
          <button
            type="button"
            onClick={() => onEdit(expense)}
            aria-label={`Edit ${expense.description}`}
            className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--pb-border)] px-3 text-sm font-semibold hover:bg-[var(--pb-surface-muted)]"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            <span>{t(lang, 'editBtn')}</span>
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => onDelete(expense)}
            aria-label={`Delete ${expense.description}`}
            className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-semibold text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:hover:bg-red-950/40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t(lang, 'deleteBtn')}</span>
          </button>
        </div>
      </li>
    );
  }

  // Normal Mode: ONE compact line: [category icon] 21 Dec · Sabzi   ₹240   [Edit] [Delete]
  // Only the name can truncate; date, amount, and 44px Edit/Delete icons stay visible at 320px.
  return (
    <li data-testid="reports-drill-row" className="flex min-w-0 items-center">
      <button
        type="button"
        onClick={() => onSelect(expense)}
        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-1 rounded-lg py-1 pl-1 pr-0.5 text-left hover:bg-[var(--pb-surface-muted)]/70"
      >
        <Icon
          className="h-[15px] w-[15px] shrink-0 text-[var(--pb-text-secondary)]"
          aria-hidden="true"
        />
        <span className="flex min-w-0 flex-1 items-baseline gap-1">
          <span className="shrink-0 whitespace-nowrap text-[11px] leading-tight text-[var(--pb-text-secondary)] tabular-nums">
            {formatShortIndianDate(expense.date, timeZone)} ·
          </span>
          <span
            data-testid="tx-name"
            className="min-w-0 flex-1 truncate text-[13.5px] font-medium leading-tight text-[var(--pb-text-primary)]"
          >
            {expense.description}
          </span>
          {expense.syncStatus === 'pending' ? (
            <span
              aria-label={t(lang, 'waitingInternet')}
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#B45309] align-middle"
            />
          ) : null}
        </span>
        <span
          data-testid="tx-amount"
          className={`ml-1 shrink-0 whitespace-nowrap text-right text-[12.5px] font-bold tabular-nums ${amountColor}`}
        >
          {amountPrefix}
          {formatMoneyClean(expense.amount, currency)}
        </span>
      </button>

      <div className="no-print flex shrink-0 items-center">
        <button
          type="button"
          onClick={() => onEdit(expense)}
          aria-label={`Edit ${expense.description}`}
          className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => onDelete(expense)}
          aria-label={`Delete ${expense.description}`}
          className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
};

export const ReportsPage: React.FC = () => {
  const { brand } = useBranding();
  const { data, deleteExpense, restoreExpense, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);
  const curMonth = currentMonthPrefix(tz);
  const isEasyMode = Boolean(data.profile.easyMode);

  const [preset, setPreset] = useState<RangePreset>('month');
  const [viewTab, setViewTab] = useState<ReportViewTab>('overview');
  const [customStart, setCustomStart] = useState(`${curMonth}-01`);
  const [customEnd, setCustomEnd] = useState(today);
  const [drillCategory, setDrillCategory] = useState<string | null>(null);
  const [showCharts, setShowCharts] = useState(false);

  // Download menu & scrollable tabs refs
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement | null>(null);
  const tabsScrollRef = useRef<HTMLDivElement | null>(null);
  const [tabsCanScrollLeft, setTabsCanScrollLeft] = useState(false);
  const [tabsCanScrollRight, setTabsCanScrollRight] = useState(false);

  const updateTabScrollCues = () => {
    const el = tabsScrollRef.current;
    if (!el) return;
    setTabsCanScrollLeft(el.scrollLeft > 4);
    setTabsCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateTabScrollCues();
    window.addEventListener('resize', updateTabScrollCues);
    return () => window.removeEventListener('resize', updateTabScrollCues);
  }, []);

  // Transaction detail, edit modal & delete confirm state (reusing existing components)
  const [detailExpense, setDetailExpense] = useState<ExpenseEntry | null>(null);
  const [editingExpense, setEditingExpense] = useState<ExpenseEntry | null>(null);
  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [pendingDeleteExpense, setPendingDeleteExpense] = useState<ExpenseEntry | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const formDialogRef = useRef<HTMLDivElement | null>(null);
  const formAmountInputRef = useRef<HTMLInputElement | null>(null);

  const closeExpenseForm = () => {
    setExpenseFormOpen(false);
    setEditingExpense(null);
  };

  const { maxHeightPx: formMaxHeightPx, backdropStyle: formBackdropStyle } = useAccessibleDialog({
    open: expenseFormOpen,
    dialogRef: formDialogRef,
    focusContainerFirst: true,
    onClose: closeExpenseForm,
  });

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(ev.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setExportMenuOpen(false);
        exportButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  const startEdit = (exp: ExpenseEntry) => {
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
      if (detailExpense?.id === exp.id) {
        setDetailExpense(null);
      }
      pushToast(t(lang, 'expenseDeletedConfirm'), 'info', {
        label: t(lang, 'undoBtn'),
        onClick: () => {
          void restoreExpense(snapshot);
        },
      });
    }
  };

  const customDatesReversed =
    preset === 'custom' && Boolean(customStart && customEnd && customStart > customEnd);

  const { startDate, endDate, rangeLabel, budgetForPeriod, budgetNote } = useMemo(() => {
    if (preset === 'today') {
      return {
        startDate: today,
        endDate: today,
        rangeLabel: `Today (${formatIndianDate(today, tz)})`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    if (preset === 'yesterday') {
      const y = shiftDate(today, -1);
      return {
        startDate: y,
        endDate: y,
        rangeLabel: `Yesterday (${formatIndianDate(y, tz)})`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    if (preset === 'week') {
      const start = shiftDate(today, -6);
      return {
        startDate: start,
        endDate: today,
        rangeLabel: `This Week (${formatIndianDate(start, tz)} – ${formatIndianDate(today, tz)})`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    if (preset === 'last_week') {
      const start = shiftDate(today, -13);
      const end = shiftDate(today, -7);
      return {
        startDate: start,
        endDate: end,
        rangeLabel: `Last Week (${formatIndianDate(start, tz)} – ${formatIndianDate(end, tz)})`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    if (preset === 'last_month') {
      const lm = getLastMonthRange(today);
      const res = resolveMonthlyBudget(data.profile, lm.prefix);
      return {
        startDate: lm.start,
        endDate: lm.end,
        rangeLabel: `Last Month (${formatIndianDate(lm.start, tz)} – ${formatIndianDate(lm.end, tz)})`,
        budgetForPeriod: res.source === 'unavailable' ? null : res.amount,
        budgetNote:
          res.source === 'unavailable'
            ? 'Historical budget was not recorded for last month.'
            : null,
      };
    }
    if (preset === 'fy') {
      const fy = getIndianFinancialYearRange(today);
      return {
        startDate: fy.startDate,
        endDate: fy.endDate,
        rangeLabel: `${fy.label} (${formatIndianDate(fy.startDate, tz)} – ${formatIndianDate(fy.endDate, tz)})`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    if (preset === 'cal_year') {
      const yr = today.slice(0, 4);
      return {
        startDate: `${yr}-01-01`,
        endDate: `${yr}-12-31`,
        rangeLabel: `Calendar Year ${yr}`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    if (preset === 'custom') {
      const normStart = customStart <= customEnd ? customStart : customEnd;
      const normEnd = customStart <= customEnd ? customEnd : customStart;
      const maybeMonth = normStart.slice(0, 7);
      const isSingleMonth =
        normStart.slice(0, 7) === normEnd.slice(0, 7) &&
        normStart === getMonthDateRange(maybeMonth).startDate &&
        normEnd === getMonthDateRange(maybeMonth).endDate;
      const bRes = isSingleMonth ? resolveMonthlyBudget(data.profile, maybeMonth) : null;
      return {
        startDate: normStart,
        endDate: normEnd,
        rangeLabel: `${formatIndianDate(normStart, tz)} – ${formatIndianDate(normEnd, tz)}`,
        budgetForPeriod: bRes && bRes.source !== 'unavailable' ? bRes.amount : null,
        budgetNote:
          bRes && bRes.source === 'unavailable'
            ? 'Historical budget was not recorded for this month.'
            : null,
      };
    }
    const curRange = getMonthDateRange(curMonth);
    const res = resolveMonthlyBudget(data.profile, curMonth);
    return {
      startDate: curRange.startDate,
      endDate: curRange.endDate,
      rangeLabel: `This Month (${formatIndianDate(curRange.startDate, tz)} – ${formatIndianDate(curRange.endDate, tz)})`,
      budgetForPeriod: res.source === 'unavailable' ? null : res.amount,
      budgetNote:
        res.source === 'unavailable'
          ? 'Historical budget was not recorded for this month.'
          : null,
    };
  }, [preset, today, tz, curMonth, customStart, customEnd, data.profile]);

  const report = useMemo(
    () =>
      computeDateRangeSummary({
        startDate,
        endDate,
        expenses: data.expenses,
        incomes: data.incomes,
        goals: data.goals,
        timeZone: tz,
      }),
    [startDate, endDate, data.expenses, data.incomes, data.goals, tz],
  );

  const accountBalances = useMemo(
    () =>
      computeAccountBalances(
        data.accounts ?? [],
        data.expenses,
        data.incomes,
        data.udharEntries ?? [],
      ),
    [data.accounts, data.expenses, data.incomes, data.udharEntries],
  );
  const udharSummary = useMemo(
    () => computeUdharSummary(data.udharEntries ?? []),
    [data.udharEntries],
  );
  const netWorth = useMemo(
    () =>
      computeNetWorth({
        accounts: data.accounts ?? [],
        expenses: data.expenses,
        incomes: data.incomes,
        udharEntries: data.udharEntries ?? [],
      }),
    [data.accounts, data.expenses, data.incomes, data.udharEntries],
  );

  const savingsPct =
    report.totalIncome > 0
      ? Math.round(((report.totalIncome - report.netExpenses) / report.totalIncome) * 100)
      : null;

  const memberTotals = useMemo(() => {
    const grossMap = new Map<string, number>();
    const refundMap = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx !== 'expense' && tx !== 'refund' && tx !== 'interest') continue;
      const k = e.memberLabel || 'Self';
      const amt = Math.max(0, toPaise(e.amount));
      if (tx === 'refund') refundMap.set(k, (refundMap.get(k) ?? 0) + amt);
      else grossMap.set(k, (grossMap.get(k) ?? 0) + amt);
    }
    const keys = new Set<string>([...grossMap.keys(), ...refundMap.keys()]);
    return Array.from(keys)
      .map((name) => {
        const grossP = grossMap.get(name) ?? 0;
        const refundP = refundMap.get(name) ?? 0;
        const netP = grossP - refundP;
        return {
          name,
          grossAmount: fromPaise(grossP),
          refundAmount: fromPaise(refundP),
          netAmount: fromPaise(netP),
          amount: fromPaise(Math.max(0, netP)),
        };
      })
      .filter((m) => m.grossAmount > 0 || m.refundAmount > 0)
      .sort((a, b) => (a.netAmount !== b.netAmount ? b.netAmount - a.netAmount : b.refundAmount - a.refundAmount));
  }, [report.filteredExpenses]);

  const merchantTotals = useMemo(() => {
    const grossMap = new Map<string, number>();
    const refundMap = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx !== 'expense' && tx !== 'refund' && tx !== 'interest') continue;
      const k = e.merchant || e.description || 'Unknown';
      const amt = Math.max(0, toPaise(e.amount));
      if (tx === 'refund') refundMap.set(k, (refundMap.get(k) ?? 0) + amt);
      else grossMap.set(k, (grossMap.get(k) ?? 0) + amt);
    }
    const keys = new Set<string>([...grossMap.keys(), ...refundMap.keys()]);
    return Array.from(keys)
      .map((name) => {
        const grossP = grossMap.get(name) ?? 0;
        const refundP = refundMap.get(name) ?? 0;
        const netP = grossP - refundP;
        return {
          name,
          grossAmount: fromPaise(grossP),
          refundAmount: fromPaise(refundP),
          netAmount: fromPaise(netP),
          amount: fromPaise(Math.max(0, netP)),
        };
      })
      .filter((m) => m.grossAmount > 0 || m.refundAmount > 0)
      .sort((a, b) => (a.netAmount !== b.netAmount ? b.netAmount - a.netAmount : b.refundAmount - a.refundAmount))
      .slice(0, 12);
  }, [report.filteredExpenses]);

  const dailyCalendar = useMemo(() => {
    const grossMap = new Map<string, number>();
    const refundMap = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx !== 'expense' && tx !== 'refund' && tx !== 'interest') continue;
      const amt = Math.max(0, toPaise(e.amount));
      if (tx === 'refund') refundMap.set(e.date, (refundMap.get(e.date) ?? 0) + amt);
      else grossMap.set(e.date, (grossMap.get(e.date) ?? 0) + amt);
    }
    const keys = new Set<string>([...grossMap.keys(), ...refundMap.keys()]);
    return Array.from(keys)
      .map((date) => {
        const grossP = grossMap.get(date) ?? 0;
        const refundP = refundMap.get(date) ?? 0;
        const netP = grossP - refundP;
        return {
          date,
          grossAmount: fromPaise(grossP),
          refundAmount: fromPaise(refundP),
          netAmount: fromPaise(netP),
          amount: fromPaise(Math.max(0, netP)),
        };
      })
      .filter((d) => d.grossAmount > 0 || d.refundAmount > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [report.filteredExpenses]);

  const drilledExpenses = useMemo(
    () =>
      drillCategory
        ? report.filteredExpenses
            .filter((e) => e.category === drillCategory)
            .sort((a, b) => compareExpensesLatestFirst(a, b, tz))
        : [],
    [drillCategory, report.filteredExpenses, tz],
  );

  const sixMonthSeries = useMemo(() => {
    const out: Array<{ month: string; spent: number; budget: number }> = [];
    const now = new Date();
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      let netP = 0;
      for (const e of data.expenses) {
        if (!e.date.startsWith(prefix)) continue;
        const tx = e.transactionType ?? 'expense';
        if (tx === 'refund') netP -= toPaise(e.amount);
        else if (tx === 'expense' || tx === 'interest') netP += toPaise(e.amount);
      }
      const bRes = resolveMonthlyBudget(data.profile, prefix);
      out.push({
        month: d.toLocaleDateString('en-IN', { month: 'short' }),
        spent: fromPaise(Math.max(0, netP)),
        budget: bRes.source === 'unavailable' ? 0 : bRes.amount,
      });
    }
    return out;
  }, [data.expenses, data.profile]);

  const exportBundle = useMemo(
    () =>
      buildReconciledReportExport({
        startDate,
        endDate,
        expenses: data.expenses,
        incomes: data.incomes,
        goals: data.goals,
        budgetAmount: budgetForPeriod,
        timeZone: tz,
      }),
    [startDate, endDate, data.expenses, data.incomes, data.goals, budgetForPeriod, tz],
  );

  const matchingIncomes = useMemo(
    () =>
      data.incomes.filter((i) => i.receivedDate >= startDate && i.receivedDate <= endDate),
    [data.incomes, startDate, endDate],
  );

  const handleExportCategory = (category: string, format: 'csv' | 'xlsx') => {
    const safeCat = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
    const prefix = buildBrandExportPrefix(brand);
    const catBundle = buildReconciledReportExport({
      startDate,
      endDate,
      expenses: data.expenses,
      incomes: [],
      goals: [],
      budgetAmount: null,
      categoryFilter: category,
      filteredMode: true,
      filterLabel: `Category: ${category}`,
      timeZone: tz,
    });
    if (format === 'csv') {
      downloadTextFile(
        `${prefix}-${safeCat}-${startDate}-to-${endDate}.csv`,
        catBundle.csvText,
        'text/csv;charset=utf-8;',
      );
      pushToast(`Exported ${category} CSV only (income & other categories excluded).`, 'success');
    } else {
      downloadXlsxFile(
        `${prefix}-${safeCat}-${startDate}-to-${endDate}.xlsx`,
        category.slice(0, 31) || 'Filtered',
        catBundle.xlsxRows,
      );
      pushToast(`Exported ${category} Excel only (income & other categories excluded).`, 'success');
    }
  };

  const handleExportCsv = () => {
    const prefix = buildBrandExportPrefix(brand);
    downloadTextFile(
      `${prefix}-report-${startDate}-to-${endDate}.csv`,
      exportBundle.csvText,
      'text/csv;charset=utf-8;',
    );
    pushToast('Reconciled CSV report (income, expenses, refunds & summary) downloaded.', 'success');
  };

  const handleExportXlsx = () => {
    const prefix = buildBrandExportPrefix(brand);
    downloadXlsxFile(
      `${prefix}-report-${startDate}-to-${endDate}.xlsx`,
      'Report',
      exportBundle.xlsxRows,
    );
    pushToast('Reconciled Excel (.xlsx) report downloaded.', 'success');
  };

  const handleExportJson = () => {
    const prefix = buildBrandExportPrefix(brand);
    downloadTextFile(
      `${prefix}-report-${startDate}-to-${endDate}.json`,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          range: { startDate, endDate, label: rangeLabel },
          summary: {
            ...exportBundle.summary,
            netWorth: netWorth.netWorth,
          },
          categoryTotals: report.categoryTotals,
          paymentMethodTotals: report.paymentMethodTotals,
          incomes: matchingIncomes,
          transactions: report.filteredExpenses,
        },
        null,
        2,
      ),
      'application/json',
    );
    pushToast('Report exported as JSON.', 'success');
  };

  const budgetVariance =
    budgetForPeriod !== null
      ? fromPaise(toPaise(budgetForPeriod) - toPaise(report.netExpenses))
      : null;
  const isOverBudget = budgetVariance !== null && budgetVariance < 0;
  const budgetUsedPct =
    budgetForPeriod && budgetForPeriod > 0
      ? Math.min(100, Math.round((report.netExpenses / budgetForPeriod) * 100))
      : 0;

  return (
    <AppShell>
      <div className="space-y-3 sm:space-y-4">
        {/* Compact Top Bar: "Reports", one date-range control, one download icon menu */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <h1 className="pb-heading-screen shrink-0">{t(lang, 'reports')}</h1>

            <div className="no-print ml-auto min-w-0 flex-1 max-w-[200px] sm:flex-initial sm:min-w-[172px]">
              <label htmlFor="reports-date-range" className="sr-only">
                Date range
              </label>
              <select
                id="reports-date-range"
                aria-label="Date range"
                value={preset}
                onChange={(e) => {
                  setPreset(e.target.value as RangePreset);
                  setDrillCategory(null);
                }}
                className="pb-input min-h-[44px] py-1.5 pl-2.5 pr-6 text-xs sm:text-sm font-semibold"
              >
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="week">This Week</option>
                <option value="last_week">Last Week</option>
                <option value="month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="fy">FY (Apr–Mar)</option>
                <option value="cal_year">Calendar Year</option>
                <option value="custom">Custom</option>
              </select>
            </div>

            <div ref={exportMenuRef} className="no-print relative shrink-0">
              <button
                ref={exportButtonRef}
                type="button"
                aria-label="Export or print report"
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
              >
                <Download className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>

              {exportMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Export options"
                  className="absolute right-0 z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] py-1 shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportXlsx();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
                    <span>XLSX</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportCsv();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <Download className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportJson();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <Download className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      window.print();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 border-t border-[var(--pb-border)] px-3.5 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <Printer className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
                    <span>PDF / Print</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <p className="text-[12px] text-[var(--pb-text-secondary)]">{rangeLabel}</p>
        </div>

        {/* Custom Date Range Pickers */}
        {preset === 'custom' ? (
          <div className="no-print pb-card p-3 space-y-2.5">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="reports-from-date" className="mb-1 block text-xs font-semibold">
                  From date
                </label>
                <input
                  id="reports-from-date"
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  aria-invalid={customDatesReversed}
                  className="pb-input"
                />
              </div>
              <div>
                <label htmlFor="reports-to-date" className="mb-1 block text-xs font-semibold">
                  To date
                </label>
                <input
                  id="reports-to-date"
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  aria-invalid={customDatesReversed}
                  className="pb-input"
                />
              </div>
            </div>
            {customDatesReversed ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
              >
                <span>
                  From date is after To date. Showing normalized range{' '}
                  <strong>
                    {formatIndianDate(startDate, tz)} – {formatIndianDate(endDate, tz)}
                  </strong>
                  .
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const prevStart = customStart;
                    setCustomStart(customEnd);
                    setCustomEnd(prevStart);
                  }}
                  className="min-h-[44px] rounded-lg border border-amber-400 bg-white px-3 text-xs font-bold text-amber-950 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-200"
                >
                  Swap dates
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Three Compact Summary Rows in One Section: Income, Expense, Net Savings */}
        <section
          aria-label="Period summary"
          className={`pb-card overflow-hidden ${isEasyMode ? 'px-4 py-1' : 'px-3 py-0.5 sm:px-4'}`}
        >
          <div className="divide-y divide-[var(--pb-border)]">
            <div className={`flex items-center justify-between gap-3 ${isEasyMode ? 'py-3' : 'py-2.5'}`}>
              <span className={`${isEasyMode ? 'text-base' : 'text-[13.5px]'} font-semibold text-[var(--pb-text-secondary)]`}>
                Income
              </span>
              <span
                data-testid="reports-summary-income"
                className={`${isEasyMode ? 'text-lg' : 'text-[15px]'} shrink-0 whitespace-nowrap font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-300`}
              >
                {formatMoneyClean(report.totalIncome, currency)}
              </span>
            </div>

            {report.refundsTotal > 0 ? (
              <>
                <div className={`flex items-center justify-between gap-3 ${isEasyMode ? 'py-2.5' : 'py-2'}`}>
                  <span className={`${isEasyMode ? 'text-base' : 'text-[13px]'} font-medium text-[var(--pb-text-secondary)]`}>
                    Gross Expense
                  </span>
                  <span
                    data-testid="reports-summary-gross-expense"
                    className={`${isEasyMode ? 'text-base' : 'text-[14px]'} shrink-0 whitespace-nowrap font-bold tabular-nums text-[var(--pb-text-primary)]`}
                  >
                    {formatMoneyClean(report.grossExpenses, currency)}
                  </span>
                </div>
                <div className={`flex items-center justify-between gap-3 ${isEasyMode ? 'py-2.5' : 'py-2'}`}>
                  <span className={`${isEasyMode ? 'text-base' : 'text-[13px]'} font-medium text-[#087F5B] dark:text-emerald-300`}>
                    Refunds
                  </span>
                  <span
                    data-testid="reports-summary-refunds"
                    className={`${isEasyMode ? 'text-base' : 'text-[14px]'} shrink-0 whitespace-nowrap font-bold tabular-nums text-[#087F5B] dark:text-emerald-300`}
                  >
                    −{formatMoneyClean(report.refundsTotal, currency)}
                  </span>
                </div>
              </>
            ) : null}

            <div className={`flex items-center justify-between gap-3 ${isEasyMode ? 'py-3' : 'py-2.5'}`}>
              <div className="min-w-0">
                <span className={`${isEasyMode ? 'text-base' : 'text-[13.5px]'} font-semibold text-[var(--pb-text-secondary)]`}>
                  {report.refundsTotal > 0 ? 'Net Expense' : 'Expense'}
                </span>
                {report.refundsTotal > 0 ? (
                  <span className="block sm:inline sm:ml-1.5 text-[11px] leading-tight text-[var(--pb-text-secondary)] whitespace-nowrap">
                    (Gross − Refunds)
                  </span>
                ) : null}
              </div>
              <span
                data-testid="reports-summary-expense"
                className={`${isEasyMode ? 'text-lg' : 'text-[15px]'} shrink-0 whitespace-nowrap font-extrabold tabular-nums text-[#C2413B] dark:text-red-300`}
              >
                {formatMoneyClean(report.netExpenses, currency)}
              </span>
            </div>

            <div className={`flex items-center justify-between gap-3 ${isEasyMode ? 'py-3' : 'py-2.5'}`}>
              <div className="flex min-w-0 items-center gap-1.5">
                <span className={`${isEasyMode ? 'text-base' : 'text-[13.5px]'} font-bold text-[var(--pb-text-primary)]`}>
                  Net Savings
                </span>
                {savingsPct !== null ? (
                  <span className="rounded-md bg-[var(--pb-surface-muted)] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[var(--pb-text-secondary)]">
                    {savingsPct}%
                  </span>
                ) : null}
              </div>
              <span
                data-testid="reports-summary-net"
                className={`${isEasyMode ? 'text-lg' : 'text-[15px]'} shrink-0 whitespace-nowrap font-extrabold tabular-nums ${
                  report.netBalance < 0
                    ? 'text-[#C2413B] dark:text-red-300'
                    : 'text-[var(--pb-text-primary)]'
                }`}
              >
                {formatMoneyClean(report.netBalance, currency)}
              </span>
            </div>

            {budgetForPeriod !== null && budgetForPeriod > 0 ? (
              <div className="py-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--pb-text-secondary)]">
                  <span className="tabular-nums">
                    Budget: {formatMoneyClean(budgetForPeriod, currency)}
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      isOverBudget
                        ? 'text-[#C2413B] dark:text-red-300'
                        : 'text-[#087F5B] dark:text-emerald-300'
                    }`}
                  >
                    {isOverBudget
                      ? `${formatMoneyClean(Math.abs(budgetVariance ?? 0), currency)} over`
                      : `${formatMoneyClean(budgetVariance ?? 0, currency)} left`}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Report budget used"
                  aria-valuenow={budgetUsedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]"
                >
                  <div
                    className={`h-full rounded-full ${
                      isOverBudget ? 'bg-[#C2413B]' : budgetUsedPct >= 85 ? 'bg-[#B45309]' : 'bg-[var(--pb-primary)]'
                    }`}
                    style={{ width: `${budgetUsedPct}%` }}
                  />
                </div>
              </div>
            ) : budgetNote ? (
              <div className="py-2 text-[11px] text-[var(--pb-text-secondary)]">{budgetNote}</div>
            ) : null}
          </div>
        </section>

        {/* Report View Sub-tabs (visible scroll cues, fades & chevron buttons on mobile) */}
        <div className="no-print relative flex items-center gap-1">
          {tabsCanScrollLeft ? (
            <button
              type="button"
              aria-label="Scroll report tabs left"
              onClick={() => tabsScrollRef.current?.scrollBy({ left: -160, behavior: 'smooth' })}
              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] shadow-sm sm:hidden"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
          <div className="relative min-w-0 flex-1">
            {tabsCanScrollLeft ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-gradient-to-r from-[var(--pb-bg)] to-transparent sm:hidden"
              />
            ) : null}
            <div
              ref={tabsScrollRef}
              onScroll={updateTabScrollCues}
              role="tablist"
              className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]"
            >
              {([
                ['overview', 'Overview', PieChart],
                ['accounts_worth', 'Accounts & Udhar', Landmark],
                ['people_merchants', 'Members & Stores', Users],
                ['calendar', 'Expense Calendar', Calendar],
              ] as const).map(([id, label, TabIcon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={viewTab === id}
                  onClick={() => setViewTab(id)}
                  className={`inline-flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors ${
                    viewTab === id
                      ? 'border-[var(--pb-primary)] bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)] shadow-sm'
                      : 'border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]'
                  }`}
                >
                  <TabIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            {tabsCanScrollRight ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-[var(--pb-bg)] to-transparent sm:hidden"
              />
            ) : null}
          </div>
          {tabsCanScrollRight ? (
            <button
              type="button"
              aria-label="Scroll report tabs right"
              onClick={() => tabsScrollRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}
              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] shadow-sm sm:hidden"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {viewTab === 'overview' ? (
          report.filteredExpenses.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No expenses in this period"
              description="Select a wider date range or add transactions to view category & payment details."
            />
          ) : (
            <div className="space-y-3 sm:space-y-4">
              {/* Category Breakdown List First (charts stay tucked behind "View charts") */}
              <section
                data-testid="reports-category-list"
                className={`pb-card ${isEasyMode ? 'p-3.5 sm:p-5 space-y-2.5' : 'px-1.5 py-2 sm:p-4 space-y-1.5'}`}
              >
                <div className="flex items-center justify-between gap-1.5 px-1.5">
                  <h2
                    className={`min-w-0 font-bold leading-tight text-[var(--pb-text-primary)] ${
                      isEasyMode ? 'text-[18px]' : 'text-[14.5px] sm:text-[17px]'
                    }`}
                  >
                    Category Breakdown
                  </h2>
                  <button
                    type="button"
                    aria-expanded={showCharts}
                    onClick={() => setShowCharts((v) => !v)}
                    className="no-print inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2 sm:px-3 text-[11.5px] sm:text-xs font-bold text-[var(--pb-primary-text)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    <BarChart3 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
                    <span>{showCharts ? 'Hide charts' : 'View charts'}</span>
                  </button>
                </div>

                {showCharts ? (
                  <div className="grid gap-3 px-1 pb-2 md:grid-cols-2">
                    <div className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-bg)] p-3 space-y-2">
                      <h3 className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
                        Category Share
                      </h3>
                      <Suspense
                        fallback={
                          <div className="h-64 animate-pulse rounded-xl bg-[var(--pb-surface-muted)]" />
                        }
                      >
                        <CategoryBreakdownChart
                          data={report.categoryTotals.map((c) => ({
                            name: c.category,
                            value: c.amount,
                          }))}
                          currency={currency}
                        />
                      </Suspense>
                    </div>
                    <div className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-bg)] p-3 space-y-2">
                      <h3 className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
                        6-Month Spend vs Budget
                      </h3>
                      <Suspense
                        fallback={
                          <div className="h-64 animate-pulse rounded-xl bg-[var(--pb-surface-muted)]" />
                        }
                      >
                        <MonthlyComparisonChart data={sixMonthSeries} currency={currency} />
                      </Suspense>
                    </div>
                  </div>
                ) : null}

                {report.categoryTotals.length === 0 ? (
                  <p className="px-1.5 py-4 text-xs text-[var(--pb-text-secondary)]">
                    No net spending categories in this period (transfers and repayments are excluded).
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--pb-border)]">
                    {report.categoryTotals.map((c) => {
                      const CatIcon = getCategoryIcon(c.category);
                      const isExpanded = drillCategory === c.category;
                      const isRefundCredit = c.netAmount < 0;
                      const isFullyRefunded = c.netAmount === 0 && c.refundAmount > 0;
                      const pctSumLabel = isRefundCredit ? 'Credit' : `${c.pct}%`;

                      return (
                        <li key={c.category} className="min-w-0">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setDrillCategory((prev) =>
                                prev === c.category ? null : c.category,
                              )
                            }
                            className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-1.5 text-left transition-colors ${
                              isEasyMode ? 'min-h-[56px] py-2.5' : 'min-h-[46px] py-1.5'
                            } ${
                              isExpanded
                                ? 'bg-[#E8F8F0]/70 dark:bg-emerald-950/40'
                                : 'hover:bg-[var(--pb-surface-muted)]/70'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <span
                                className={`flex shrink-0 items-center justify-center rounded-lg ${
                                  isEasyMode ? 'h-9 w-9' : 'h-7 w-7'
                                } ${getCategoryAccentClass(c.category)}`}
                              >
                                <CatIcon
                                  className={isEasyMode ? 'h-5 w-5' : 'h-4 w-4'}
                                  aria-hidden="true"
                                />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span
                                    className={`min-w-0 truncate font-semibold text-[var(--pb-text-primary)] ${
                                      isEasyMode ? 'text-base' : 'text-[14px]'
                                    }`}
                                  >
                                    {getCategoryLabel(c.category, lang)}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded px-1 py-0.5 text-[10.5px] font-bold tabular-nums ${
                                      isRefundCredit
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                                        : 'text-[var(--pb-text-secondary)]'
                                    }`}
                                  >
                                    {pctSumLabel}
                                  </span>
                                </div>
                                {c.refundAmount > 0 ? (
                                  <div className="text-[10.5px] leading-tight text-[var(--pb-text-secondary)] tabular-nums">
                                    {isRefundCredit
                                      ? `Refund credit (Gross ${formatMoneyClean(c.grossAmount, currency)})`
                                      : isFullyRefunded
                                        ? `Gross ${formatMoneyClean(c.grossAmount, currency)} − Refund ${formatMoneyClean(c.refundAmount, currency)}`
                                        : `Gross ${formatMoneyClean(c.grossAmount, currency)} − ${formatMoneyClean(c.refundAmount, currency)}`}
                                  </div>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <span
                                className={`whitespace-nowrap text-right font-bold tabular-nums ${
                                  isRefundCredit
                                    ? 'text-[#087F5B] dark:text-emerald-300'
                                    : 'text-[var(--pb-text-primary)]'
                                } ${isEasyMode ? 'text-base' : 'text-[13.5px]'}`}
                              >
                                {isRefundCredit
                                  ? `−${formatMoneyClean(Math.abs(c.netAmount), currency)}`
                                  : formatMoneyClean(c.netAmount, currency)}
                              </span>
                              {isExpanded ? (
                                <ChevronDown
                                  className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronRight
                                  className="h-4 w-4 shrink-0 text-[var(--pb-text-secondary)]"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                          </button>

                          {isExpanded ? (
                            <div
                              data-testid="reports-drill-panel"
                              className={`border-t border-[var(--pb-border)] bg-[var(--pb-bg)]/70 ${
                                isEasyMode ? 'p-2.5 space-y-2' : 'px-0.5 py-1'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 py-1">
                                <span className="text-[11px] font-bold uppercase text-[var(--pb-text-secondary)]">
                                  {drilledExpenses.length}{' '}
                                  {drilledExpenses.length === 1 ? 'entry' : 'entries'}
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleExportCategory(c.category, 'csv')}
                                    className="no-print inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2 text-[11px] font-bold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                                    aria-label={`Export ${c.category} CSV`}
                                  >
                                    <Download className="h-3 w-3" aria-hidden="true" />
                                    CSV
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleExportCategory(c.category, 'xlsx')}
                                    className="no-print inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2 text-[11px] font-bold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
                                    aria-label={`Export ${c.category} Excel`}
                                  >
                                    <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                                    XLSX
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDrillCategory(null)}
                                    aria-label="Close category transactions"
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                                  >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                              {drilledExpenses.length === 0 ? (
                                <p className="px-2 py-2 text-xs text-[var(--pb-text-secondary)]">
                                  No transactions left in this category for the selected range.
                                </p>
                              ) : (
                                <ul
                                  className={
                                    isEasyMode
                                      ? 'space-y-2'
                                      : 'divide-y divide-[var(--pb-border)]'
                                  }
                                >
                                  {drilledExpenses.map((exp) => (
                                    <ReportTransactionRow
                                      key={exp.id}
                                      expense={exp}
                                      lang={lang}
                                      currency={currency}
                                      timeZone={tz}
                                      easyMode={isEasyMode}
                                      deleting={deletingId === exp.id}
                                      onSelect={(item) => setDetailExpense(item)}
                                      onEdit={(item) => startEdit(item)}
                                      onDelete={(item) => setPendingDeleteExpense(item)}
                                    />
                                  ))}
                                </ul>
                              )}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {report.categoryTotals.length > 0 ? (
                  <div className="border-t border-[var(--pb-border)] px-1.5 pt-2 text-[11px] text-[var(--pb-text-secondary)] tabular-nums">
                    {report.refundOnlyCategoryCreditsTotal > 0
                      ? `Positive net categories ${formatMoneyClean(report.positiveCategoryNetTotal, currency)} − Refund credits ${formatMoneyClean(report.refundOnlyCategoryCreditsTotal, currency)} = Net ${formatMoneyClean(report.netExpenses, currency)} · Share total: ${report.categoryTotals.reduce((s, c) => s + c.pct, 0)}%`
                      : `Gross ${formatMoneyClean(report.grossExpenses, currency)} − Refunds ${formatMoneyClean(report.refundsTotal, currency)} = Net ${formatMoneyClean(report.netExpenses, currency)} · Share total: ${report.categoryTotals.reduce((s, c) => s + c.pct, 0)}%`}
                  </div>
                ) : null}
              </section>

              {/* Payment Method Breakdown (compact rows with refund reconciliation) */}
              <section className="pb-card p-3 sm:p-4 space-y-1.5">
                <h2 className="pb-heading-section">Payment Method Breakdown</h2>
                <ul className="divide-y divide-[var(--pb-border)]">
                  {report.paymentMethodTotals.map((pm) => {
                    const isCredit = pm.netAmount < 0;
                    return (
                      <li
                        key={pm.method}
                        className={`flex items-center justify-between gap-2 ${
                          isEasyMode ? 'py-2.5 text-base' : 'py-2 text-[13.5px]'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-[var(--pb-text-primary)]">
                            {getPaymentMethodLabel(pm.method, lang)}
                          </span>
                          {pm.refundAmount > 0 ? (
                            <span className="ml-1.5 text-[10.5px] text-[var(--pb-text-secondary)] tabular-nums">
                              Gross {formatMoneyClean(pm.grossAmount, currency)} − {formatMoneyClean(pm.refundAmount, currency)}
                            </span>
                          ) : null}
                        </div>
                        <span
                          className={`shrink-0 whitespace-nowrap font-bold tabular-nums ${
                            isCredit ? 'text-[#087F5B] dark:text-emerald-300' : ''
                          }`}
                        >
                          {isCredit
                            ? `−${formatMoneyClean(Math.abs(pm.netAmount), currency)}`
                            : formatMoneyClean(pm.netAmount, currency)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {report.paymentMethodTotals.length > 0 ? (
                  <div className="border-t border-[var(--pb-border)] pt-1.5 text-[11px] text-[var(--pb-text-secondary)] tabular-nums">
                    Net total: {formatMoneyClean(report.netExpenses, currency)}
                    {report.refundsTotal > 0
                      ? ` (Gross ${formatMoneyClean(report.grossExpenses, currency)} − Refunds ${formatMoneyClean(report.refundsTotal, currency)})`
                      : ''}
                  </div>
                ) : null}
              </section>
            </div>
          )
        ) : null}

        {viewTab === 'accounts_worth' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="pb-card p-3">
                <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">
                  Transfers (Excluded)
                </div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums">
                  {formatMoneyClean(report.transfersTotal, currency)}
                </div>
              </div>
              <div className="pb-card p-3">
                <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">
                  CC Payments (Excluded)
                </div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums">
                  {formatMoneyClean(report.ccPaymentsTotal, currency)}
                </div>
              </div>
              <div className="pb-card p-3">
                <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">
                  Udhar Receivable
                </div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-300">
                  {formatMoneyClean(udharSummary.totalReceivable, currency)}
                </div>
              </div>
              <div className="pb-card p-3">
                <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">
                  Udhar Payable
                </div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-[#C2413B] dark:text-red-300">
                  {formatMoneyClean(udharSummary.totalPayable, currency)}
                </div>
              </div>
            </div>
            <div className="pb-card p-3 sm:p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="pb-heading-section">Account-wise Balances</h2>
                <span className="text-xs font-bold tabular-nums text-[var(--pb-text-secondary)]">
                  Net Worth: {formatMoneyClean(netWorth.netWorth, currency)}
                </span>
              </div>
              <ul className="divide-y divide-[var(--pb-border)] pb-list-text">
                {accountBalances.map((item) => (
                  <li key={item.account.id} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="min-w-0 truncate font-bold">
                      {item.account.name}{' '}
                      <span className="text-xs font-normal text-[var(--pb-text-secondary)]">
                        ({item.isLiability ? 'Liability / Owed' : item.account.kind})
                      </span>
                    </span>
                    <span
                      className={`shrink-0 whitespace-nowrap font-extrabold tabular-nums ${
                        item.isLiability && item.balance > 0
                          ? 'text-[#C2413B] dark:text-red-300'
                          : 'text-[#087F5B] dark:text-emerald-300'
                      }`}
                    >
                      {formatMoneyClean(item.balance, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {viewTab === 'people_merchants' ? (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="pb-card p-3 sm:p-4 space-y-2">
              <h2 className="pb-heading-section">Family Member Spending</h2>
              {memberTotals.length === 0 ? (
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  No spending records in this period.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--pb-border)] pb-list-text">
                  {memberTotals.map((m) => (
                    <li key={m.name} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{m.name}</div>
                        {m.refundAmount > 0 ? (
                          <div className="text-[10.5px] text-[var(--pb-text-secondary)] tabular-nums">
                            Gross {formatMoneyClean(m.grossAmount, currency)} − {formatMoneyClean(m.refundAmount, currency)}
                          </div>
                        ) : null}
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap font-extrabold tabular-nums ${
                          m.netAmount < 0 ? 'text-[#087F5B] dark:text-emerald-300' : ''
                        }`}
                      >
                        {m.netAmount < 0
                          ? `−${formatMoneyClean(Math.abs(m.netAmount), currency)}`
                          : formatMoneyClean(m.netAmount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="pb-card p-3 sm:p-4 space-y-2">
              <h2 className="pb-heading-section">Top Merchants / Descriptions</h2>
              {merchantTotals.length === 0 ? (
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  No spending records in this period.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--pb-border)] pb-list-text">
                  {merchantTotals.map((m) => (
                    <li key={m.name} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{m.name}</div>
                        {m.refundAmount > 0 ? (
                          <div className="text-[10.5px] text-[var(--pb-text-secondary)] tabular-nums">
                            Gross {formatMoneyClean(m.grossAmount, currency)} − {formatMoneyClean(m.refundAmount, currency)}
                          </div>
                        ) : null}
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap font-extrabold tabular-nums ${
                          m.netAmount < 0 ? 'text-[#087F5B] dark:text-emerald-300' : ''
                        }`}
                      >
                        {m.netAmount < 0
                          ? `−${formatMoneyClean(Math.abs(m.netAmount), currency)}`
                          : formatMoneyClean(m.netAmount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {viewTab === 'calendar' ? (
          <section
            data-testid="reports-calendar-list"
            className="pb-card p-3 sm:p-4 space-y-2"
          >
            <h2 className="pb-heading-section flex items-center gap-2">
              <Calendar className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
              <span>Expense Calendar</span>
            </h2>
            {dailyCalendar.length === 0 ? (
              <p className="text-xs text-[var(--pb-text-secondary)]">
                No expense days recorded in this range.
              </p>
            ) : (
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[var(--pb-border)] text-[11px] font-bold uppercase text-[var(--pb-text-secondary)]">
                    <th className="py-1.5 pr-2">Date</th>
                    <th className="py-1.5 pl-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pb-border)]">
                  {dailyCalendar.map((day) => {
                    const isCredit = day.netAmount < 0;
                    return (
                      <tr key={day.date}>
                        <td
                          className={`pr-2 font-medium tabular-nums text-[var(--pb-text-primary)] ${
                            isEasyMode ? 'py-3 text-base' : 'py-2 text-[13.5px]'
                          }`}
                        >
                          <div>{formatIndianDate(day.date, tz)}</div>
                          {day.refundAmount > 0 ? (
                            <div className="text-[10.5px] text-[var(--pb-text-secondary)]">
                              {isCredit
                                ? `Refund credit`
                                : `Gross ${formatMoneyClean(day.grossAmount, currency)} − ${formatMoneyClean(day.refundAmount, currency)}`}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className={`pl-2 text-right whitespace-nowrap font-bold tabular-nums ${
                            isCredit
                              ? 'text-[#087F5B] dark:text-emerald-300'
                              : day.netAmount === 0
                                ? 'text-[var(--pb-text-secondary)]'
                                : 'text-[#C2413B] dark:text-red-300'
                          } ${isEasyMode ? 'py-3 text-base' : 'py-2 text-[13.5px]'}`}
                        >
                          {isCredit
                            ? `−${formatMoneyClean(Math.abs(day.netAmount), currency)}`
                            : formatMoneyClean(day.netAmount, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--pb-border)] text-xs font-bold">
                    <td className="py-2 pr-2 text-[var(--pb-text-secondary)]">Net Total</td>
                    <td className="py-2 pl-2 text-right tabular-nums text-[var(--pb-text-primary)]">
                      {formatMoneyClean(report.netExpenses, currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </section>
        ) : null}
      </div>

      {/* Reused Edit Expense Modal (existing QuickExpenseForm) */}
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
              <h2 className="pb-heading-section">
                {editingExpense
                  ? lang === 'hi'
                    ? 'खर्च बदलें'
                    : lang === 'hg'
                      ? 'Expense Edit Karein'
                      : lang === 'gu'
                        ? 'ખર્ચ બદલો'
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
                autoFocusAmount={false}
                compactHeader
                pinFooter
                amountInputRef={formAmountInputRef}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Reused Full Details Sheet */}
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

      {/* Reused Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteExpense)}
        title={
          lang === 'hi'
            ? 'यह एंट्री हटाएं?'
            : lang === 'hg'
              ? 'Ye transaction delete karein?'
              : lang === 'gu'
                ? 'આ એન્ટ્રી કાઢી નાખો?'
                : 'Delete transaction?'
        }
        description={
          pendingDeleteExpense
            ? lang === 'hi'
              ? `"${pendingDeleteExpense.description}" (${formatMoney(pendingDeleteExpense.amount, currency)}) हट जाएगा। हटाने के तुरंत बाद Undo कर सकते हैं।`
              : lang === 'hg'
                ? `"${pendingDeleteExpense.description}" (${formatMoney(pendingDeleteExpense.amount, currency)}) delete ho jayega. Baad mein Undo kar sakte hain.`
                : lang === 'gu'
                  ? `"${pendingDeleteExpense.description}" (${formatMoney(pendingDeleteExpense.amount, currency)}) કાઢી નખાશે. તરત જ Undo કરી શકો છો.`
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
