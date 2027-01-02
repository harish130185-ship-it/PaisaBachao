import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
  Mic,
  MicOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useData } from '@/context/DataContext';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { AddCategoryDialog } from '@/components/expenses/AddCategoryDialog';
import { AmountCalculatorInput } from '@/components/expenses/AmountCalculatorInput';
import { CategoryPickerSheet } from '@/components/expenses/CategoryPickerSheet';
import { evaluateAmountExpression } from '@/lib/amountCalculator';
import { revealFieldInScrollContainer } from '@/lib/viewportDialog';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import { buildQuickAddCategories } from '@/lib/dashboardPrefs';
import {
  currentTimeHHmm,
  formatDateDDMMYYYY,
  formatMoneyClean,
  normalizeTimeString,
  todayIso,
} from '@/lib/format';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import {
  parseNaturalLanguageTransactions,
  type ParsedTransactionDraft,
} from '@/lib/nlExpenseParser';
import {
  DEFAULT_CATEGORIES,
  PAYMENT_METHODS,
  type PaymentMethod,
  type TransactionType,
} from '@/types/domain';

interface QuickExpenseSheetProps {
  open: boolean;
  initialMode?: 'expense' | 'income' | 'nl' | 'transfer';
  initialCategory?: string | null;
  onClose: () => void;
}

const QUICK_AMOUNTS = [50, 100, 200, 500, 1000];

export const QuickExpenseSheet: React.FC<QuickExpenseSheetProps> = ({
  open,
  initialMode = 'expense',
  initialCategory = null,
  onClose,
}) => {
  const { data, addExpense, addIncome, deleteExpense, deleteIncome, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const amountRef = useRef<HTMLInputElement | null>(null);
  const rawAmountRef = useRef('');
  const submittingRef = useRef(false);
  const lastFocusedFieldRef = useRef<HTMLElement | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  const [tab, setTab] = useState<'form' | 'nl'>(initialMode === 'nl' ? 'nl' : 'form');
  const [entryMode, setEntryMode] = useState<'expense' | 'income' | 'transfer'>(
    initialMode === 'income' ? 'income' : initialMode === 'transfer' ? 'transfer' : 'expense',
  );

  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [category, setCategory] = useState(data.categories[0]?.name || 'Grocery');
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    data.profile.lastPaymentMethod || 'upi',
  );
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(() => currentTimeHHmm(data.profile.timezone));
  const [timeTouched, setTimeTouched] = useState(false);
  const [memberLabel, setMemberLabel] = useState(data.localFamilyLabels[0] || 'Me');
  const [visibility, setVisibility] = useState<'private' | 'family'>('private');
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [notes, setNotes] = useState('');
  const [incomeSource, setIncomeSource] = useState('Salary');
  const [incomeFreq, setIncomeFreq] = useState<'monthly' | 'weekly' | 'one-time'>('one-time');
  const [showOptional, setShowOptional] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [addCatOpen, setAddCatOpen] = useState(false);
  const [allCatsOpen, setAllCatsOpen] = useState(false);

  const allCategoryNames = useMemo(
    () =>
      data.categories.length > 0
        ? data.categories.map((c) => c.name)
        : DEFAULT_CATEGORIES,
    [data.categories],
  );

  const quickCategories = useMemo(
    () =>
      buildQuickAddCategories({
        favoriteCategories: data.profile.favoriteCategories,
        availableCategories: allCategoryNames,
      }),
    [data.profile.favoriteCategories, allCategoryNames],
  );

  // Natural Language Quick Entry
  const [nlText, setNlText] = useState('');
  const [nlDrafts, setNlDrafts] = useState<ParsedTransactionDraft[]>([]);
  const [nlClarify, setNlClarify] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceDisclosed, setVoiceDisclosed] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition,
    );

  const hasDirtyDraft = Boolean(
    rawAmountRef.current.trim() ||
      amount.trim() ||
      description.trim() ||
      notes.trim() ||
      nlText.trim() ||
      nlDrafts.length > 0,
  );

  const discardAndClose = () => {
    setConfirmDiscardOpen(false);
    setAddCatOpen(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
    rawAmountRef.current = '';
    setAmount('');
    setAmountError(null);
    setDescription('');
    setNotes('');
    setDate(today);
    setTime(currentTimeHHmm(data.profile.timezone));
    setTimeTouched(false);
    setNlText('');
    setNlDrafts([]);
    setNlClarify(null);
    onClose();
  };

  const requestClose = () => {
    if (hasDirtyDraft) {
      setConfirmDiscardOpen(true);
      return;
    }
    discardAndClose();
  };

  const { maxHeightPx, backdropStyle } = useAccessibleDialog({
    open,
    dialogRef,
    focusContainerFirst: true,
    onClose: requestClose,
  });

  const scheduleRevealField = (field: HTMLElement | null) => {
    if (!field) return;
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
    if (!open) return;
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setTab(initialMode === 'nl' ? 'nl' : 'form');
    if (initialMode === 'income') {
      setEntryMode('income');
    } else if (initialMode === 'transfer') {
      setEntryMode('transfer');
      setTxType('transfer');
    } else {
      setEntryMode('expense');
      setTxType('expense');
    }
    setPaymentMethod(data.profile.lastPaymentMethod || 'upi');
    if (initialCategory?.trim()) {
      setCategory(initialCategory.trim());
    }
    setDate(today);
    setErrorMsg(null);
    setAmountError(null);
    setConfirmDiscardOpen(false);
  }, [open, initialMode, initialCategory, data.profile.lastPaymentMethod, today]);

  if (!open) return null;

  const calculateSheetAmountOnly = () => {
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

  const handleSaveForm = async () => {
    if (submittingRef.current) return;

    // Direct Save always evaluates current expression first and preserves invalid formula
    const calc = evaluateAmountExpression(rawAmountRef.current, lang);
    if (!calc.ok) {
      setAmountError(calc.error);
      setErrorMsg(null);
      amountRef.current?.focus();
      return;
    }

    rawAmountRef.current = calc.formatted;
    setAmount(calc.formatted);
    setAmountError(null);
    const cleanVal = calc.value;

    submittingRef.current = true;
    setSaving(true);
    setErrorMsg(null);

    try {
      if (entryMode === 'income') {
        const cleanSrc = incomeSource.trim() || 'Income';
        const res = await addIncome({
          source: cleanSrc,
          amount: cleanVal,
          frequency: incomeFreq,
          receivedDate: date || today,
          paymentMethod,
          notes: notes.trim() || undefined,
        });
        if (!res.ok) {
          setErrorMsg(res.error || 'Could not save income.');
          return;
        }
        pushToast(
          lang === 'hi'
            ? `${formatMoneyClean(cleanVal, currency)} की आय (${cleanSrc}) सेव हो गई।`
            : lang === 'hg'
              ? `${formatMoneyClean(cleanVal, currency)} ki income (${cleanSrc}) add ho gayi.`
              : `Added ${formatMoneyClean(cleanVal, currency)} income (${cleanSrc}).`,
          'success',
          res.createdId
            ? {
                label: t(lang, 'undoBtn'),
                onClick: () => void deleteIncome(res.createdId!),
              }
            : undefined,
        );
      } else {
        const cleanDesc = description.trim() || getCategoryLabel(category, lang);
        const effectiveType: TransactionType = entryMode === 'transfer' ? 'transfer' : txType;
        const effectiveDate = date || today;
        const effectiveTime = timeTouched
          ? (normalizeTimeString(time)?.canonical || undefined)
          : effectiveDate === today
            ? currentTimeHHmm(data.profile.timezone)
            : undefined;
        const res = await addExpense({
          description: cleanDesc,
          amount: cleanVal,
          category,
          memberLabel,
          date: effectiveDate,
          time: effectiveTime,
          visibility,
          familyId: visibility === 'family' ? (data.familyGroup?.id ?? null) : null,
          isRecurring: false,
          paymentMethod,
          transactionType: effectiveType,
          notes: notes.trim() || undefined,
        });

        if (!res.ok) {
          setErrorMsg(res.error || t(lang, 'saveFailedRestored'));
          return;
        }

        const confirmText =
          lang === 'hi'
            ? `${formatMoneyClean(cleanVal, currency)} का ${getCategoryLabel(category, 'hi')} खर्च जोड़ दिया गया।`
            : lang === 'hg'
              ? `${formatMoneyClean(cleanVal, currency)} ka ${category.toLowerCase()} expense add ho gaya.`
              : `Added ${formatMoneyClean(cleanVal, currency)} for ${cleanDesc}.`;

        pushToast(
          res.savedOffline
            ? `${confirmText} (${t(lang, 'savedDevice')})`
            : confirmText,
          'success',
          res.createdId
            ? {
                label: t(lang, 'undoBtn'),
                onClick: () => void deleteExpense(res.createdId!),
              }
            : undefined,
        );
      }

      rawAmountRef.current = '';
      setAmount('');
      setAmountError(null);
      setDescription('');
      setNotes('');
      setDate(today);
      setTime(currentTimeHHmm(data.profile.timezone));
      setTimeTouched(false);
      onClose();
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const handleAnalyzeNl = () => {
    const res = parseNaturalLanguageTransactions(nlText, today);
    if (res.status === 'empty') {
      setNlDrafts([]);
      setNlClarify(null);
      return;
    }
    if (res.status === 'needs_clarification') {
      setNlDrafts([]);
      setNlClarify(res.clarificationPrompt || 'Please clarify the amount.');
      return;
    }
    setNlClarify(null);
    setNlDrafts(res.drafts);
  };

  const handleToggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    if (!speechSupported) return;
    setVoiceDisclosed(true);

    const SpeechCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (typeof SpeechCtor !== 'function') return;
    const rec = new (SpeechCtor as new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    })();
    rec.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || '';
      if (spoken) {
        setNlText(spoken);
        const parsed = parseNaturalLanguageTransactions(spoken, today);
        if (parsed.status === 'ok') {
          setNlDrafts(parsed.drafts);
          setNlClarify(null);
        } else if (parsed.clarificationPrompt) {
          setNlClarify(parsed.clarificationPrompt);
        }
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSaveNlDrafts = async () => {
    if (submittingRef.current || nlDrafts.length === 0) return;
    submittingRef.current = true;
    setSaving(true);
    let savedCount = 0;
    try {
      for (const draft of nlDrafts) {
        if (!Number.isFinite(draft.amount) || draft.amount <= 0) continue;
        if (draft.kind === 'income') {
          const r = await addIncome({
            source: draft.description,
            amount: draft.amount,
            frequency: 'one-time',
            receivedDate: draft.date,
            paymentMethod: draft.paymentMethod,
          });
          if (r.ok) savedCount++;
        } else {
          const r = await addExpense({
            description: draft.description,
            amount: draft.amount,
            category: draft.category,
            memberLabel,
            date: draft.date,
            visibility: 'private',
            isRecurring: false,
            paymentMethod: draft.paymentMethod,
            transactionType: 'expense',
          });
          if (r.ok) savedCount++;
        }
      }
      if (savedCount > 0) {
        pushToast(
          lang === 'hi'
            ? `हो गया! ${savedCount} एंट्री सेव हो गईं।`
            : lang === 'hg'
              ? `Ho gaya! ${savedCount} entries save ho gayi.`
              : `Saved ${savedCount} transaction(s)!`,
          'success',
        );
        setNlText('');
        setNlDrafts([]);
        onClose();
      }
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <>
      <div
        style={backdropStyle}
        className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
        onClick={requestClose}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={
            entryMode === 'income'
              ? t(lang, 'addIncomeAction')
              : entryMode === 'transfer'
                ? t(lang, 'transferGoalAction')
                : t(lang, 'quickAddTitle')
          }
          tabIndex={-1}
          style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
          className="flex w-full max-w-lg max-h-[96vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[var(--pb-surface)] text-[var(--pb-text-primary)] shadow-2xl border border-[var(--pb-border)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Sheet Header (always pinned, compact for one-screen entry) */}
          <div className="shrink-0 flex items-center justify-between border-b border-[var(--pb-border)] bg-[var(--pb-surface)] px-3 py-1.5 sm:px-4 sm:py-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab('form')}
                className={`h-9 min-h-[38px] rounded-xl px-3 text-xs sm:text-sm font-bold transition-colors ${
                  tab === 'form'
                    ? 'bg-[#087F5B] text-white'
                    : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
                }`}
              >
                {entryMode === 'income'
                  ? t(lang, 'addIncomeAction')
                  : t(lang, 'addExpenseAction')}
              </button>
              <button
                type="button"
                onClick={() => setTab('nl')}
                className={`inline-flex h-9 min-h-[38px] items-center gap-1 rounded-xl px-3 text-xs sm:text-sm font-bold transition-colors ${
                  tab === 'nl'
                    ? 'bg-[#087F5B] text-white'
                    : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
                }`}
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                {lang === 'hi' ? 'बोलकर / लिखकर' : lang === 'hg' ? 'Type / Bolkar' : 'Smart Type'}
              </button>
            </div>

            <button
              type="button"
              onClick={requestClose}
              aria-label={t(lang, 'closeBtn')}
              className="flex h-9 w-9 min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {tab === 'form' ? (
            <form
              onSubmit={(e) => {
                // Prevent implicit Enter/Done submission from the Amount field; only Save button saves.
                e.preventDefault();
                if (document.activeElement === amountRef.current) {
                  calculateSheetAmountOnly();
                }
              }}
              noValidate
              className="flex min-h-0 flex-1 flex-col"
            >
              <div
                ref={scrollBodyRef}
                onFocusCapture={handleBodyFocusCapture}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2 sm:p-4 space-y-2"
              >
              {/* Entry Type Pill Bar */}
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--pb-surface-muted)] p-0.5">
                {(
                  [
                    ['expense', lang === 'hi' ? 'खर्च' : lang === 'gu' ? 'ખર્ચ' : lang === 'hg' ? 'Kharcha' : 'Expense'],
                    ['income', lang === 'hi' ? 'आय' : lang === 'gu' ? 'આવક' : lang === 'hg' ? 'Income' : 'Income'],
                    ['transfer', lang === 'hi' ? 'ट्रांसफर' : lang === 'gu' ? 'ટ્રાન્સફર' : lang === 'hg' ? 'Transfer' : 'Transfer'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setEntryMode(m);
                      setTxType(m === 'transfer' ? 'transfer' : 'expense');
                    }}
                    className={`h-8 min-h-[32px] rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      entryMode === m
                        ? 'bg-[var(--pb-surface)] text-[#087F5B] shadow-sm'
                        : 'text-[var(--pb-text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {errorMsg ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#C2413B] dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              {/* Amount Field with Safe Calculator + Inline DD/MM/YYYY Date Picker */}
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="sheet-expense-amount"
                    className="block text-xs font-semibold text-[var(--pb-text-secondary)]"
                  >
                    {t(lang, 'amountLabel')}
                  </label>
                  <div className="relative inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-2 text-[11px] font-bold text-[var(--pb-text-primary)] hover:border-[#087F5B] focus-within:ring-2 focus-within:ring-[#087F5B]">
                    <Calendar className="h-3.5 w-3.5 shrink-0 text-[#087F5B]" />
                    <span className="tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(date)}</span>
                    {date === today ? (
                      <span className="text-[10px] font-semibold text-[var(--pb-text-secondary)]">
                        ({t(lang, 'todayLabel')})
                      </span>
                    ) : null}
                    <input
                      id="sheet-expense-date-inline"
                      type="date"
                      aria-label={t(lang, 'dateLabel')}
                      value={date}
                      onChange={(e) => {
                        if (e.target.value) setDate(e.target.value);
                      }}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </div>
                </div>
                <AmountCalculatorInput
                  id="sheet-expense-amount"
                  variant="sheet"
                  value={amount}
                  onChangeValue={setAmount}
                  error={amountError}
                  onChangeError={setAmountError}
                  lang={lang}
                  currency={currency}
                  inputRef={amountRef}
                  rawValueRef={rawAmountRef}
                />

                {/* Single-line Quick Amount Chips (₹50 ₹100 ₹200 ₹500 ₹1000) */}
                <div className="mt-1.5 grid grid-cols-5 gap-1">
                  {QUICK_AMOUNTS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        const v = String(val);
                        rawAmountRef.current = v;
                        setAmount(v);
                        setAmountError(null);
                      }}
                      className="flex h-8 min-h-[34px] items-center justify-center rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-0.5 text-[11px] min-[360px]:text-xs font-bold tabular-nums whitespace-nowrap text-[var(--pb-text-primary)] hover:border-[#087F5B]"
                    >
                      ₹{val}
                    </button>
                  ))}
                </div>
              </div>

              {entryMode === 'income' ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sheet-income-source" className="mb-1 block text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {lang === 'hi'
                        ? 'आय का स्रोत'
                        : lang === 'gu'
                          ? 'આવકનો સ્ત્રોત'
                          : lang === 'hg'
                            ? 'Income kahan se aayi?'
                            : 'Income Source'}
                    </label>
                    <input
                      id="sheet-income-source"
                      type="text"
                      required
                      value={incomeSource}
                      onChange={(e) => setIncomeSource(e.target.value)}
                      placeholder="Salary, Business, Freelance"
                      className="pb-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="sheet-income-frequency" className="mb-1 block text-xs font-semibold text-[var(--pb-text-secondary)]">
                      Frequency
                    </label>
                    <select
                      id="sheet-income-frequency"
                      value={incomeFreq}
                      onChange={(e) => setIncomeFreq(e.target.value as 'monthly' | 'weekly' | 'one-time')}
                      className="pb-input"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="one-time">One-time</option>
                    </select>
                  </div>
                </div>
              ) : (
                <>
                  {/* Compact Favorites Grid + Searchable All Categories + Separate Add New Category */}
                  <div className="scroll-mt-20">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-[var(--pb-text-secondary)]">
                      <div className="flex items-center gap-2">
                        <span>{t(lang, 'categoryLabel')}</span>
                        <button
                          type="button"
                          onClick={() => setAllCatsOpen(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--pb-primary-text)] hover:bg-[var(--pb-surface-muted)]"
                        >
                          <Search className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {lang === 'hi'
                              ? `सभी (${allCategoryNames.length})`
                              : lang === 'gu'
                                ? `બધી (${allCategoryNames.length})`
                                : `All (${allCategoryNames.length})`}
                          </span>
                        </button>
                      </div>
                      {entryMode === 'expense' ? (
                        <button
                          type="button"
                          onClick={() => setTxType((prev) => (prev === 'refund' ? 'expense' : 'refund'))}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            txType === 'refund'
                              ? 'bg-emerald-100 text-[#087F5B]'
                              : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
                          }`}
                        >
                          {txType === 'refund'
                            ? lang === 'hi'
                              ? '✓ रिफंड'
                              : lang === 'gu'
                                ? '✓ રિફંડ'
                                : '✓ Refund / Return'
                            : lang === 'hi'
                              ? 'रिफंड?'
                              : lang === 'gu'
                                ? 'રિફંડ?'
                                : 'Mark as Refund?'}
                        </button>
                      ) : null}
                    </div>
                    {!quickCategories.includes(category) ? (() => {
                      const SelectedIcon = getCategoryIcon(category);
                      return (
                        <div
                          data-testid="sheet-selected-nonfav-category"
                          className="mb-1.5 flex items-center justify-between gap-2 rounded-xl border-2 border-[#087F5B] bg-[#E8F8F0] px-2.5 py-1.5 text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${getCategoryAccentClass(category)}`}
                            >
                              <SelectedIcon className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold uppercase opacity-80">
                                {lang === 'hi'
                                  ? 'चुनी हुई श्रेणी'
                                  : lang === 'gu'
                                    ? 'પસંદ કરેલ શ્રેણી'
                                    : lang === 'hg'
                                      ? 'Selected category'
                                      : 'Selected'}
                              </div>
                              <div className="truncate text-xs font-extrabold">
                                {getCategoryLabel(category, lang)}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4 text-[#087F5B] dark:text-emerald-300" aria-hidden="true" />
                            <button
                              type="button"
                              onClick={() => setAllCatsOpen(true)}
                              className="rounded-lg border border-current/30 bg-white/80 px-2 py-1 text-[11px] font-bold hover:bg-white dark:bg-slate-900/60"
                            >
                              {lang === 'hi' ? 'बदलें' : lang === 'gu' ? 'બદલો' : lang === 'hg' ? 'Change' : 'Change'}
                            </button>
                          </div>
                        </div>
                      );
                    })() : null}
                    <div className="grid grid-cols-4 gap-1.5 min-[430px]:grid-cols-5">
                      {quickCategories.map((catName) => {
                        const active = category === catName;
                        const Icon = getCategoryIcon(catName);
                        return (
                          <button
                            key={catName}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setCategory(catName)}
                            className={`flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-center transition-colors ${
                              active
                                ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200'
                                : 'border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]'
                            }`}
                          >
                            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${getCategoryAccentClass(catName)}`}>
                              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                            <span className="line-clamp-2 break-words text-[10.5px] min-[390px]:text-[11px] font-bold leading-tight">
                              {getCategoryLabel(catName, lang)}
                            </span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setAddCatOpen(true)}
                        aria-label="Add new category"
                        className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--pb-primary)]/60 bg-[var(--pb-primary-light)]/50 px-1 py-1.5 text-center text-[var(--pb-primary-text)] hover:bg-[var(--pb-primary-light)]"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--pb-primary)] text-[var(--pb-on-primary)]">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span className="line-clamp-2 break-words text-[10.5px] min-[390px]:text-[11px] font-bold leading-tight">
                          {lang === 'hi' ? 'नई श्रेणी' : lang === 'gu' ? 'નવી શ્રેણી' : 'New Cat'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Payment Method (all 6 including Other, remembers last choice) */}
                  <div>
                    <span className="mb-1 block text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {t(lang, 'paymentMethodLabel')}
                    </span>
                    <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
                      {PAYMENT_METHODS.map((pm) => {
                        const active = paymentMethod === pm.id;
                        const fullLabel = getPaymentMethodLabel(pm.id, lang);
                        const shortLabel =
                          pm.id === 'netbanking'
                            ? lang === 'hi'
                              ? 'बैंक'
                              : lang === 'gu'
                                ? 'બેંક'
                                : 'Bank'
                            : pm.id === 'upi'
                              ? 'UPI'
                              : pm.id === 'cash' && lang === 'hi'
                                ? 'नकद'
                                : pm.id === 'card' && lang === 'hi'
                                  ? 'कार्ड'
                                  : pm.id === 'cash' && lang === 'gu'
                                    ? 'રોકડ'
                                    : pm.id === 'card' && lang === 'gu'
                                      ? 'કાર્ડ'
                                      : pm.id === 'other' && lang === 'hi'
                                        ? 'अन्य'
                                        : pm.id === 'other' && lang === 'gu'
                                          ? 'અન્ય'
                                          : fullLabel;
                        return (
                          <button
                            key={pm.id}
                            type="button"
                            aria-label={fullLabel}
                            title={fullLabel}
                            aria-pressed={active}
                            onClick={() => setPaymentMethod(pm.id)}
                            className={`flex h-9 min-h-[36px] items-center justify-center rounded-lg border px-1 text-[11px] font-semibold truncate whitespace-nowrap transition-colors ${
                              active
                                ? 'border-[#087F5B] bg-[#087F5B] text-white'
                                : 'border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)]'
                            }`}
                          >
                            {shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Short Note */}
                  <div>
                    <label
                      htmlFor="sheet-expense-note"
                      className="mb-1 block text-xs font-semibold text-[var(--pb-text-secondary)]"
                    >
                      {t(lang, 'itemNoteLabel')}
                    </label>
                    <input
                      id="sheet-expense-note"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={
                        lang === 'hi'
                          ? 'जैसे: दूध, पेट्रोल, ऑटो'
                          : lang === 'hg'
                            ? 'e.g. Doodh, Petrol, Auto'
                            : 'e.g. Milk, Fuel, Auto'
                      }
                      className="pb-input h-9 min-h-[36px] py-1 text-sm"
                    />
                  </div>
                </>
              )}

              {/* Progressive Disclosure: Optional Details */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowOptional((v) => !v)}
                  className="inline-flex h-7 items-center gap-1 text-xs font-semibold text-[var(--pb-text-secondary)] hover:text-[#087F5B]"
                >
                  {showOptional ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {showOptional ? t(lang, 'hideDetails') : t(lang, 'moreDetails')}
                </button>

                {showOptional ? (
                  <div className="mt-1.5 grid gap-2.5 rounded-2xl bg-[var(--pb-surface-muted)] p-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="sheet-opt-date" className="mb-1 block text-xs font-semibold">{t(lang, 'dateLabel')}</label>
                      <div className="pb-input relative flex items-center justify-between gap-2 focus-within:ring-2 focus-within:ring-[#087F5B]">
                        <span className="tabular-nums text-sm font-semibold">
                          {formatDateDDMMYYYY(date)}
                        </span>
                        <Calendar className="h-4 w-4 shrink-0 text-[#087F5B]" />
                        <input
                          id="sheet-opt-date"
                          type="date"
                          aria-label={t(lang, 'dateLabel')}
                          value={date}
                          onChange={(e) => {
                            if (e.target.value) setDate(e.target.value);
                          }}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="sheet-opt-time" className="mb-1 block text-xs font-semibold">{t(lang, 'timeLabel')}</label>
                      <input
                        id="sheet-opt-time"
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
                      <label htmlFor="sheet-opt-member" className="mb-1 block text-xs font-semibold">Family Member</label>
                      <select
                        id="sheet-opt-member"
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
                    {entryMode !== 'income' ? (
                      <div>
                        <label htmlFor="sheet-opt-visibility" className="mb-1 block text-xs font-semibold">Visibility</label>
                        <select
                          id="sheet-opt-visibility"
                          value={visibility}
                          onChange={(e) => setVisibility(e.target.value as 'private' | 'family')}
                          className="pb-input"
                        >
                          <option value="private">Private (Only me)</option>
                          <option value="family">Shared with Family</option>
                        </select>
                      </div>
                    ) : null}
                    <div>
                      <label htmlFor="sheet-opt-notes" className="mb-1 block text-xs font-semibold">Notes</label>
                      <input
                        id="sheet-opt-notes"
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional note"
                        className="pb-input"
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              </div>

              {/* Pinned Save Footer (stays visible above keyboard) */}
              <div className="shrink-0 flex items-center gap-2 border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-3 py-2 pb-safe-bottom">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveForm()}
                  className="pb-btn-primary h-11 min-h-[44px] flex-1"
                >
                  <Plus className="h-5 w-5" />
                  {saving
                    ? '...'
                    : entryMode === 'income'
                      ? t(lang, 'addIncomeAction')
                      : t(lang, 'saveExpenseBtn')}
                </button>
                <Link
                  to="/app/scanner"
                  onClick={onClose}
                  className="pb-btn-secondary h-11 min-h-[44px] px-3"
                  title={t(lang, 'scanBillShortcut')}
                  aria-label={t(lang, 'scanBillShortcut')}
                >
                  <Camera className="h-5 w-5 text-[#087F5B]" />
                  <span className="hidden sm:inline">{t(lang, 'scanBillShortcut')}</span>
                </Link>
              </div>
            </form>
        ) : (
          /* Natural Language Conversational Quick Entry */
          <div className="flex min-h-0 flex-1 flex-col">
            <div
              ref={scrollBodyRef}
              onFocusCapture={handleBodyFocusCapture}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 pb-safe-bottom"
            >
            <div className="rounded-2xl bg-[#E8F8F0] p-3.5 text-sm text-[#065F46] dark:bg-emerald-950/50 dark:text-emerald-200">
              <div className="flex items-center gap-2 font-bold">
                <Sparkles className="h-4 w-4" />
                {lang === 'hi'
                  ? 'आसान हिंदी, हिंग्लिश या अंग्रेज़ी में लिखें'
                  : lang === 'hg'
                    ? 'Aasan Hindi, Hinglish ya English mein likhein'
                    : 'Type naturally in English, Hindi, or Hinglish'}
              </div>
              <p className="mt-1 text-xs opacity-90">
                Examples: &ldquo;Aaj petrol mein 500 kharch kiye&rdquo;, &ldquo;Kal doodh 60 aur sabji 120&rdquo;, &ldquo;12 December ko medicine 450 UPI&rdquo;, &ldquo;Salary 35000 receive hui&rdquo;
              </p>
              <Link
                to="/app/expenses?tab=review"
                onClick={onClose}
                className="mt-2 inline-block text-xs font-bold underline hover:opacity-80"
              >
                {lang === 'hi'
                  ? 'बैंक SMS / अलर्ट पेस्ट करना है? Review Transactions →'
                  : lang === 'hg'
                    ? 'Bank SMS / alert paste karna hai? Review Transactions →'
                    : 'Have a bank SMS or debit alert to paste? Review Transactions →'}
              </Link>
            </div>

            <div className="space-y-2">
              <textarea
                id="sheet-nl-input"
                aria-label="Natural language transaction input"
                rows={3}
                value={nlText}
                onChange={(e) => setNlText(e.target.value)}
                placeholder="e.g. Aaj petrol mein 500 kharch kiye..."
                className="pb-input resize-none"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAnalyzeNl}
                  className="pb-btn-primary flex-1"
                >
                  {lang === 'hi' ? 'एंट्री निकालें' : lang === 'hg' ? 'Preview Dekhein' : 'Preview Transactions'}
                </button>
                {speechSupported ? (
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    className={`pb-btn-secondary px-4 ${
                      listening ? 'border-[#C2413B] text-[#C2413B]' : ''
                    }`}
                    aria-label="Voice input"
                  >
                    {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5 text-[#087F5B]" />}
                    <span>{listening ? 'Stop' : 'Speak'}</span>
                  </button>
                ) : null}
              </div>

              {voiceDisclosed ? (
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  Voice recognition uses your browser&apos;s built-in speech service only when you tap Speak. You can edit or cancel before saving.
                </p>
              ) : null}
            </div>

            {nlClarify ? (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
              >
                {nlClarify}
              </div>
            ) : null}

            {nlDrafts.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm font-bold">
                  <span className="flex items-center gap-1.5 text-[#087F5B]">
                    <CheckCircle2 className="h-4 w-4" /> Confirm Extracted Entries ({nlDrafts.length})
                  </span>
                </div>

                {nlDrafts.map((d, idx) => (
                  <div
                    key={d.id}
                    className="rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-lg bg-[#087F5B] px-2.5 py-0.5 text-xs font-bold uppercase text-white">
                        {d.kind}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNlDrafts((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-[#C2413B]"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={d.description}
                        onChange={(e) =>
                          setNlDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)),
                          )
                        }
                        className="pb-input"
                        aria-label="Description"
                      />
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={d.amount}
                        onChange={(e) =>
                          setNlDrafts((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, amount: Number(e.target.value) || 0 } : x,
                            ),
                          )
                        }
                        className="pb-input font-bold"
                        aria-label="Amount"
                      />
                      {d.kind === 'expense' ? (
                        <select
                          aria-label="Category"
                          value={d.category}
                          onChange={(e) =>
                            setNlDrafts((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, category: e.target.value } : x)),
                            )
                          }
                          className="pb-input"
                        >
                          {data.categories.map((c) => (
                            <option key={c.id} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <div className="pb-input relative flex items-center justify-between gap-2 focus-within:ring-2 focus-within:ring-[#087F5B]">
                        <span className="tabular-nums text-sm font-semibold">
                          {formatDateDDMMYYYY(d.date)}
                        </span>
                        <Calendar className="h-4 w-4 shrink-0 text-[#087F5B]" />
                        <input
                          type="date"
                          aria-label="Date"
                          value={d.date}
                          onChange={(e) => {
                            const nextDate = e.target.value;
                            if (!nextDate) return;
                            setNlDrafts((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, date: nextDate } : x)),
                            );
                          }}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        />
                      </div>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveNlDrafts()}
                  className="pb-btn-primary w-full"
                >
                  {saving ? '...' : `Save ${nlDrafts.length} Verified Entry(s)`}
                </button>
              </div>
            ) : null}
            </div>
          </div>
        )}
      </div>

        <ConfirmDialog
          open={confirmDiscardOpen}
          title={t(lang, 'unsavedDraftTitle')}
          description={t(lang, 'unsavedDraftDesc')}
          confirmLabel={t(lang, 'discardDraft')}
          cancelLabel={t(lang, 'keepEditing')}
          destructive
          onCancel={() => setConfirmDiscardOpen(false)}
          onConfirm={discardAndClose}
        />
      </div>

      <CategoryPickerSheet
        open={allCatsOpen}
        categories={allCategoryNames}
        selectedCategory={category}
        lang={lang}
        onClose={() => setAllCatsOpen(false)}
        onSelect={(picked) => setCategory(picked)}
        onAddNewCategory={() => setAddCatOpen(true)}
      />

      <AddCategoryDialog
        open={addCatOpen}
        onClose={() => setAddCatOpen(false)}
        onCreated={(createdName) => setCategory(createdName)}
      />
    </>
  );
};
