import React, { Suspense, lazy, useMemo, useState } from 'react';
import { BarChart3, Calendar, Download, FileSpreadsheet, Info, Printer, X } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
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
  currentMonthPrefix,
  downloadTextFile,
  formatIndianDate,
  formatMoney,
  formatMoneyClean,
  todayIso,
} from '@/lib/format';
import { buildReconciledReportExport, getMonthDateRange } from '@/lib/reportExports';
import { downloadXlsxFile } from '@/lib/xlsxExport';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';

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

export const ReportsPage: React.FC = () => {
  const { data, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);
  const curMonth = currentMonthPrefix(tz);

  const [preset, setPreset] = useState<RangePreset>('month');
  const [viewTab, setViewTab] = useState<ReportViewTab>('overview');
  const [customStart, setCustomStart] = useState(`${curMonth}-01`);
  const [customEnd, setCustomEnd] = useState(today);
  const [drillCategory, setDrillCategory] = useState<string | null>(null);

  const customDatesReversed = preset === 'custom' && Boolean(customStart && customEnd && customStart > customEnd);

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
      }),
    [startDate, endDate, data.expenses, data.incomes, data.goals],
  );

  const accountBalances = useMemo(
    () => computeAccountBalances(data.accounts ?? [], data.expenses, data.incomes),
    [data.accounts, data.expenses, data.incomes],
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
    const map = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx !== 'expense' && tx !== 'refund') continue;
      const k = e.memberLabel || 'Self';
      const delta = tx === 'refund' ? -toPaise(e.amount) : toPaise(e.amount);
      map.set(k, (map.get(k) ?? 0) + delta);
    }
    return Array.from(map.entries())
      .map(([name, p]) => ({ name, amount: fromPaise(Math.max(0, p)) }))
      .filter((m) => m.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  }, [report.filteredExpenses]);

  const merchantTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx !== 'expense' && tx !== 'refund') continue;
      const k = e.merchant || e.description || 'Unknown';
      const delta = tx === 'refund' ? -toPaise(e.amount) : toPaise(e.amount);
      map.set(k, (map.get(k) ?? 0) + delta);
    }
    return Array.from(map.entries())
      .map(([name, p]) => ({ name, amount: fromPaise(Math.max(0, p)) }))
      .filter((m) => m.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 12);
  }, [report.filteredExpenses]);

  const dailyCalendar = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      const tx = e.transactionType ?? 'expense';
      if (tx !== 'expense' && tx !== 'refund') continue;
      const delta = tx === 'refund' ? -toPaise(e.amount) : toPaise(e.amount);
      map.set(e.date, (map.get(e.date) ?? 0) + delta);
    }
    return Array.from(map.entries())
      .map(([date, p]) => ({ date, amount: fromPaise(Math.max(0, p)) }))
      .filter((d) => d.amount > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [report.filteredExpenses]);

  const drilledExpenses = useMemo(
    () =>
      drillCategory
        ? report.filteredExpenses.filter((e) => e.category === drillCategory)
        : [],
    [drillCategory, report.filteredExpenses],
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
      }),
    [startDate, endDate, data.expenses, data.incomes, data.goals, budgetForPeriod],
  );

  const matchingIncomes = useMemo(
    () =>
      data.incomes.filter((i) => i.receivedDate >= startDate && i.receivedDate <= endDate),
    [data.incomes, startDate, endDate],
  );

  const handleExportCsv = () => {
    downloadTextFile(
      `paisabachao-report-${startDate}-to-${endDate}.csv`,
      exportBundle.csvText,
      'text/csv;charset=utf-8;',
    );
    pushToast('Reconciled CSV report (income, expenses, refunds & summary) downloaded.', 'success');
  };

  const handleExportXlsx = () => {
    downloadXlsxFile(
      `paisabachao-report-${startDate}-to-${endDate}.xlsx`,
      'Report',
      exportBundle.xlsxRows,
    );
    pushToast('Reconciled Excel (.xlsx) report downloaded.', 'success');
  };

  const handleExportJson = () => {
    downloadTextFile(
      `paisabachao-report-${startDate}-to-${endDate}.json`,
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
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="pb-heading-screen">{t(lang, 'reports')}</h1>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              Accurate financial analytics for {rangeLabel}
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={handleExportXlsx} className="pb-btn-secondary min-h-[44px] px-3 text-xs">
              <FileSpreadsheet className="h-4 w-4" /> XLSX
            </button>
            <button type="button" onClick={handleExportCsv} className="pb-btn-secondary min-h-[44px] px-3 text-xs">
              <Download className="h-4 w-4" /> CSV
            </button>
            <button type="button" onClick={handleExportJson} className="pb-btn-secondary min-h-[44px] px-3 text-xs">
              <Download className="h-4 w-4" /> JSON
            </button>
            <button type="button" onClick={() => window.print()} className="pb-btn-secondary min-h-[44px] px-3 text-xs">
              <Printer className="h-4 w-4" /> PDF
            </button>
          </div>
        </div>

        {/* Date Range Presets */}
        <div className="no-print pb-card p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['week', 'This Week'],
                ['last_week', 'Last Week'],
                ['month', 'This Month'],
                ['last_month', 'Last Month'],
                ['fy', 'FY (Apr–Mar)'],
                ['cal_year', 'Calendar Year'],
                ['custom', 'Custom'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setPreset(k);
                  setDrillCategory(null);
                }}
                className={`min-h-[42px] rounded-xl px-3 text-xs font-bold ${
                  preset === k
                    ? 'bg-[#087F5B] text-white'
                    : 'border border-[var(--pb-border)] bg-[var(--pb-surface)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'custom' ? (
            <div className="space-y-2.5">
              <div className="grid gap-3 sm:grid-cols-2">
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
                    <strong>{formatIndianDate(startDate, tz)} – {formatIndianDate(endDate, tz)}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const prevStart = customStart;
                      setCustomStart(customEnd);
                      setCustomEnd(prevStart);
                    }}
                    className="rounded-lg border border-amber-400 bg-white px-2.5 py-1.5 font-bold text-amber-950 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-200"
                  >
                    Swap dates
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="pb-card p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-bold uppercase text-[var(--pb-text-secondary)]">Total Income</div>
            <div className="mt-1 text-lg sm:text-xl font-extrabold tabular-nums text-[#087F5B]">
              {formatMoneyClean(report.totalIncome, currency)}
            </div>
          </div>
          <div className="pb-card p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-bold uppercase text-[var(--pb-text-secondary)]">Net Expenses</div>
            <div className="mt-1 text-lg sm:text-xl font-extrabold tabular-nums text-[#C2413B]">
              {formatMoneyClean(report.netExpenses, currency)}
            </div>
            {report.refundsTotal > 0 ? (
              <div className="mt-0.5 text-[11px] text-[var(--pb-text-secondary)]">
                After −{formatMoneyClean(report.refundsTotal, currency)} refund(s)
              </div>
            ) : null}
          </div>
          <div className="pb-card p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-bold uppercase text-[var(--pb-text-secondary)]">Savings %</div>
            <div className="mt-1 text-lg sm:text-xl font-extrabold tabular-nums">
              {savingsPct !== null ? `${savingsPct}%` : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--pb-text-secondary)] tabular-nums">
              Net: {formatMoneyClean(report.netBalance, currency)}
            </div>
          </div>
          <div
            className={`pb-card p-3 sm:p-4 ${
              isOverBudget
                ? 'border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/35'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
              <span>
                {budgetForPeriod !== null
                  ? isOverBudget
                    ? 'Over Budget'
                    : 'Budget Remaining'
                  : 'Net Worth'}
              </span>
              {isOverBudget ? (
                <span className="rounded bg-[#C2413B] px-1.5 py-0.5 text-[10px] font-extrabold normal-case text-white">
                  Overspent
                </span>
              ) : null}
            </div>
            <div
              className={`mt-1 text-lg sm:text-xl font-extrabold tabular-nums ${
                isOverBudget ? 'text-[#C2413B] dark:text-red-300' : 'text-[#087F5B] dark:text-emerald-300'
              }`}
            >
              {budgetVariance !== null
                ? isOverBudget
                  ? `${formatMoneyClean(Math.abs(budgetVariance), currency)} over`
                  : formatMoneyClean(budgetVariance, currency)
                : formatMoneyClean(netWorth.netWorth, currency)}
            </div>
            {budgetForPeriod !== null && budgetForPeriod > 0 ? (
              <div className="mt-1.5 space-y-1">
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
                      isOverBudget ? 'bg-[#C2413B]' : budgetUsedPct >= 85 ? 'bg-[#B45309]' : 'bg-[#087F5B]'
                    }`}
                    style={{ width: `${budgetUsedPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-[var(--pb-text-secondary)] tabular-nums">
                  Budget: {formatMoneyClean(budgetForPeriod, currency)}
                </div>
              </div>
            ) : budgetNote ? (
              <div className="mt-0.5 text-[11px] text-[var(--pb-text-secondary)]">{budgetNote}</div>
            ) : null}
          </div>
        </div>

        {/* Report View Sub-tabs */}
        <div role="tablist" className="no-print flex flex-wrap gap-2">
          {([
            ['overview', 'Overview & Categories'],
            ['accounts_worth', 'Accounts, Loans & Net Worth'],
            ['people_merchants', 'Members & Merchants'],
            ['calendar', 'Expense Calendar'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={viewTab === id}
              onClick={() => setViewTab(id)}
              className={`min-h-[44px] rounded-xl border px-3.5 text-xs font-bold ${
                viewTab === id
                  ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200'
                  : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {viewTab === 'overview' ? (
          report.filteredExpenses.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No expenses in this period"
              description="Select a wider date range or add transactions to view category & payment charts."
            />
          ) : (
            <div className="space-y-5">
              <div className="grid gap-5 md:grid-cols-2">
                <div className="pb-card p-5 space-y-3">
                  <h2 className="pb-heading-section">Category Breakdown</h2>
                  <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-[var(--pb-surface-muted)]" />}>
                    <CategoryBreakdownChart
                      data={report.categoryTotals.map((c) => ({ name: c.category, value: c.amount }))}
                      currency={currency}
                    />
                  </Suspense>
                  <p className="flex items-start gap-1.5 text-xs text-[var(--pb-text-secondary)]">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087F5B]" />
                    Tap any category row below to inspect underlying transactions.
                  </p>
                </div>

                <div className="pb-card p-5 space-y-3">
                  <h2 className="pb-heading-section">6-Month Spend vs Recorded Budget</h2>
                  <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-[var(--pb-surface-muted)]" />}>
                    <MonthlyComparisonChart data={sixMonthSeries} currency={currency} />
                  </Suspense>
                </div>
              </div>

              {/* Drilldown Drawer */}
              {drillCategory ? (
                <div className="pb-card border-2 border-[#087F5B] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-extrabold">
                      {getCategoryLabel(drillCategory, lang)} Transactions ({drilledExpenses.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setDrillCategory(null)}
                      aria-label="Close drilldown"
                      className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <ul className="divide-y divide-[var(--pb-border)] text-sm">
                    {drilledExpenses.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="font-bold">{e.description}</div>
                          <div className="text-xs text-[var(--pb-text-secondary)]">
                            {formatIndianDate(e.date, tz)} • {getPaymentMethodLabel(e.paymentMethod, lang)}
                          </div>
                        </div>
                        <span
                          className={`font-extrabold tabular-nums ${
                            e.transactionType === 'refund'
                              ? 'text-[#087F5B]'
                              : e.transactionType === 'transfer'
                                ? 'text-[var(--pb-info)]'
                                : ''
                          }`}
                        >
                          {e.transactionType === 'refund' ? '+' : e.transactionType === 'transfer' ? '⇄ ' : ''}
                          {formatMoney(e.amount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="grid gap-5 md:grid-cols-2">
                <div className="pb-card p-5 space-y-3">
                  <h2 className="pb-heading-section">Top Categories (Tap to Drill Down)</h2>
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--pb-border)] text-xs uppercase text-[var(--pb-text-secondary)]">
                        <th className="py-2">Category</th>
                        <th className="py-2 text-right">Amount</th>
                        <th className="py-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pb-border)]">
                      {report.categoryTotals.map((c) => {
                        const pct =
                          report.netExpenses > 0
                            ? Math.round((c.amount / report.netExpenses) * 100)
                            : 0;
                        return (
                          <tr
                            key={c.category}
                            onClick={() => setDrillCategory(c.category)}
                            className="cursor-pointer hover:bg-[var(--pb-surface-muted)]"
                          >
                            <td className="py-2.5 font-semibold text-[#087F5B] dark:text-emerald-300 underline decoration-dotted">
                              {getCategoryLabel(c.category, lang)}
                            </td>
                            <td className="py-2.5 text-right tabular-nums font-bold">
                              {formatMoney(c.amount, currency)}
                            </td>
                            <td className="py-2.5 text-right tabular-nums text-[var(--pb-text-secondary)]">
                              {pct}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="pb-card p-5 space-y-3">
                  <h2 className="pb-heading-section">Payment Method Breakdown</h2>
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--pb-border)] text-xs uppercase text-[var(--pb-text-secondary)]">
                        <th className="py-2">Method</th>
                        <th className="py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pb-border)]">
                      {report.paymentMethodTotals.map((pm) => (
                        <tr key={pm.method}>
                          <td className="py-2.5 font-semibold">
                            {getPaymentMethodLabel(pm.method, lang)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums font-bold">
                            {formatMoney(pm.amount, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )
        ) : null}

        {viewTab === 'accounts_worth' ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="pb-card p-4">
                <div className="text-xs font-bold text-[var(--pb-text-secondary)]">Transfers (Excluded)</div>
                <div className="mt-1 text-lg font-extrabold tabular-nums">{formatMoneyClean(report.transfersTotal, currency)}</div>
              </div>
              <div className="pb-card p-4">
                <div className="text-xs font-bold text-[var(--pb-text-secondary)]">CC Bill Payments (Excluded)</div>
                <div className="mt-1 text-lg font-extrabold tabular-nums">{formatMoneyClean(report.ccPaymentsTotal, currency)}</div>
              </div>
              <div className="pb-card p-4">
                <div className="text-xs font-bold text-[var(--pb-text-secondary)]">Udhar Receivable</div>
                <div className="mt-1 text-lg font-extrabold tabular-nums text-[#087F5B]">{formatMoneyClean(udharSummary.totalReceivable, currency)}</div>
              </div>
              <div className="pb-card p-4">
                <div className="text-xs font-bold text-[var(--pb-text-secondary)]">Udhar Payable</div>
                <div className="mt-1 text-lg font-extrabold tabular-nums text-[#C2413B]">{formatMoneyClean(udharSummary.totalPayable, currency)}</div>
              </div>
            </div>
            <div className="pb-card p-5 space-y-2.5">
              <h2 className="pb-heading-section">Account-wise Balances</h2>
              <ul className="divide-y divide-[var(--pb-border)] text-sm">
                {accountBalances.map((item) => (
                  <li key={item.account.id} className="flex justify-between py-2.5">
                    <span className="font-bold">
                      {item.account.name}{' '}
                      <span className="text-xs font-normal text-[var(--pb-text-secondary)]">
                        ({item.isLiability ? 'Liability / Owed' : item.account.kind})
                      </span>
                    </span>
                    <span className={`font-extrabold tabular-nums ${item.isLiability && item.balance > 0 ? 'text-[#C2413B]' : 'text-[#087F5B]'}`}>
                      {formatMoneyClean(item.balance, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {viewTab === 'people_merchants' ? (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="pb-card p-5 space-y-3">
              <h2 className="pb-heading-section">Family Member Spending</h2>
              {memberTotals.length === 0 ? (
                <p className="text-xs text-[var(--pb-text-secondary)]">No spending records in this period.</p>
              ) : (
                <ul className="divide-y divide-[var(--pb-border)] text-sm">
                  {memberTotals.map((m) => (
                    <li key={m.name} className="flex justify-between py-2.5">
                      <span className="font-semibold">{m.name}</span>
                      <span className="font-extrabold tabular-nums">{formatMoneyClean(m.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="pb-card p-5 space-y-3">
              <h2 className="pb-heading-section">Top Merchants / Descriptions</h2>
              {merchantTotals.length === 0 ? (
                <p className="text-xs text-[var(--pb-text-secondary)]">No spending records in this period.</p>
              ) : (
                <ul className="divide-y divide-[var(--pb-border)] text-sm">
                  {merchantTotals.map((m) => (
                    <li key={m.name} className="flex justify-between py-2.5">
                      <span className="truncate font-semibold">{m.name}</span>
                      <span className="font-extrabold tabular-nums">{formatMoneyClean(m.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {viewTab === 'calendar' ? (
          <div className="pb-card p-5 space-y-3">
            <h2 className="pb-heading-section flex items-center gap-2">
              <Calendar className="h-5 w-5 text-[#087F5B]" /> Expense Calendar (Daily Totals)
            </h2>
            {dailyCalendar.length === 0 ? (
              <p className="text-xs text-[var(--pb-text-secondary)]">No expense days recorded in this range.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {dailyCalendar.map((day) => (
                  <div key={day.date} className="rounded-xl border border-[var(--pb-border)] p-3 flex items-center justify-between">
                    <span className="text-xs font-bold">{formatIndianDate(day.date, tz)}</span>
                    <span className="text-sm font-extrabold tabular-nums text-[#C2413B]">
                      {formatMoneyClean(day.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </AppShell>
  );
};
