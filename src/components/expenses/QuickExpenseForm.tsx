import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  RotateCw,
  Search,
} from 'lucide-react';
import { useData } from '@/context/DataContext';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { AmountCalculatorInput } from '@/components/expenses/AmountCalculatorInput';
import {
  evaluateAmountExpression,
  formatInitialExpenseAmount,
  isAmountValueEqual,
} from '@/lib/amountCalculator';
import { revealFieldInScrollContainer } from '@/lib/viewportDialog';
import {
  currentTimeHHmm,
  formatMoneyClean,
  formatShortIndianDate,
  normalizeTimeString,
  todayIso,
} from '@/lib/format';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import { PAYMENT_METHODS, type ExpenseEntry, type PaymentMethod, type TransactionType } from '@/types/domain';

interface QuickExpenseFormProps {
  editingExpense?: ExpenseEntry | null;
  onCancelEdit?: () => void;
  onSaved?: (savedSummary: string) => void;
  autoFocusAmount?: boolean;
  compactHeader?: boolean;
  amountInputRef?: React.RefObject<HTMLInputElement | null>;
  /** When true, only the form fields scroll and Save/Cancel stays pinned at the bottom above the keyboard. */
  pinFooter?: boolean;
}

const QUICK_CHIPS = [50, 100, 200, 500, 1000];

export const QuickExpenseForm: React.FC<QuickExpenseFormProps> = ({
  editingExpense = null,
  onCancelEdit,
  onSaved,
  autoFocusAmount = false,
  compactHeader = false,
  amountInputRef: externalAmountInputRef,
  pinFooter = false,
}) => {
  const { data, addExpense, updateExpense, deleteExpense, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const today = todayIso(data.profile.timezone);

  const initialAmount = editingExpense ? formatInitialExpenseAmount(editingExpense.amount) : '';

  const submittingRef = useRef(false);
  const internalAmountInputRef = useRef<HTMLInputElement | null>(null);
  const amountInputRef = externalAmountInputRef ?? internalAmountInputRef;
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedFieldRef = useRef<HTMLElement | null>(null);
  const revealTimerRef = useRef<number | null>(null);
  const rawAmountRef = useRef(initialAmount);
  const syncedEditIdRef = useRef<string | null>(editingExpense?.id ?? null);

  const [amount, setAmount] = useState(initialAmount);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [description, setDescription] = useState(editingExpense?.description ?? '');
  const [category, setCategory] = useState(
    editingExpense?.category ?? (data.categories[0]?.name || 'Grocery'),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    editingExpense ? editingExpense.paymentMethod || 'upi' : data.profile.lastPaymentMethod || 'upi',
  );
  const [transactionType, setTransactionType] = useState<TransactionType>(
    editingExpense ? editingExpense.transactionType || 'expense' : 'expense',
  );
  const [dealSavedAmount, setDealSavedAmount] = useState(
    editingExpense?.dealSavedAmount ? String(editingExpense.dealSavedAmount) : '',
  );
  const [date, setDate] = useState(editingExpense?.date ?? today);
  const initialTime = editingExpense
    ? (normalizeTimeString(editingExpense.time)?.hhmm ?? '')
    : currentTimeHHmm(data.profile.timezone);
  const [time, setTime] = useState(initialTime);
  const [timeTouched, setTimeTouched] = useState(false);
  const [memberLabel, setMemberLabel] = useState(
    editingExpense?.memberLabel ?? (data.localFamilyLabels[0] || 'Me'),
  );
  const [visibility, setVisibility] = useState<'private' | 'family'>(
    editingExpense?.visibility ?? 'private',
  );
  const [isRecurring, setIsRecurring] = useState(editingExpense?.isRecurring ?? false);
  const [recurrenceInterval, setRecurrenceInterval] = useState<
    'daily' | 'weekly' | 'monthly' | 'yearly'
  >(editingExpense?.recurrenceInterval || 'monthly');
  const [nextDueDate, setNextDueDate] = useState(editingExpense?.nextDueDate || '');
  const [notes, setNotes] = useState(editingExpense?.notes || '');
  const [showMore, setShowMore] = useState(
    editingExpense
      ? editingExpense.date !== today ||
          editingExpense.isRecurring ||
          editingExpense.visibility === 'family' ||
          Boolean(editingExpense.dealSavedAmount) ||
          Boolean(editingExpense.notes)
      : false,
  );

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [confirmCancelEditOpen, setConfirmCancelEditOpen] = useState(false);
  const [categoryQuery, setCategoryQuery] = useState('');
  const [lastPayload, setLastPayload] = useState<{
    editingId: string | null;
    payload: Omit<ExpenseEntry, 'id'>;
  } | null>(null);

  const isEditingDirty = Boolean(
    editingExpense &&
      (!isAmountValueEqual(amount, editingExpense.amount, lang) ||
        description !== editingExpense.description ||
        category !== editingExpense.category ||
        paymentMethod !== (editingExpense.paymentMethod || 'upi') ||
        transactionType !== (editingExpense.transactionType || 'expense') ||
        date !== editingExpense.date ||
        (timeTouched && time !== (normalizeTimeString(editingExpense.time)?.hhmm ?? '')) ||
        notes !== (editingExpense.notes || '')),
  );

  useEffect(() => {
    if (editingExpense && syncedEditIdRef.current !== editingExpense.id) {
      syncedEditIdRef.current = editingExpense.id;
      const nextAmt = formatInitialExpenseAmount(editingExpense.amount);
      rawAmountRef.current = nextAmt;
      setAmount(nextAmt);
      setAmountError(null);
      setDescription(editingExpense.description);
      setCategory(editingExpense.category);
      setPaymentMethod(editingExpense.paymentMethod || 'upi');
      setTransactionType(editingExpense.transactionType || 'expense');
      setDealSavedAmount(
        editingExpense.dealSavedAmount ? String(editingExpense.dealSavedAmount) : '',
      );
      setDate(editingExpense.date);
      setTime(normalizeTimeString(editingExpense.time)?.hhmm ?? '');
      setTimeTouched(false);
      setMemberLabel(editingExpense.memberLabel);
      setVisibility(editingExpense.visibility);
      setIsRecurring(editingExpense.isRecurring);
      setRecurrenceInterval(editingExpense.recurrenceInterval || 'monthly');
      setNextDueDate(editingExpense.nextDueDate || '');
      setNotes(editingExpense.notes || '');
      setShowMore(
        editingExpense.date !== today ||
          editingExpense.isRecurring ||
          editingExpense.visibility === 'family' ||
          Boolean(editingExpense.dealSavedAmount) ||
          Boolean(editingExpense.notes),
      );
      setSavedBanner(null);
      setErrorBanner(null);
    } else if (!editingExpense) {
      syncedEditIdRef.current = null;
    }
  }, [editingExpense, today]);

  const submitPayload = async (
    targetEditId: string | null,
    payload: Omit<ExpenseEntry, 'id'>,
  ) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setErrorBanner(null);
    setSavedBanner(null);
    setLastPayload({ editingId: targetEditId, payload });

    try {
      const res = targetEditId
        ? await updateExpense(targetEditId, payload)
        : await addExpense(payload);

      if (!res.ok) {
        setErrorBanner(res.error || t(lang, 'saveFailedRestored'));
        return;
      }

      const summary = `${formatMoneyClean(payload.amount, currency)} • ${payload.description} (${payload.category})`;
      const msg = targetEditId
        ? `${t(lang, 'expenseUpdatedConfirm')} ${summary}`
        : `${t(lang, 'expenseSavedConfirm')} ${summary}`;

      setSavedBanner(msg);
      pushToast(
        msg,
        'success',
        !targetEditId && res.createdId
          ? {
              label: t(lang, 'undoBtn'),
              onClick: () => void deleteExpense(res.createdId!),
            }
          : undefined,
      );
      setLastPayload(null);

      if (targetEditId) {
        onCancelEdit?.();
      }
      rawAmountRef.current = '';
      setAmount('');
      setAmountError(null);
      setDescription('');
      setDealSavedAmount('');
      setNotes('');
      setDate(today);
      setTime(currentTimeHHmm(data.profile.timezone));
      setTimeTouched(false);
      setIsRecurring(false);
      setNextDueDate('');
      onSaved?.(summary);
      if (!targetEditId && !pinFooter) {
        requestAnimationFrame(() => {
          amountInputRef.current?.focus({ preventScroll: true });
        });
      }
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const calculateAmountInPlaceOnly = () => {
    if (!rawAmountRef.current.trim()) {
      setAmountError(null);
      return;
    }
    const calcOnly = evaluateAmountExpression(rawAmountRef.current, lang);
    if (calcOnly.ok) {
      rawAmountRef.current = calcOnly.formatted;
      setAmount(calcOnly.formatted);
      setAmountError(null);
    } else {
      setAmountError(calcOnly.error);
    }
  };

  const handleSave = async () => {
    // Always evaluate the current raw expression first (supports direct Save without blur)
    const calc = evaluateAmountExpression(rawAmountRef.current, lang);
    if (!calc.ok) {
      setAmountError(calc.error);
      setErrorBanner(null);
      amountInputRef.current?.focus();
      return;
    }

    rawAmountRef.current = calc.formatted;
    setAmount(calc.formatted);
    setAmountError(null);

    const numeric = calc.value;
    const cleanDesc = description.trim() || category;
    const cleanDeal = dealSavedAmount.trim() ? Math.max(0, Number(dealSavedAmount) || 0) : 0;
    const effectiveDate = date || today;
    const effectiveTime = timeTouched
      ? (normalizeTimeString(time)?.canonical || undefined)
      : editingExpense
        ? editingExpense.time
        : effectiveDate === today
          ? currentTimeHHmm(data.profile.timezone)
          : undefined;
    const payload: Omit<ExpenseEntry, 'id'> = {
      description: cleanDesc,
      amount: numeric,
      category,
      memberLabel,
      date: effectiveDate,
      ...(editingExpense || effectiveTime !== undefined || timeTouched
        ? { time: effectiveTime }
        : {}),
      visibility,
      familyId: visibility === 'family' ? (data.familyGroup?.id ?? null) : null,
      isRecurring,
      recurrenceInterval: isRecurring ? recurrenceInterval : null,
      nextDueDate: isRecurring && nextDueDate ? nextDueDate : null,
      paymentMethod,
      transactionType,
      dealSavedAmount: cleanDeal,
      notes: notes.trim() || undefined,
    };

    await submitPayload(editingExpense?.id ?? null, payload);
  };

  const notePlaceholder =
    lang === 'hi'
      ? 'जैसे: दूध, सब्ज़ी, पेट्रोल'
      : lang === 'hg'
        ? 'e.g. Doodh, Sabzi, Petrol'
        : 'e.g. Milk, Vegetables, Petrol';

  const scheduleRevealField = (field: HTMLElement | null) => {
    if (!pinFooter || !field) return;
    lastFocusedFieldRef.current = field;
    requestAnimationFrame(() => {
      revealFieldInScrollContainer(scrollBodyRef.current, field, 20);
    });
    if (revealTimerRef.current !== null) window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => {
      revealFieldInScrollContainer(scrollBodyRef.current, lastFocusedFieldRef.current, 20);
    }, 180);
  };

  const handleBodyFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!pinFooter) return;
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      scheduleRevealField(target);
    }
  };

  useEffect(() => {
    if (!pinFooter) return;
    const onViewportChange = () => {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        scrollBodyRef.current?.contains(active) &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')
      ) {
        revealFieldInScrollContainer(scrollBodyRef.current, active, 20);
      }
    };
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('scroll', onViewportChange);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    return () => {
      if (revealTimerRef.current !== null) window.clearTimeout(revealTimerRef.current);
      window.visualViewport?.removeEventListener('resize', onViewportChange);
      window.visualViewport?.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onViewportChange);
    };
  }, [pinFooter]);

  return (
    <form
      onSubmit={(e) => {
        // Prevent implicit Enter/Done submission from the Amount field; only Save button saves.
        e.preventDefault();
        if (document.activeElement === amountInputRef.current) {
          calculateAmountInPlaceOnly();
        }
      }}
      noValidate
      className={
        pinFooter
          ? 'flex min-h-0 flex-1 flex-col'
          : 'pb-card scroll-mt-20 p-3.5 sm:p-4 space-y-3'
      }
    >
      <div
        ref={scrollBodyRef}
        onFocusCapture={handleBodyFocusCapture}
        className={
          pinFooter
            ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3'
            : 'space-y-3'
        }
      >
      {!compactHeader ? (
        <div className="flex items-center justify-between gap-2">
          <h2 className="pb-heading-section">
            {editingExpense ? t(lang, 'editExpenseTitle') : t(lang, 'quickAddTitle')}
          </h2>
          <Link
            to="/app/scanner"
            className="pb-btn-secondary min-h-[44px] px-3 text-xs"
          >
            <Camera className="h-4 w-4 text-[#087F5B]" />
            <span>{t(lang, 'scanBillShortcut')}</span>
          </Link>
        </div>
      ) : null}

      {savedBanner ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-[#E8F8F0] px-3.5 py-3 text-sm font-semibold text-[#065F46] dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-[#087F5B]" />
          <span>{savedBanner}</span>
        </div>
      ) : null}

      {errorBanner ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-[#C2413B] dark:border-red-800 dark:bg-red-950/60 dark:text-red-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          {lastPayload ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submitPayload(lastPayload.editingId, lastPayload.payload)}
              className="pb-btn-secondary min-h-[44px] px-3 text-xs"
            >
              <RotateCw className="h-3.5 w-3.5" />
              {t(lang, 'retry')}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Amount + Date + Quick Chips + Note */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label
              htmlFor="quick-expense-amount"
              className="block text-xs font-semibold text-[var(--pb-text-secondary)]"
            >
              {t(lang, 'amountLabel')}
            </label>
            <label
              htmlFor="quick-expense-date-inline"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-2 text-xs font-bold text-[var(--pb-text-primary)] hover:border-[var(--pb-primary)]"
            >
              <span className="sr-only">{t(lang, 'dateLabel')}</span>
              <span>{date === today ? t(lang, 'todayLabel') : formatShortIndianDate(date)}</span>
              <input
                id="quick-expense-date-inline"
                type="date"
                aria-label={t(lang, 'dateLabel')}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-[106px] bg-transparent text-[11px] font-semibold text-[var(--pb-text-secondary)] focus:outline-none"
              />
            </label>
          </div>
          <AmountCalculatorInput
            id="quick-expense-amount"
            variant="form"
            value={amount}
            onChangeValue={setAmount}
            error={amountError}
            onChangeError={setAmountError}
            lang={lang}
            currency={currency}
            autoFocus={autoFocusAmount}
            inputRef={amountInputRef}
            rawValueRef={rawAmountRef}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK_CHIPS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  const v = String(val);
                  rawAmountRef.current = v;
                  setAmount(v);
                  setAmountError(null);
                }}
                className="min-h-[44px] rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-2.5 text-xs font-bold hover:border-[var(--pb-primary)]"
              >
                ₹{val}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="quick-expense-note"
            className="mb-1.5 block text-xs font-semibold text-[var(--pb-text-secondary)]"
          >
            {t(lang, 'itemNoteLabel')}
          </label>
          <input
            id="quick-expense-note"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={notePlaceholder}
            className="pb-input scroll-mt-20"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PAYMENT_METHODS.map((pm) => (
              <button
                key={pm.id}
                type="button"
                onClick={() => setPaymentMethod(pm.id)}
                className={`min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold ${
                  paymentMethod === pm.id
                    ? 'border-[var(--pb-primary)] bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                    : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
                }`}
              >
                {getPaymentMethodLabel(pm.id, lang)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Category Pills with search when > 14 categories */}
      <div id="quick-expense-categories" className="scroll-mt-20">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-[var(--pb-text-secondary)]">
          <span className="font-semibold">{t(lang, 'categoryLabel')}</span>
          <span>
            {date === today ? `${t(lang, 'dateLabel')}: ${t(lang, 'todayLabel')}` : `${t(lang, 'dateLabel')}: ${date}`}
          </span>
        </div>
        {data.categories.length > 14 ? (
          <div className="relative mb-2">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--pb-text-secondary)]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search categories"
              placeholder={
                lang === 'hi'
                  ? 'श्रेणी खोजें...'
                  : lang === 'gu'
                    ? 'શ્રેણી શોધો...'
                    : 'Search categories...'
              }
              value={categoryQuery}
              onChange={(e) => setCategoryQuery(e.target.value)}
              className="pb-input min-h-[38px] py-1 pl-8 pr-2 text-xs"
            />
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {data.categories
            .filter((c) => {
              const q = categoryQuery.trim().toLowerCase();
              if (!q) return true;
              return (
                c.name.toLowerCase().includes(q) ||
                getCategoryLabel(c.name, lang).toLowerCase().includes(q)
              );
            })
            .map((c) => {
              const active = category === c.name;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(c.name)}
                  className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? 'border-[var(--pb-primary)] bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                      : 'border-[var(--pb-border)] bg-[var(--pb-surface-muted)] hover:border-[var(--pb-primary)]'
                  }`}
                >
                  {getCategoryLabel(c.name, lang)}
                </button>
              );
            })}
        </div>
      </div>

      {/* Collapsible More Details */}
      <div className="border-t border-[var(--pb-border)] pt-2">
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[var(--pb-text-secondary)] hover:text-[#087F5B]"
        >
          {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          {showMore ? t(lang, 'hideDetails') : t(lang, 'moreDetails')}
        </button>

        {showMore ? (
          <div className="mt-3 grid gap-3 rounded-xl bg-[var(--pb-surface-muted)] p-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="expense-date" className="mb-1 block text-xs font-semibold">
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
              <label htmlFor="expense-time" className="mb-1 block text-xs font-semibold">
                {t(lang, 'timeLabel')}
              </label>
              <input
                id="expense-time"
                type="time"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  setTimeTouched(true);
                }}
                className="pb-input"
              />
            </div>

            <div>
              <label htmlFor="expense-type" className="mb-1 block text-xs font-semibold">
                Entry Type
              </label>
              <select
                id="expense-type"
                value={transactionType}
                onChange={(e) => setTransactionType(e.target.value as TransactionType)}
                className="pb-input"
              >
                <option value="expense">Expense</option>
                <option value="refund">Refund / Reversal</option>
                <option value="transfer">Transfer (not counted as spend)</option>
              </select>
            </div>

            <div>
              <label htmlFor="expense-member" className="mb-1 block text-xs font-semibold">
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
              <label htmlFor="expense-visibility" className="mb-1 block text-xs font-semibold">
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

            <div>
              <label htmlFor="expense-deal-discount" className="mb-1 block text-xs font-semibold">
                Actual Deal Discount Saved (₹, optional)
              </label>
              <input
                id="expense-deal-discount"
                type="number"
                min={0}
                step="0.01"
                value={dealSavedAmount}
                onChange={(e) => setDealSavedAmount(e.target.value)}
                placeholder="0"
                className="pb-input"
              />
            </div>

            <div>
              <label htmlFor="expense-extra-notes" className="mb-1 block text-xs font-semibold">Notes (optional)</label>
              <input
                id="expense-extra-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any extra detail"
                className="pb-input"
              />
            </div>

            <div className="sm:col-span-2 flex flex-col justify-center gap-2">
              <label htmlFor="expense-recurring-toggle" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium">
                <input
                  id="expense-recurring-toggle"
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="h-5 w-5 accent-[#087F5B]"
                />
                Recurring bill / expense
              </label>
              {isRecurring ? (
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Recurrence frequency"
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

      </div>

      {/* Primary Save */}
      <div
        className={
          pinFooter
            ? 'shrink-0 flex flex-wrap items-center gap-2.5 border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-3.5 py-2.5 pb-safe-bottom sm:px-5'
            : 'flex flex-wrap items-center gap-2.5 pt-1'
        }
      >
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="pb-btn-primary flex-1 sm:flex-initial sm:min-w-[200px]"
        >
          <Plus className="h-5 w-5" />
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
              if (isEditingDirty) {
                setConfirmCancelEditOpen(true);
                return;
              }
              rawAmountRef.current = '';
              setDescription('');
              setAmount('');
              setAmountError(null);
              setDate(today);
              setTime(currentTimeHHmm(data.profile.timezone));
              setTimeTouched(false);
              setIsRecurring(false);
              setNextDueDate('');
              setErrorBanner(null);
              setSavedBanner(null);
              onCancelEdit();
            }}
            className="pb-btn-secondary"
          >
            {t(lang, 'cancelEditBtn')}
          </button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmCancelEditOpen}
        title={t(lang, 'unsavedDraftTitle')}
        description={t(lang, 'unsavedDraftDesc')}
        confirmLabel={t(lang, 'discardDraft')}
        cancelLabel={t(lang, 'keepEditing')}
        destructive
        onCancel={() => setConfirmCancelEditOpen(false)}
        onConfirm={() => {
          setConfirmCancelEditOpen(false);
          rawAmountRef.current = '';
          setDescription('');
          setAmount('');
          setAmountError(null);
          setDate(today);
          setTime(currentTimeHHmm(data.profile.timezone));
          setTimeTouched(false);
          setIsRecurring(false);
          setNextDueDate('');
          setErrorBanner(null);
          setSavedBanner(null);
          onCancelEdit?.();
        }}
      />
    </form>
  );
};
