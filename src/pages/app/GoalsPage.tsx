import React, { useState } from 'react';
import {
  Award,
  Bike,
  BookOpen,
  Minus,
  PiggyBank,
  Plane,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import { formatIndianDate, formatMoneyClean } from '@/lib/format';
import { t } from '@/lib/i18n';

const GOAL_TEMPLATES = [
  { id: 'mobile', label: 'New Mobile', icon: 'smartphone', suggestedTarget: 20000 },
  { id: 'bike', label: 'Bike / Scooter', icon: 'bike', suggestedTarget: 95000 },
  { id: 'trip', label: 'Family Trip', icon: 'plane', suggestedTarget: 35000 },
  { id: 'emergency', label: 'Emergency Fund', icon: 'shield', suggestedTarget: 50000 },
  { id: 'education', label: 'Education', icon: 'book', suggestedTarget: 40000 },
  { id: 'festival', label: 'Festival Shopping', icon: 'sparkles', suggestedTarget: 15000 },
  { id: 'custom', label: 'Custom Goal', icon: 'piggy', suggestedTarget: 10000 },
];

function renderGoalIcon(icon?: string) {
  switch (icon) {
    case 'smartphone':
      return Smartphone;
    case 'bike':
      return Bike;
    case 'plane':
      return Plane;
    case 'shield':
      return ShieldCheck;
    case 'book':
      return BookOpen;
    case 'sparkles':
      return Sparkles;
    default:
      return PiggyBank;
  }
}

function calcMonthlyRequired(target: number, saved: number, targetDate?: string | null): number | null {
  const remaining = Math.max(0, target - saved);
  if (remaining <= 0 || !targetDate) return null;
  const now = new Date();
  const end = new Date(`${targetDate}T12:00:00Z`);
  if (Number.isNaN(end.getTime())) return null;
  const monthsDiff =
    (end.getUTCFullYear() - now.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - now.getUTCMonth());
  const months = Math.max(1, monthsDiff);
  return Math.ceil(remaining / months);
}

export const GoalsPage: React.FC = () => {
  const { data, addGoal, contributeToGoal, withdrawFromGoal, deleteGoal, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;

  const [title, setTitle] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [initialSaved, setInitialSaved] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [selectedIcon, setSelectedIcon] = useState('piggy');

  const [amountByGoal, setAmountByGoal] = useState<Record<string, string>>({});

  const handleSelectTemplate = (tpl: (typeof GOAL_TEMPLATES)[number]) => {
    setTitle(tpl.id === 'custom' ? '' : tpl.label);
    setTargetAmount(String(tpl.suggestedTarget));
    setSelectedIcon(tpl.icon);
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetAmount);
    const saved = Number(initialSaved) || 0;
    if (!title.trim() || !Number.isFinite(target) || target <= 0) return;

    const res = await addGoal({
      title: title.trim(),
      targetAmount: target,
      savedAmount: Math.max(0, saved),
      targetDate: targetDate || null,
      status: saved >= target ? 'completed' : 'active',
      icon: selectedIcon,
    });
    if (res.ok) {
      setTitle('');
      setTargetAmount('');
      setInitialSaved('');
      setTargetDate('');
      pushToast('Saving goal created!', 'success');
    }
  };

  const handleTx = async (goalId: string, kind: 'add' | 'withdraw') => {
    const val = Number(amountByGoal[goalId] || '');
    if (!Number.isFinite(val) || val <= 0) {
      pushToast(t(lang, 'invalidAmountErr'), 'error');
      return;
    }
    const res =
      kind === 'add'
        ? await contributeToGoal(goalId, val)
        : await withdrawFromGoal(goalId, val);
    if (res.ok) {
      setAmountByGoal((prev) => ({ ...prev, [goalId]: '' }));
      pushToast(
        kind === 'add' ? 'Contribution added to goal!' : 'Withdrawal recorded from goal.',
        'success',
      );
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <h1 className="pb-heading-screen">{t(lang, 'goals')}</h1>
          <p className="text-sm text-[var(--pb-text-secondary)]">
            Track dedicated savings goals separately from expenses and income. Goal deposits are never double-counted as income.
          </p>
        </div>

        {/* Templates + Create Goal */}
        <form onSubmit={handleAddGoal} className="pb-card p-5 space-y-4">
          <div>
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--pb-text-secondary)]">
              Quick Templates
            </div>
            <div className="flex flex-wrap gap-2">
              {GOAL_TEMPLATES.map((tpl) => {
                const Icon = renderGoalIcon(tpl.icon);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                      selectedIcon === tpl.icon && title === tpl.label
                        ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200'
                        : 'border-[var(--pb-border)] bg-[var(--pb-surface-muted)] hover:border-[#087F5B]'
                    }`}
                  >
                    <Icon className="h-4 w-4 text-[#087F5B]" />
                    <span>{tpl.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Goal name (e.g. New Mobile)"
              className="pb-input"
            />
            <input
              type="number"
              required
              min={1}
              step="1"
              value={targetAmount}
              onChange={(e) => setTargetAmount(e.target.value)}
              placeholder="Target ₹"
              className="pb-input"
            />
            <input
              type="number"
              min={0}
              step="1"
              value={initialSaved}
              onChange={(e) => setInitialSaved(e.target.value)}
              placeholder="Already saved ₹ (opt)"
              className="pb-input"
            />
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              aria-label="Target date"
              className="pb-input"
            />
          </div>

          <button type="submit" className="pb-btn-primary w-full sm:w-auto">
            <Plus className="h-4 w-4" /> Create Saving Goal
          </button>
        </form>

        {/* Active & Completed Goals */}
        {data.goals.length === 0 ? (
          <EmptyState
            icon={Target}
            title="No saving goals yet"
            description="Pick a template above like Emergency Fund or New Mobile to start building your goal."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.goals.map((g) => {
              const Icon = renderGoalIcon(g.icon);
              const pct = Math.min(
                100,
                Math.round((g.savedAmount / Math.max(1, g.targetAmount)) * 100),
              );
              const remaining = Math.max(0, g.targetAmount - g.savedAmount);
              const monthlyReq = calcMonthlyRequired(g.targetAmount, g.savedAmount, g.targetDate);
              const milestone =
                pct >= 100
                  ? 'Goal Reached!'
                  : pct >= 75
                    ? '75% Milestone!'
                    : pct >= 50
                      ? 'Halfway There!'
                      : pct >= 25
                        ? '25% Milestone'
                        : null;

              return (
                <div key={g.id} className="pb-card p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950 dark:text-emerald-300">
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-lg font-extrabold">{g.title}</h2>
                        <div className="text-xs text-[var(--pb-text-secondary)]">
                          {g.targetDate ? `Target: ${formatIndianDate(g.targetDate, tz)}` : 'Flexible timeline'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteGoal(g.id)}
                      aria-label={`Delete ${g.title}`}
                      className="flex h-11 w-11 items-center justify-center rounded-xl text-[#C2413B] hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm font-bold">
                      <span>
                        {formatMoneyClean(g.savedAmount, currency)} saved out of{' '}
                        {formatMoneyClean(g.targetAmount, currency)}
                      </span>
                      <span className="text-[#087F5B] dark:text-emerald-300">{pct}%</span>
                    </div>
                    <div className="h-3 overflow-hidden rounded-full bg-[var(--pb-surface-muted)]">
                      <div
                        className="h-full rounded-full bg-[#087F5B] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pb-text-secondary)]">
                      <span>{formatMoneyClean(remaining, currency)} remaining</span>
                      {monthlyReq !== null ? (
                        <span className="font-semibold text-[#087F5B] dark:text-emerald-300">
                          Need ~{formatMoneyClean(monthlyReq, currency)}/month
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {milestone ? (
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#E8F8F0] px-3 py-1.5 text-xs font-extrabold text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200">
                      <Award className="h-4 w-4" />
                      {milestone}
                    </div>
                  ) : null}

                  {/* Contribute / Withdraw Controls */}
                  <div className="flex flex-wrap gap-2 border-t border-[var(--pb-border)] pt-3">
                    <input
                      type="number"
                      min={1}
                      step="1"
                      value={amountByGoal[g.id] ?? ''}
                      onChange={(e) =>
                        setAmountByGoal((prev) => ({ ...prev, [g.id]: e.target.value }))
                      }
                      placeholder="Amount ₹"
                      aria-label={`Amount for ${g.title}`}
                      className="pb-input flex-1 min-w-[110px]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleTx(g.id, 'add')}
                      className="pb-btn-primary min-h-[48px] px-4 text-xs"
                    >
                      <Plus className="h-4 w-4" /> Add
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTx(g.id, 'withdraw')}
                      className="pb-btn-secondary min-h-[48px] px-3 text-xs"
                    >
                      <Minus className="h-4 w-4" /> Withdraw
                    </button>
                  </div>

                  {g.transactions && g.transactions.length > 0 ? (
                    <details className="text-xs">
                      <summary className="cursor-pointer font-semibold text-[var(--pb-text-secondary)]">
                        History ({g.transactions.length})
                      </summary>
                      <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto">
                        {g.transactions.slice(0, 8).map((tx) => (
                          <li
                            key={tx.id}
                            className="flex justify-between rounded-lg bg-[var(--pb-surface-muted)] px-2.5 py-1.5"
                          >
                            <span>
                              {tx.type === 'contribution' ? '+ Deposit' : '- Withdrawal'} •{' '}
                              {formatIndianDate(tx.date, tz)}
                            </span>
                            <span
                              className={`font-bold ${
                                tx.type === 'contribution' ? 'text-[#087F5B]' : 'text-[#C2413B]'
                              }`}
                            >
                              {formatMoneyClean(tx.amount, currency)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
};
