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
  csvEscape,
  currentMonthPrefix,
  downloadTextFile,
  formatIndianDate,
  formatMoney,
  formatMoneyClean,
  todayIso,
} from '@/lib/format';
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
      return {
        startDate: customStart <= customEnd ? customStart : customEnd,
        endDate: customStart <= customEnd ? customEnd : customStart,
        rangeLabel: `${formatIndianDate(customStart, tz)} – ${formatIndianDate(customEnd, tz)}`,
        budgetForPeriod: null as number | null,
        budgetNote: null as string | null,
      };
    }
    const res = resolveMonthlyBudget(data.profile, curMonth);
    return {
      startDate: `${curMonth}-01`,
      endDate: `${curMonth}-31`,
      rangeLabel: `This Month (${curMonth})`,
      budgetForPeriod: res.amount,
      budgetNote: null as string | null,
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
      if ((e.transactionType ?? 'expense') !== 'expense') continue;
      const k = e.memberLabel || 'Self';
      map.set(k, (map.get(k) ?? 0) + toPaise(e.amount));
    }
    return Array.from(map.entries())
      .map(([name, p]) => ({ name, amount: fromPaise(p) }))
      .sort((a, b) => b.amount - a.amount);
  }, [report.filteredExpenses]);

  const merchantTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      if ((e.transactionType ?? 'expense') !== 'expense') continue;
      const k = e.merchant || e.description || 'Unknown';
      map.set(k, (map.get(k) ?? 0) + toPaise(e.amount));
    }
    return Array.from(map.entries())
      .map(([name, p]) => ({ name, amount: fromPaise(p) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 12);
  }, [report.filteredExpenses]);

  const dailyCalendar = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of report.filteredExpenses) {
      if ((e.transactionType ?? 'expense') !== 'expense') continue;
      map.set(e.date, (map.get(e.date) ?? 0) + toPaise(e.amount));
    }
    return Array.from(map.entries())
      .map(([date, p]) => ({ date, amount: fromPaise(p) }))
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
      const spent = data.expenses
        .filter((e) => e.date.startsWith(prefix) && (e.transactionType ?? 'expense') === 'expense')
        .reduce((s, e) => s + e.amount, 0);
      const bRes = resolveMonthlyBudget(data.profile, prefix);
      out.push({
        month: d.toLocaleDateString('en-IN', { month: 'short' }),
        spent,
        budget: bRes.source === 'unavailable' ? 0 : bRes.amount,
      });
    }
    return out;
  }, [data.expenses, data.profile]);

  const handleExportCsv = () => {
    const headers = ['Date', 'Description', 'Category', 'Type', 'Method', 'Member', 'Amount', 'DealSaved'];
    const rows = report.filteredExpenses.map((e) =>
      [
        csvEscape(e.date),
        csvEscape(e.description),
        csvEscape(e.category),
        csvEscape(e.transactionType || 'expense'),
        csvEscape(e.paymentMethod || 'other'),
        csvEscape(e.memberLabel || 'Self'),
        csvEscape(e.amount.toFixed(2)),
        csvEscape((e.dealSavedAmount ?? 0).toFixed(2)),
      ].join(','),
    );
    downloadTextFile(
      `paisabachao-report-${startDate}-to-${endDate}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8;',
    );
    pushToast('Report exported as CSV.', 'success');
  };

  const handleExportXlsx = () => {
    const rows = [
      ['Date', 'Description', 'Category', 'Type', 'Method', 'Member', 'Amount (INR)', 'Deal Saved'],
      ...report.filteredExpenses.map((e) => [
        e.date,
        e.description,
        e.category,
        e.transactionType || 'expense',
        e.paymentMethod || 'other',
        e.memberLabel || 'Self',
        e.amount,
        e.dealSavedAmount ?? 0,
      ]),
    ];
    downloadXlsxFile(
      `paisabachao-report-${startDate}-to-${endDate}.xlsx`,
      'Transactions',
      rows,
    );
    pushToast('Report exported as Excel (.xlsx).', 'success');
  };

  const handleExportJson = () => {
    downloadTextFile(
      `paisabachao-report-${startDate}-to-${endDate}.json`,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          range: { startDate, endDate, label: rangeLabel },
          summary: {
            totalIncome: report.totalIncome,
            netExpenses: report.netExpenses,
            netBalance: report.netBalance,
            transfersTotal: report.transfersTotal,
            loansGivenTotal: report.loansGivenTotal,
            loansReceivedTotal: report.loansReceivedTotal,
            ccPaymentsTotal: report.ccPaymentsTotal,
            netWorth: netWorth.netWorth,
          },
          categoryTotals: report.categoryTotals,
          paymentMethodTotals: report.paymentMethodTotals,
          transactions: report.filteredExpenses,
        },
        null,
        2,
      ),
      'application/json',
    );
    pushToast('Report exported as JSON.', 'success');
  };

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
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">From</label>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">To</label>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="pb-input"
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Summary KPI Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">Total Income</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-[#087F5B]">
              {formatMoneyClean(report.totalIncome, currency)}
            </div>
          </div>
          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">Net Expenses</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-[#C2413B]">
              {formatMoneyClean(report.netExpenses, currency)}
            </div>
            {report.refundsTotal > 0 ? (
              <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
                Includes -{formatMoneyClean(report.refundsTotal, currency)} refunds
              </div>
            ) : null}
          </div>
          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">Savings %</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">
              {savingsPct !== null ? `${savingsPct}%` : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
              Net: {formatMoneyClean(report.netBalance, currency)}
            </div>
          </div>
          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
              {budgetForPeriod !== null ? 'Budget Remaining' : 'Net Worth'}
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-[#087F5B]">
              {budgetForPeriod !== null
                ? formatMoneyClean(budgetForPeriod - report.netExpenses, currency)
                : formatMoneyClean(netWorth.netWorth, currency)}
            </div>
            {budgetNote ? (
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
                        <span className="font-extrabold tabular-nums">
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
