import React, { Suspense, lazy, useMemo, useState } from 'react';
import { BarChart3, Download, Info, Printer } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import {
  computeDateRangeSummary,
  getIndianFinancialYearRange,
  resolveMonthlyBudget,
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
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';

// Lazy-loaded chart components to keep initial bundle lean on slow networks
const CategoryBreakdownChart = lazy(() =>
  import('@/components/charts/SpendingCharts').then((m) => ({ default: m.CategoryBreakdownChart })),
);
const MonthlyComparisonChart = lazy(() =>
  import('@/components/charts/SpendingCharts').then((m) => ({ default: m.MonthlyComparisonChart })),
);

type RangePreset = 'today' | 'week' | 'month' | 'last_month' | 'fy' | 'custom';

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
  const [customStart, setCustomStart] = useState(`${curMonth}-01`);
  const [customEnd, setCustomEnd] = useState(today);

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
    if (preset === 'week') {
      const start = shiftDate(today, -6);
      return {
        startDate: start,
        endDate: today,
        rangeLabel: `Last 7 Days (${formatIndianDate(start, tz)} – ${formatIndianDate(today, tz)})`,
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

  // 6-Month comparison using historical monthly budgets where recorded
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

  const potentialShoppingSavings = data.savedComparisons[0]?.estimatedSavingsVsBestSingle ?? 0;

  const handleExportCsv = () => {
    const headers = ['Date', 'Description', 'Category', 'Type', 'Method', 'Amount', 'DealSaved'];
    const rows = report.filteredExpenses.map((e) =>
      [
        csvEscape(e.date),
        csvEscape(e.description),
        csvEscape(e.category),
        csvEscape(e.transactionType || 'expense'),
        csvEscape(e.paymentMethod || 'other'),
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

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="pb-heading-screen">{t(lang, 'reports')}</h1>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              Clear financial breakdown for {rangeLabel}
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={handleExportCsv} className="pb-btn-secondary text-xs">
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button type="button" onClick={() => window.print()} className="pb-btn-secondary text-xs">
              <Printer className="h-4 w-4" /> Print / Save PDF
            </button>
          </div>
        </div>

        {/* Date Range Presets */}
        <div className="no-print pb-card p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['today', 'Today'],
                ['week', 'This Week'],
                ['month', 'This Month'],
                ['last_month', 'Last Month'],
                ['fy', 'Financial Year'],
                ['custom', 'Custom Range'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={`min-h-[44px] rounded-xl px-3.5 text-xs font-bold ${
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

        {/* Strict Separation Summary Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
              Total Income
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-[#087F5B]">
              {formatMoneyClean(report.totalIncome, currency)}
            </div>
          </div>

          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
              Net Expenses
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-[#C2413B]">
              {formatMoneyClean(report.netExpenses, currency)}
            </div>
            {report.refundsTotal > 0 ? (
              <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
                (Includes -{formatMoneyClean(report.refundsTotal, currency)} refunds)
              </div>
            ) : null}
          </div>

          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
              Net Balance (Income − Expenses)
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">
              {formatMoneyClean(report.netBalance, currency)}
            </div>
          </div>

          <div className="pb-card p-4">
            <div className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
              {budgetForPeriod !== null ? 'Budget Remaining' : 'Goal Contributions'}
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">
              {budgetForPeriod !== null
                ? formatMoneyClean(budgetForPeriod - report.netExpenses, currency)
                : formatMoneyClean(report.goalContributionsTotal, currency)}
            </div>
            {budgetNote ? (
              <div className="mt-0.5 text-[11px] text-[var(--pb-text-secondary)]">{budgetNote}</div>
            ) : null}
          </div>
        </div>

        {/* Actual vs Potential Savings Distinction */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="pb-card p-4">
            <div className="text-xs font-bold text-[var(--pb-text-secondary)]">
              Actual Recorded Deal Savings
            </div>
            <div className="mt-1 text-lg font-extrabold tabular-nums text-[#087F5B]">
              {formatMoneyClean(report.actualDealSavings, currency)}
            </div>
          </div>
          <div className="pb-card p-4">
            <div className="text-xs font-bold text-[var(--pb-text-secondary)]">
              Transfers (Excluded from Spend)
            </div>
            <div className="mt-1 text-lg font-extrabold tabular-nums">
              {formatMoneyClean(report.transfersTotal, currency)}
            </div>
          </div>
          <div className="pb-card p-4">
            <div className="text-xs font-bold text-[var(--pb-text-secondary)]">
              Potential Smart Basket Saving (Est.)
            </div>
            <div className="mt-1 text-lg font-extrabold tabular-nums text-[#2563EB]">
              {formatMoneyClean(potentialShoppingSavings, currency)}
            </div>
          </div>
        </div>

        {report.filteredExpenses.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No expenses in this period"
            description="Select a wider date range or add transactions to view category & payment charts."
          />
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-2">
              <div className="pb-card p-5 space-y-3">
                <h2 className="pb-heading-section">Category Breakdown</h2>
                <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-[var(--pb-surface-muted)]" />}>
                  <CategoryBreakdownChart
                    data={report.categoryTotals.map((c) => ({ name: c.category, value: c.amount }))}
                    currency={currency}
                  />
                </Suspense>
                {report.categoryTotals[0] ? (
                  <p className="flex items-start gap-1.5 text-xs text-[var(--pb-text-secondary)]">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087F5B]" />
                    Top spending category is <strong>{getCategoryLabel(report.categoryTotals[0].category, lang)}</strong> at{' '}
                    {formatMoneyClean(report.categoryTotals[0].amount, currency)}.
                  </p>
                ) : null}
              </div>

              <div className="pb-card p-5 space-y-3">
                <h2 className="pb-heading-section">6-Month Spend vs Recorded Budget</h2>
                <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-[var(--pb-surface-muted)]" />}>
                  <MonthlyComparisonChart data={sixMonthSeries} currency={currency} />
                </Suspense>
                <p className="flex items-start gap-1.5 text-xs text-[var(--pb-text-secondary)]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087F5B]" />
                  Past months only show a budget bar where a historical monthly budget was recorded.
                </p>
              </div>
            </div>

            {/* Accessible Data Tables */}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="pb-card p-5 space-y-3">
                <h2 className="pb-heading-section">Top Categories Table</h2>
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
                        <tr key={c.category}>
                          <td className="py-2.5 font-semibold">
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
          </>
        )}
      </div>
    </AppShell>
  );
};
