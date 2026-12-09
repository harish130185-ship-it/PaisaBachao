import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  RotateCw,
} from 'lucide-react';
import { useData } from '@/context/DataContext';
import { formatMoney, todayIso } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { ExpenseEntry } from '@/types/domain';

interface QuickExpenseFormProps {
  editingExpense?: ExpenseEntry | null;
  onCancelEdit?: () => void;
  onSaved?: (savedSummary: string) => void;
  autoFocusAmount?: boolean;
  compactHeader?: boolean;
}

export const QuickExpenseForm: React.FC<QuickExpenseFormProps> = ({
  editingExpense = null,
  onCancelEdit,
  onSaved,
  autoFocusAmount = false,
  compactHeader = false,
}) => {
  const { data, addExpense, updateExpense, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const today = todayIso();

  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(data.categories[0]?.name || 'Grocery');
  const [date, setDate] = useState(today);
  const [memberLabel, setMemberLabel] = useState(data.localFamilyLabels[0] || 'Me');
  const [visibility, setVisibility] = useState<'private' | 'family'>('private');
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceInterval, setRecurrenceInterval] = useState<
    'daily' | 'weekly' | 'monthly' | 'yearly'
  >('monthly');
  const [nextDueDate, setNextDueDate] = useState('');
  const [showMore, setShowMore] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<{
    editingId: string | null;
    payload: Omit<ExpenseEntry, 'id'>;
  } | null>(null);

  useEffect(() => {
    if (editingExpense) {
      setAmount(String(editingExpense.amount));
      setDescription(editingExpense.description);
      setCategory(editingExpense.category);
      setDate(editingExpense.date);
      setMemberLabel(editingExpense.memberLabel);
      setVisibility(editingExpense.visibility);
      setIsRecurring(editingExpense.isRecurring);
      setRecurrenceInterval(editingExpense.recurrenceInterval || 'monthly');
      setNextDueDate(editingExpense.nextDueDate || '');
      setShowMore(
        editingExpense.date !== today ||
          editingExpense.isRecurring ||
          editingExpense.visibility === 'family',
      );
      setSavedBanner(null);
      setErrorBanner(null);
    }
  }, [editingExpense, today]);

  const submitPayload = async (
    targetEditId: string | null,
    payload: Omit<ExpenseEntry, 'id'>,
  ) => {
    setSaving(true);
    setErrorBanner(null);
    setSavedBanner(null);
    setLastPayload({ editingId: targetEditId, payload });

    const res = targetEditId
      ? await updateExpense(targetEditId, payload)
      : await addExpense(payload);

    setSaving(false);

    if (!res.ok) {
      setErrorBanner(res.error || t(lang, 'saveFailedRestored'));
      return;
    }

    const summary = `${formatMoney(payload.amount, currency)} • ${payload.description} (${payload.category})`;
    const msg = targetEditId
      ? `${t(lang, 'expenseUpdatedConfirm')} ${summary}`
      : `${t(lang, 'expenseSavedConfirm')} ${summary}`;

    setSavedBanner(msg);
    pushToast(msg, 'success');
    setLastPayload(null);

    if (targetEditId) {
      onCancelEdit?.();
    }
    setAmount('');
    setDescription('');
    setDate(today);
    setIsRecurring(false);
    setNextDueDate('');
    onSaved?.(summary);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setErrorBanner(
        lang === 'hi'
          ? 'कृपया 0 से बड़ी राशि लिखें।'
          : lang === 'hg'
            ? 'Please 0 se zyada amount daalein.'
            : 'Please enter an amount greater than 0.',
      );
      return;
    }

    const cleanDesc = description.trim() || category;
    const payload: Omit<ExpenseEntry, 'id'> = {
      description: cleanDesc,
      amount: numeric,
      category,
      memberLabel,
      date: date || today,
      visibility,
      familyId: visibility === 'family' ? (data.familyGroup?.id ?? null) : null,
      isRecurring,
      recurrenceInterval: isRecurring ? recurrenceInterval : null,
      nextDueDate: isRecurring && nextDueDate ? nextDueDate : null,
    };

    await submitPayload(editingExpense?.id ?? null, payload);
  };

  const notePlaceholder =
    lang === 'hi'
      ? 'जैसे: दूध, सब्ज़ी, ऑटो'
      : lang === 'hg'
        ? 'e.g. Doodh, Sabzi, Auto'
        : 'e.g. Milk, Vegetables, Auto';

  return (
    <form onSubmit={handleSubmit} className="pb-card p-4 sm:p-6 space-y-4">
      {!compactHeader ? (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">
            {editingExpense ? t(lang, 'editExpenseTitle') : t(lang, 'quickAddTitle')}
          </h2>
          <Link
            to="/app/scanner"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Camera className="h-4 w-4 text-brand-600" />
            <span>{t(lang, 'scanBillShortcut')}</span>
          </Link>
        </div>
      ) : null}

      {savedBanner ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{savedBanner}</span>
        </div>
      ) : null}

      {errorBanner ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{errorBanner}</span>
          </div>
          {lastPayload ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submitPayload(lastPayload.editingId, lastPayload.payload)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-red-800 hover:bg-red-50 dark:border-red-700 dark:bg-slate-900 dark:text-red-200"
            >
              <RotateCw className="h-3.5 w-3.5" />
              {t(lang, 'retry')}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* 1. Amount + 2. Item/Note */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="quick-expense-amount" className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(lang, 'amountLabel')}
          </label>
          <input
            id="quick-expense-amount"
            type="number"
            inputMode="decimal"
            required
            min="0.01"
            step="0.01"
            autoFocus={autoFocusAmount}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
            className="pb-input text-xl font-bold tabular-nums"
          />
        </div>
        <div>
          <label htmlFor="quick-expense-note" className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(lang, 'itemNoteLabel')}
          </label>
          <input
            id="quick-expense-note"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={notePlaceholder}
            className="pb-input"
          />
        </div>
      </div>

      {/* 3. Category Pills */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(lang, 'categoryLabel')}
          </span>
          <span className="text-xs text-slate-500">
            {date === today
              ? lang === 'hi'
                ? 'तारीख: आज'
                : lang === 'hg'
                  ? 'Date: Aaj'
                  : 'Date: Today'
              : `${t(lang, 'dateLabel')}: ${date}`}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.categories.map((c) => {
            const active = category === c.name;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(c.name)}
                className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Collapsible More Details (Date, Member, Visibility, Recurring) */}
      <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-brand-700 dark:text-slate-300"
        >
          {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          {showMore ? t(lang, 'hideDetails') : t(lang, 'moreDetails')}
        </button>

        {showMore ? (
          <div className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-3.5 sm:grid-cols-2 dark:bg-slate-950">
            <div>
              <label htmlFor="expense-date" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t(lang, 'dateLabel')}
              </label>
              <input
                id="expense-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="pb-input"
              />
            </div>

            <div>
              <label htmlFor="expense-member" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Family Member
              </label>
              <select
                id="expense-member"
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
            </div>

            <div>
              <label htmlFor="expense-visibility" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Privacy
              </label>
              <select
                id="expense-visibility"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'private' | 'family')}
                className="pb-input"
              >
                <option value="private">Private (Only me)</option>
                <option value="family">Shared with Family Group</option>
              </select>
            </div>

            <div className="flex flex-col justify-center gap-2">
              <label className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="h-5 w-5 accent-brand-600"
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
                    className="pb-input flex-1 min-w-[110px]"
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
                    className="pb-input flex-1 min-w-[130px]"
                  />
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Primary Save + Secondary Bill Scan */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="submit"
          disabled={saving}
          className="pb-btn-primary min-h-[48px] flex-1 sm:flex-initial sm:min-w-[180px]"
        >
          <Plus className="h-4 w-4" />
          {saving
            ? '...'
            : editingExpense
              ? t(lang, 'saveChangesBtn')
              : t(lang, 'saveExpenseBtn')}
        </button>

        {editingExpense && onCancelEdit ? (
          <button
            type="button"
            onClick={() => {
              setDescription('');
              setAmount('');
              setDate(today);
              setIsRecurring(false);
              setNextDueDate('');
              setErrorBanner(null);
              setSavedBanner(null);
              onCancelEdit();
            }}
            className="pb-btn-secondary min-h-[48px]"
          >
            {t(lang, 'cancelEditBtn')}
          </button>
        ) : null}

        {compactHeader ? (
          <Link to="/app/scanner" className="pb-btn-secondary min-h-[48px]">
            <Camera className="h-4 w-4 text-brand-600" />
            <span>{t(lang, 'scanBillShortcut')}</span>
          </Link>
        ) : null}
      </div>
    </form>
  );
};
