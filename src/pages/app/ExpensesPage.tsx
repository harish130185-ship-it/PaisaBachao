import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { CategoryBreakdownChart, MonthlyComparisonChart } from '@/components/charts/SpendingCharts';
import { useData } from '@/context/DataContext';
import {
  csvEscape,
  currentMonthPrefix,
  downloadTextFile,
  formatMoney,
  todayIso,
} from '@/lib/format';
import type { ExpenseEntry } from '@/types/domain';

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

export const ExpensesPage: React.FC = () => {
  const {
    data,
    updateProfile,
    addCategory,
    updateCategoryLimit,
    deleteCategory,
    addIncome,
    deleteIncome,
    addExpense,
    updateExpense,
    deleteExpense,
    addGoal,
    updateGoalSaved,
    deleteGoal,
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const today = todayIso();
  const monthPrefix = currentMonthPrefix();

  // Expense Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(data.categories[0]?.name || 'Grocery');
  const [memberLabel, setMemberLabel] = useState(data.localFamilyLabels[0] || 'Me');
  const [date, setDate] = useState(today);
  const [visibility, setVisibility] = useState<'private' | 'family'>('private');
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceInterval, setRecurrenceInterval] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [nextDueDate, setNextDueDate] = useState('');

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
  const [incomeFrequency, setIncomeFrequency] = useState<'monthly' | 'weekly' | 'one-time'>('monthly');

  // Savings Goal Form
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!description.trim() || !Number.isFinite(numeric) || numeric < 0) return;

    const payload: Omit<ExpenseEntry, 'id'> = {
      description: description.trim(),
      amount: numeric,
      category,
      memberLabel,
      date,
      visibility,
      familyId: visibility === 'family' ? (data.familyGroup?.id ?? null) : null,
      isRecurring,
      recurrenceInterval: isRecurring ? recurrenceInterval : null,
      nextDueDate: isRecurring && nextDueDate ? nextDueDate : null,
    };

    if (editingId) {
      await updateExpense(editingId, payload);
      pushToast('Expense updated.', 'success');
      setEditingId(null);
    } else {
      await addExpense(payload);
      pushToast('Expense added.', 'success');
    }

    setDescription('');
    setAmount('');
    setIsRecurring(false);
    setNextDueDate('');
  };

  const startEdit = (exp: ExpenseEntry) => {
    setEditingId(exp.id);
    setDescription(exp.description);
    setAmount(String(exp.amount));
    setCategory(exp.category);
    setMemberLabel(exp.memberLabel);
    setDate(exp.date);
    setVisibility(exp.visibility);
    setIsRecurring(exp.isRecurring);
    setRecurrenceInterval(exp.recurrenceInterval || 'monthly');
    setNextDueDate(exp.nextDueDate || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    const headers = ['Date', 'Description', 'Category', 'Member', 'Amount', 'Visibility', 'Recurring'];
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
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Expenses & Budget Manager</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Manage budgets, category limits, recurring bills, income, and family spending reports.
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={handleExportCsv} className="pb-btn-secondary text-xs">
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button type="button" onClick={() => window.print()} className="pb-btn-secondary text-xs">
              <Printer className="h-4 w-4" /> Print Report
            </button>
          </div>
        </div>

        {/* Add / Edit Expense + Monthly Budget */}
        <div className="no-print grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleSaveExpense} className="pb-card p-6 space-y-4 lg:col-span-2">
            <h2 className="text-lg font-bold">{editingId ? 'Edit Expense' : 'Add New Expense'}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description (e.g. Monthly Rice & Dal)"
                className="pb-input"
              />
              <input
                type="number"
                required
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount ₹"
                className="pb-input"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="pb-input"
              >
                {data.categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={memberLabel}
                onChange={(e) => setMemberLabel(e.target.value)}
                className="pb-input"
              >
                {data.localFamilyLabels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="pb-input"
              />
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'private' | 'family')}
                className="pb-input"
              >
                <option value="private">Private (Only me)</option>
                <option value="family">Shared with Family Group</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-sm">
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                Recurring bill / expense
              </label>
              {isRecurring ? (
                <div className="flex flex-wrap gap-2">
                  <select
                    value={recurrenceInterval}
                    onChange={(e) =>
                      setRecurrenceInterval(
                        e.target.value as 'daily' | 'weekly' | 'monthly' | 'yearly',
                      )
                    }
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                  <input
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                    aria-label="Next due date"
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              ) : null}
            </div>

            <div className="flex gap-2">
              <button type="submit" className="pb-btn-primary">
                <Plus className="h-4 w-4" />
                {editingId ? 'Save Changes' : 'Add Expense'}
              </button>
              {editingId ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setDescription('');
                    setAmount('');
                  }}
                  className="pb-btn-secondary"
                >
                  Cancel Edit
                </button>
              ) : null}
            </div>
          </form>

          {/* Budget & Income */}
          <div className="pb-card p-6 space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await updateProfile({ monthlyBudget: Math.max(0, Number(budgetInput) || 0) });
                pushToast('Monthly budget updated.', 'success');
              }}
              className="space-y-3"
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

            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <h2 className="text-base font-bold">Income Management</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const val = Number(incomeAmount);
                  if (!incomeSource.trim() || !Number.isFinite(val) || val <= 0) return;
                  await addIncome({
                    source: incomeSource.trim(),
                    amount: val,
                    frequency: incomeFrequency,
                    receivedDate: today,
                  });
                  setIncomeSource('');
                  setIncomeAmount('');
                  pushToast('Income recorded.', 'success');
                }}
                className="mt-2 space-y-2"
              >
                <input
                  type="text"
                  value={incomeSource}
                  onChange={(e) => setIncomeSource(e.target.value)}
                  placeholder="Source (e.g. Salary, Freelance)"
                  className="pb-input"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={incomeAmount}
                    onChange={(e) => setIncomeAmount(e.target.value)}
                    placeholder="Amount ₹"
                    className="pb-input"
                  />
                  <select
                    value={incomeFrequency}
                    onChange={(e) =>
                      setIncomeFrequency(e.target.value as 'monthly' | 'weekly' | 'one-time')
                    }
                    className="pb-input max-w-[130px]"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="one-time">One-time</option>
                  </select>
                </div>
                <button type="submit" className="pb-btn-secondary w-full text-xs">
                  + Record Income
                </button>
              </form>

              {data.incomes.length > 0 ? (
                <ul className="mt-3 max-h-36 space-y-1.5 overflow-y-auto text-xs">
                  {data.incomes.map((inc) => (
                    <li
                      key={inc.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950"
                    >
                      <span>
                        {inc.source} ({inc.frequency})
                      </span>
                      <span className="flex items-center gap-2 font-semibold">
                        {formatMoney(inc.amount, currency)}
                        <button
                          type="button"
                          onClick={() => deleteIncome(inc.id)}
                          aria-label="Delete income"
                          className="text-red-500 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        </div>

        {/* Category Budgets & Custom Categories */}
        <div className="pb-card p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold">Category Budgets & Custom Categories</h2>
              <p className="text-xs text-slate-500">
                Set optional monthly limits to trigger early warnings at 85% and over-limit alerts.
              </p>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newCategoryName.trim()) return;
                await addCategory(
                  newCategoryName.trim(),
                  newCategoryLimit.trim() ? Math.max(0, Number(newCategoryLimit)) : null,
                );
                setNewCategoryName('');
                setNewCategoryLimit('');
                pushToast('Custom category added.', 'success');
              }}
              className="no-print flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category"
                className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="number"
                min={0}
                value={newCategoryLimit}
                onChange={(e) => setNewCategoryLimit(e.target.value)}
                placeholder="Limit ₹ (optional)"
                className="min-h-[40px] w-36 rounded-xl border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button type="submit" className="pb-btn-primary text-xs">
                Add Category
              </button>
            </form>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.categories.map((cat) => {
              const spent = categorySpendMap.get(cat.name) ?? 0;
              const limit = cat.monthlyLimit;
              const pct = limit && limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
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
                        onClick={() => deleteCategory(cat.id)}
                        aria-label={`Delete ${cat.name}`}
                        className="no-print text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-1 text-base font-bold">{formatMoney(spent, currency)}</div>
                  <div className="mt-2 flex items-center gap-1.5 text-xs">
                    <span className="text-slate-500">Limit:</span>
                    <input
                      type="number"
                      min={0}
                      placeholder="None"
                      defaultValue={limit ?? ''}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        updateCategoryLimit(cat.id, v ? Math.max(0, Number(v)) : null);
                      }}
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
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

        {/* Reports, Filters & History */}
        <div className="pb-card p-6 space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-lg font-bold">
                Expense History & Reports ({formatMoney(periodTotal, currency)})
              </h2>
              <p className="text-xs text-slate-500">
                Showing {filteredExpenses.length} matching entries
              </p>
            </div>

            <div className="no-print flex flex-wrap gap-1.5">
              {(['daily', 'weekly', 'monthly', 'yearly', 'all'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold capitalize ${
                    period === p
                      ? 'bg-brand-600 text-white'
                      : 'border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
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
            <div className="overflow-x-auto">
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
                      <td className="py-3 pr-3 capitalize text-xs text-slate-500">{exp.visibility}</td>
                      <td className="py-3 pr-3 text-right font-semibold">
                        {formatMoney(exp.amount, currency)}
                      </td>
                      <td className="no-print py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => startEdit(exp)}
                          aria-label={`Edit ${exp.description}`}
                          className="mr-2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteExpense(exp.id)}
                          aria-label={`Delete ${exp.description}`}
                          className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Member-wise summary & Charts */}
          <div className="grid gap-6 border-t border-slate-100 pt-5 lg:grid-cols-3 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold">Family Member-wise Spending</h3>
              <ul className="mt-3 space-y-2 text-sm">
                {memberSpendSummary.length === 0 ? (
                  <li className="text-xs text-slate-500">No entries in selected period.</li>
                ) : (
                  memberSpendSummary.map(([member, total]) => (
                    <li
                      key={member}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950"
                    >
                      <span>{member}</span>
                      <span className="font-bold">{formatMoney(total, currency)}</span>
                    </li>
                  ))
                )}
              </ul>

              {/* Savings Goals quick panel */}
              <div className="no-print mt-6 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <h3 className="text-sm font-bold">Savings Goals</h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const tVal = Number(goalTarget);
                    if (!goalTitle.trim() || !Number.isFinite(tVal) || tVal <= 0) return;
                    await addGoal({
                      title: goalTitle.trim(),
                      targetAmount: tVal,
                      savedAmount: 0,
                      targetDate: null,
                      status: 'active',
                    });
                    setGoalTitle('');
                    setGoalTarget('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={goalTitle}
                    onChange={(e) => setGoalTitle(e.target.value)}
                    placeholder="Goal name"
                    className="min-h-[38px] flex-1 rounded-xl border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    min={1}
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(e.target.value)}
                    placeholder="Target ₹"
                    className="min-h-[38px] w-24 rounded-xl border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button type="submit" className="pb-btn-primary text-xs px-3">
                    Add
                  </button>
                </form>
                <div className="space-y-2">
                  {data.goals.map((g) => (
                    <div key={g.id} className="rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{g.title}</span>
                        <button
                          type="button"
                          onClick={() => deleteGoal(g.id)}
                          aria-label={`Delete goal ${g.title}`}
                          className="text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span>Saved ₹:</span>
                        <input
                          type="number"
                          min={0}
                          defaultValue={g.savedAmount}
                          onBlur={(e) => updateGoalSaved(g.id, Math.max(0, Number(e.target.value) || 0))}
                          className="w-24 rounded-lg border border-slate-300 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                        />
                        <span className="text-slate-500">/ {formatMoney(g.targetAmount, currency)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-bold">Filtered Category Split</h3>
                <CategoryBreakdownChart data={chartCategoryData} currency={currency} />
              </div>
              <div>
                <h3 className="text-sm font-bold">6-Month Comparison</h3>
                <MonthlyComparisonChart data={chartMonthData} currency={currency} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
