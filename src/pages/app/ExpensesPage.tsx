import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { QuickExpenseForm } from '@/components/expenses/QuickExpenseForm';
import { CategoryBreakdownChart, MonthlyComparisonChart } from '@/components/charts/SpendingCharts';
import { useData } from '@/context/DataContext';
import {
  csvEscape,
  currentMonthPrefix,
  downloadTextFile,
  formatMoney,
  todayIso,
} from '@/lib/format';
import { t } from '@/lib/i18n';
import type { ExpenseEntry } from '@/types/domain';

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';
type ExpensesSectionTab = 'expenses' | 'budget' | 'charts';

export const ExpensesPage: React.FC = () => {
  const {
    data,
    updateProfile,
    addCategory,
    updateCategoryLimit,
    deleteCategory,
    addIncome,
    deleteIncome,
    deleteExpense,
    addGoal,
    updateGoalSaved,
    deleteGoal,
    pushToast,
  } = useData();

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const today = todayIso();
  const monthPrefix = currentMonthPrefix();

  const [sectionTab, setSectionTab] = useState<ExpensesSectionTab>('expenses');
  const [editingExpense, setEditingExpense] = useState<ExpenseEntry | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Filters
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [memberFilter, setMemberFilter] = useState('ALL');

  // Budget & Category Form
  const [budgetInput, setBudgetInput] = useState(String(data.profile.monthlyBudget));
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryLimit, setNewCategoryLimit] = useState('');

  // Income Form
  const [incomeSource, setIncomeSource] = useState('');
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeFrequency, setIncomeFrequency] = useState<'monthly' | 'weekly' | 'one-time'>(
    'monthly',
  );

  // Savings Goal Form
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');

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
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000).toLocaleDateString('en-CA');
    const yearPrefix = String(now.getFullYear());

    return data.expenses.filter((e) => {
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
    });
  }, [data.expenses, period, today, monthPrefix, categoryFilter, memberFilter, searchTerm]);

  const periodTotal = filteredExpenses.reduce((s, e) => s + e.amount, 0);
  const currentMonthExpenses = data.expenses.filter((e) => e.date.startsWith(monthPrefix));

  const categorySpendMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of currentMonthExpenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return map;
  }, [currentMonthExpenses]);

  const memberSpendSummary = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of filteredExpenses) {
      map.set(e.memberLabel, (map.get(e.memberLabel) ?? 0) + e.amount);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredExpenses]);

  const chartCategoryData = data.categories.map((cat) => ({
    name: cat.name,
    value: filteredExpenses
      .filter((e) => e.category === cat.name)
      .reduce((s, e) => s + e.amount, 0),
  }));

  const chartMonthData = useMemo(() => {
    const out: Array<{ month: string; spent: number; budget: number }> = [];
    const now = new Date();
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const spent = data.expenses
        .filter((e) => e.date.startsWith(prefix))
        .reduce((s, e) => s + e.amount, 0);
      out.push({
        month: d.toLocaleDateString('en-IN', { month: 'short' }),
        spent,
        budget: data.profile.monthlyBudget,
      });
    }
    return out;
  }, [data.expenses, data.profile.monthlyBudget]);

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Description',
      'Category',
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
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {t(lang, 'expenses')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {lang === 'hi'
                ? 'खर्च जोड़ें, बजट सेट करें और खर्च इतिहास देखें।'
                : lang === 'hg'
                  ? 'Kharcha add karein, budget set karein aur history dekhein.'
                  : 'Add daily expenses, set budgets, and review category spending.'}
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={handleExportCsv} className="pb-btn-secondary text-xs">
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="pb-btn-secondary text-xs"
            >
              <Printer className="h-4 w-4" /> Print
            </button>
          </div>
        </div>

        {/* Clean Section Switcher */}
        <div className="no-print flex flex-wrap gap-2">
          {(
            [
              ['expenses', lang === 'hi' ? 'खर्च' : lang === 'hg' ? 'Kharcha' : 'Expenses'],
              [
                'budget',
                lang === 'hi'
                  ? 'बजट और आय'
                  : lang === 'hg'
                    ? 'Budget & Limits'
                    : 'Budgets & Income',
              ],
              ['charts', lang === 'hi' ? 'चार्ट' : lang === 'hg' ? 'Charts' : 'Charts & Summary'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSectionTab(key)}
              className={`min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                sectionTab === key
                  ? 'bg-brand-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {sectionTab === 'expenses' ? (
          <>
            {/* Quick Add / Edit Expense */}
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
                  <h2 className="text-lg font-bold tabular-nums">
                    {t(lang, 'totalExpenses')}: {formatMoney(periodTotal, currency)}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Showing {filteredExpenses.length} entries
                  </p>
                </div>

                <div className="no-print flex flex-wrap gap-1.5">
                  {(['daily', 'weekly', 'monthly', 'yearly', 'all'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-semibold capitalize ${
                        period === p
                          ? 'bg-brand-600 text-white'
                          : 'border border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="no-print grid gap-3 sm:grid-cols-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search description..."
                    className="pb-input pl-9"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="pb-input"
                >
                  <option value="ALL">All categories</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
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
                <EmptyState
                  icon={Search}
                  title="No expenses match this filter"
                  description="Try changing the period or add a new expense above."
                />
              ) : (
                <>
                  {/* Mobile Card List (zero horizontal scroll at 360px!) */}
                  <ul className="space-y-2.5 md:hidden">
                    {filteredExpenses.map((exp) => (
                      <li
                        key={exp.id}
                        className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white break-words">
                              {exp.description}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {exp.category} • {exp.date}
                              {exp.memberLabel ? ` • ${exp.memberLabel}` : ''}
                            </div>
                            {exp.isRecurring ? (
                              <span className="mt-1 inline-block rounded-md bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">
                                Recurring: {exp.recurrenceInterval}
                              </span>
                            ) : null}
                          </div>
                          <div className="shrink-0 text-right font-bold tabular-nums text-base">
                            {formatMoney(exp.amount, currency)}
                          </div>
                        </div>

                        <div className="no-print mt-2.5 flex items-center justify-end gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => startEdit(exp)}
                            aria-label={`Edit ${exp.description}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                          >
                            <Edit3 className="h-4 w-4" /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === exp.id}
                            onClick={() => void handleDeleteExpense(exp)}
                            aria-label={`Delete ${exp.description}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-4 w-4" /> Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                          <th className="py-3 pr-3">Date</th>
                          <th className="py-3 pr-3">Description</th>
                          <th className="py-3 pr-3">Category</th>
                          <th className="py-3 pr-3">Member</th>
                          <th className="py-3 pr-3">Visibility</th>
                          <th className="py-3 pr-3 text-right">Amount</th>
                          <th className="no-print py-3 pl-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredExpenses.map((exp) => (
                          <tr key={exp.id}>
                            <td className="py-3 pr-3 whitespace-nowrap">{exp.date}</td>
                            <td className="py-3 pr-3 font-medium">
                              {exp.description}
                              {exp.isRecurring ? (
                                <span className="ml-2 rounded-md bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">
                                  {exp.recurrenceInterval}
                                </span>
                              ) : null}
                            </td>
                            <td className="py-3 pr-3">{exp.category}</td>
                            <td className="py-3 pr-3">{exp.memberLabel}</td>
                            <td className="py-3 pr-3 capitalize text-xs text-slate-500">
                              {exp.visibility}
                            </td>
                            <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                              {formatMoney(exp.amount, currency)}
                            </td>
                            <td className="no-print py-3 pl-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => startEdit(exp)}
                                aria-label={`Edit ${exp.description}`}
                                className="mr-1 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === exp.id}
                                onClick={() => void handleDeleteExpense(exp)}
                                aria-label={`Delete ${exp.description}`}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-red-500 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </>
        ) : null}

        {sectionTab === 'budget' ? (
          <div className="space-y-5">
            {/* Monthly Budget + Income + Goals */}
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
                <h2 className="text-base font-bold">Monthly Household Budget</h2>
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
                <h2 className="text-base font-bold">Income Management</h2>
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
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950"
                      >
                        <span className="truncate pr-2">
                          {inc.source} ({inc.frequency})
                        </span>
                        <span className="flex items-center gap-1 font-semibold shrink-0">
                          {formatMoney(inc.amount, currency)}
                          <button
                            type="button"
                            onClick={() => void deleteIncome(inc.id)}
                            aria-label="Delete income"
                            className="flex h-11 w-11 items-center justify-center text-red-500 hover:text-red-700"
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
                  <h2 className="text-base font-bold">Category Budgets & Custom Categories</h2>
                  <p className="text-xs text-slate-500">
                    Optional monthly limits trigger early warnings at 85% and over-limit alerts.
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
                      className={`rounded-xl border p-3.5 ${
                        over
                          ? 'border-red-300 bg-red-50/60 dark:border-red-800 dark:bg-red-950/30'
                          : near
                            ? 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30'
                            : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">{cat.name}</span>
                        {!cat.isDefault ? (
                          <button
                            type="button"
                            onClick={() => void deleteCategory(cat.id)}
                            aria-label={`Delete ${cat.name}`}
                            className="flex h-11 w-11 items-center justify-center text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-1 text-base font-bold tabular-nums">
                        {formatMoney(spent, currency)}
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span className="text-slate-500">Limit:</span>
                        <input
                          type="number"
                          min={0}
                          placeholder="None"
                          defaultValue={limit ?? ''}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            void updateCategoryLimit(cat.id, v ? Math.max(0, Number(v)) : null);
                          }}
                          className="min-h-[44px] w-28 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      {limit !== null ? (
                        <>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <div
                              className={`h-full ${
                                over ? 'bg-red-600' : near ? 'bg-amber-500' : 'bg-brand-600'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {over || near ? (
                            <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-300">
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

            {/* Savings Goals */}
            <div className="pb-card p-5 space-y-4">
              <h2 className="text-base font-bold">Savings Goals</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const tVal = Number(goalTarget);
                  if (!goalTitle.trim() || !Number.isFinite(tVal) || tVal <= 0) return;
                  const res = await addGoal({
                    title: goalTitle.trim(),
                    targetAmount: tVal,
                    savedAmount: 0,
                    targetDate: null,
                    status: 'active',
                  });
                  if (res.ok) {
                    setGoalTitle('');
                    setGoalTarget('');
                    pushToast('Savings goal added.', 'success');
                  }
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="Goal name"
                  className="pb-input flex-1 min-w-[160px]"
                />
                <input
                  type="number"
                  min={1}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  placeholder="Target ₹"
                  className="pb-input w-full sm:w-36"
                />
                <button type="submit" className="pb-btn-primary w-full sm:w-auto text-xs">
                  Add Goal
                </button>
              </form>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.goals.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{g.title}</span>
                      <button
                        type="button"
                        onClick={() => void deleteGoal(g.id)}
                        aria-label={`Delete goal ${g.title}`}
                        className="flex h-11 w-11 items-center justify-center text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span>Saved ₹:</span>
                      <input
                        type="number"
                        min={0}
                        defaultValue={g.savedAmount}
                        onBlur={(e) =>
                          void updateGoalSaved(g.id, Math.max(0, Number(e.target.value) || 0))
                        }
                        className="min-h-[44px] w-28 rounded-xl border border-slate-300 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <span className="text-slate-500">/ {formatMoney(g.targetAmount, currency)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {sectionTab === 'charts' ? (
          <div className="space-y-5">
            <div className="pb-card p-5 space-y-3">
              <h2 className="text-base font-bold">Family Member-wise Spending</h2>
              <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                {memberSpendSummary.length === 0 ? (
                  <li className="text-xs text-slate-500">No entries in selected period.</li>
                ) : (
                  memberSpendSummary.map(([member, total]) => (
                    <li
                      key={member}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-950"
                    >
                      <span>{member}</span>
                      <span className="font-bold tabular-nums">{formatMoney(total, currency)}</span>
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="pb-card p-5">
                <h3 className="mb-2 text-sm font-bold">Category Share</h3>
                <CategoryBreakdownChart data={chartCategoryData} currency={currency} />
              </div>
              <div className="pb-card p-5">
                <h3 className="mb-2 text-sm font-bold">6-Month Spend vs Budget</h3>
                <MonthlyComparisonChart data={chartMonthData} currency={currency} />
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
};
