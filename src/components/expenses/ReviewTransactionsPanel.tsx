import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckSquare,
  ClipboardPaste,
  Edit3,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { AmountCalculatorInput } from '@/components/expenses/AmountCalculatorInput';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { evaluateAmountExpression } from '@/lib/amountCalculator';
import {
  getAndroidBridgeStatus,
  isAndroidNotificationBridgeAvailable,
  resolveNativeCaptureScope,
} from '@/lib/androidBridge';
import {
  emitReviewDraftsUpdated,
  REVIEW_DRAFTS_UPDATED_EVENT,
  syncAndroidQueueAndLoadDrafts,
} from '@/lib/androidReviewSync';
import { DEFAULT_TIMEZONE, formatIndianDate, formatMoney, todayIso } from '@/lib/format';
import {
  getApproveErrorMessage,
  getCategoryLabel,
  getPastedAlertRejectMessage,
  getPaymentMethodLabel,
  t,
} from '@/lib/i18n';
import {
  findDuplicateMatchesForDraft,
  isValidIsoCalendarDate,
  parsePastedBankAlertText,
  type ReviewTransactionDraft,
} from '@/lib/paymentNotificationParser';
import {
  approveBulkReviewDrafts,
  approveReviewDraft,
  clearReviewDataForScope,
  getBulkSelectableDrafts,
  ignoreDraftInStore,
  ingestSingleDraftWithOutcome,
  isDraftBulkSelectable,
  updateDraftInStore,
} from '@/lib/reviewTransactionsStore';
import { PAYMENT_METHODS, type PaymentMethod } from '@/types/domain';

interface ReviewTransactionsPanelProps {
  onPendingCountChange?: (count: number) => void;
}

const INDIA_TIMEZONE = DEFAULT_TIMEZONE; // 'Asia/Kolkata'

function formatTransactionDateDisplay(isoDate: string): string {
  if (!isValidIsoCalendarDate(isoDate)) return '';
  return formatIndianDate(isoDate, INDIA_TIMEZONE);
}

export const ReviewTransactionsPanel: React.FC<ReviewTransactionsPanelProps> = ({
  onPendingCountChange,
}) => {
  const { user, isGuest } = useAuth();
  const { data, addExpense, pushToast } = useData();
  const scopeId = user?.id ?? 'guest';
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;

  const bridgeAvailable = isAndroidNotificationBridgeAvailable();
  const inFlightApproveRef = useRef<Set<string>>(new Set());
  const succeededMutationIdsRef = useRef<Set<string>>(new Set());

  const [drafts, setDrafts] = useState<ReviewTransactionDraft[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [approvingIds, setApprovingIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [reviewingDuplicateDraft, setReviewingDuplicateDraft] =
    useState<ReviewTransactionDraft | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState(() =>
    bridgeAvailable ? getAndroidBridgeStatus() : null,
  );

  // Edit modal state
  const [editingDraft, setEditingDraft] = useState<ReviewTransactionDraft | null>(null);
  const [pastedAlertText, setPastedAlertText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editAmountError, setEditAmountError] = useState<string | null>(null);
  const editRawAmountRef = useRef('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editCategory, setEditCategory] = useState('Other');
  const [editDate, setEditDate] = useState('');
  const [editDateError, setEditDateError] = useState<string | null>(null);
  const [editMethod, setEditMethod] = useState<PaymentMethod>('upi');
  const [editNotes, setEditNotes] = useState('');

  // Dialog refs & focus management
  const editDialogRef = useRef<HTMLFormElement | null>(null);
  const editAmountInputRef = useRef<HTMLInputElement | null>(null);
  const editDateInputRef = useRef<HTMLInputElement | null>(null);
  const editReturnFocusRef = useRef<HTMLElement | null>(null);
  const [editFocusTarget, setEditFocusTarget] = useState<'amount' | 'date'>('amount');

  const dupDialogRef = useRef<HTMLDivElement | null>(null);
  const dupReturnFocusRef = useRef<HTMLElement | null>(null);

  const editViewport = useAccessibleDialog({
    open: Boolean(editingDraft),
    dialogRef: editDialogRef,
    initialFocusRef: editFocusTarget === 'date' ? editDateInputRef : editAmountInputRef,
    returnFocusRef: editReturnFocusRef,
    onClose: () => setEditingDraft(null),
  });

  const dupViewport = useAccessibleDialog({
    open: Boolean(reviewingDuplicateDraft),
    dialogRef: dupDialogRef,
    returnFocusRef: dupReturnFocusRef,
    onClose: () => setReviewingDuplicateDraft(null),
  });

  const syncFromStorageAndBridge = useCallback(() => {
    const synced = syncAndroidQueueAndLoadDrafts({
      userId: user?.id ?? null,
      isGuest,
      existingExpenses: data.expenses,
    });
    if (bridgeAvailable) {
      setBridgeStatus(getAndroidBridgeStatus());
    }
    setDrafts(synced.drafts);
    onPendingCountChange?.(synced.drafts.length);
  }, [bridgeAvailable, user?.id, isGuest, data.expenses, onPendingCountChange]);

  useEffect(() => {
    setSelectedIds([]);
    setRowErrors({});
    setEditingDraft(null);
    setReviewingDuplicateDraft(null);
    setPastedAlertText('');
    setPasteFeedback(null);
    succeededMutationIdsRef.current.clear();
    syncFromStorageAndBridge();
  }, [scopeId, isGuest, syncFromStorageAndBridge]);

  useEffect(() => {
    const onRefresh = () => syncFromStorageAndBridge();
    window.addEventListener(REVIEW_DRAFTS_UPDATED_EVENT, onRefresh);
    if (bridgeAvailable) {
      window.addEventListener('paisabachao-android-resume', onRefresh);
      window.addEventListener('paisabachao-android-pending-updated', onRefresh);
      window.addEventListener('focus', onRefresh);
    }
    return () => {
      window.removeEventListener(REVIEW_DRAFTS_UPDATED_EVENT, onRefresh);
      if (bridgeAvailable) {
        window.removeEventListener('paisabachao-android-resume', onRefresh);
        window.removeEventListener('paisabachao-android-pending-updated', onRefresh);
        window.removeEventListener('focus', onRefresh);
      }
    };
  }, [bridgeAvailable, syncFromStorageAndBridge]);

  const selectableDrafts = getBulkSelectableDrafts(drafts);
  const selectableIdSet = new Set(selectableDrafts.map((d) => d.id));
  const effectiveSelectedIds = selectedIds.filter((id) => selectableIdSet.has(id));

  const toggleSelect = (id: string) => {
    const target = drafts.find((d) => d.id === id);
    if (!target || !isDraftBulkSelectable(target)) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectableDrafts.length === 0) {
      setSelectedIds([]);
      return;
    }
    if (effectiveSelectedIds.length === selectableDrafts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableDrafts.map((d) => d.id));
    }
  };

  const handleCategoryChange = (draftId: string, nextCat: string) => {
    const updated = updateDraftInStore(
      scopeId,
      draftId,
      { category: nextCat },
      undefined,
      data.expenses,
    );
    setDrafts(updated);
  };

  const handleIgnore = (draftId: string) => {
    const updated = ignoreDraftInStore(scopeId, draftId, undefined, data.expenses);
    setDrafts(updated);
    setSelectedIds((prev) => prev.filter((id) => id !== draftId));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[draftId];
      return next;
    });
    if (reviewingDuplicateDraft?.id === draftId) {
      setReviewingDuplicateDraft(null);
    }
    onPendingCountChange?.(updated.length);
    emitReviewDraftsUpdated();
  };

  const handleClearAll = () => {
    clearReviewDataForScope(scopeId);
    setDrafts([]);
    setSelectedIds([]);
    setRowErrors({});
    setReviewingDuplicateDraft(null);
    onPendingCountChange?.(0);
    emitReviewDraftsUpdated();
    pushToast(t(lang, 'reviewClearedToast'), 'info');
  };

  const openEditModal = (
    draft: ReviewTransactionDraft,
    options?: { focusDate?: boolean; triggerEl?: HTMLElement | null },
  ) => {
    editReturnFocusRef.current =
      options?.triggerEl ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const amtStr = draft.amount.toFixed(2);
    editRawAmountRef.current = amtStr;
    setEditAmount(amtStr);
    setEditAmountError(null);
    setEditMerchant(draft.merchant);
    setEditCategory(draft.category);
    setEditDate(isValidIsoCalendarDate(draft.date) ? draft.date : '');
    setEditDateError(
      draft.dateNeedsConfirmation || !isValidIsoCalendarDate(draft.date)
        ? t(lang, 'reviewConfirmDateErr')
        : null,
    );
    setEditFocusTarget(options?.focusDate ? 'date' : 'amount');
    setEditMethod(draft.paymentMethod);
    setEditNotes(draft.notes ?? '');
    setEditingDraft(draft);
  };

  const openDuplicateModal = (draft: ReviewTransactionDraft, triggerEl?: HTMLElement | null) => {
    dupReturnFocusRef.current =
      triggerEl ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setReviewingDuplicateDraft(draft);
  };

  const handleApproveOne = async (
    draft: ReviewTransactionDraft,
    options?: { confirmSeparateExpense?: boolean; triggerEl?: HTMLElement | null },
  ) => {
    if (draft.dateNeedsConfirmation || !isValidIsoCalendarDate(draft.date)) {
      openEditModal(draft, { focusDate: true, triggerEl: options?.triggerEl });
      return;
    }
    if (draft.possibleDuplicate && !options?.confirmSeparateExpense) {
      openDuplicateModal(draft, options?.triggerEl);
      return;
    }
    setApprovingIds((prev) => (prev.includes(draft.id) ? prev : [...prev, draft.id]));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[draft.id];
      return next;
    });

    try {
      const res = await approveReviewDraft({
        draft,
        scopeId,
        memberLabel: data.localFamilyLabels[0] || 'Me',
        existingExpenses: data.expenses,
        addExpense,
        inFlightIds: inFlightApproveRef.current,
        succeededMutationIds: succeededMutationIdsRef.current,
        mode: 'single',
        confirmSeparateExpense: Boolean(options?.confirmSeparateExpense),
      });
      setDrafts(res.remainingDrafts);
      onPendingCountChange?.(res.remainingDrafts.length);
      if (res.ok) {
        setSelectedIds((prev) => prev.filter((id) => id !== draft.id));
        if (reviewingDuplicateDraft?.id === draft.id) {
          setReviewingDuplicateDraft(null);
        }
        const amtText = formatMoney(draft.amount, currency);
        pushToast(
          res.alreadySaved
            ? t(lang, 'reviewAlreadySavedToast')
            : lang === 'hi'
              ? `${amtText} खर्च में सेव हो गया।`
              : lang === 'hg'
                ? `${amtText} Expenses mein save ho gaya.`
                : `Approved ${amtText} into Expenses.`,
          'success',
        );
      } else {
        setRowErrors((prev) => ({
          ...prev,
          [draft.id]: getApproveErrorMessage(res.errorCode, res.error, lang),
        }));
      }
    } finally {
      setApprovingIds((prev) => prev.filter((id) => id !== draft.id));
    }
  };

  const handleApproveSelected = async () => {
    const allowedIds = effectiveSelectedIds;
    if (allowedIds.length === 0 || bulkApproving) return;
    setBulkApproving(true);
    try {
      const res = await approveBulkReviewDrafts({
        drafts,
        selectedIds: allowedIds,
        scopeId,
        memberLabel: data.localFamilyLabels[0] || 'Me',
        existingExpenses: data.expenses,
        addExpense,
        inFlightIds: inFlightApproveRef.current,
        succeededMutationIds: succeededMutationIdsRef.current,
      });
      setDrafts(res.remainingDrafts);
      onPendingCountChange?.(res.remainingDrafts.length);
      setSelectedIds((prev) =>
        prev.filter(
          (id) =>
            !res.approvedIds.includes(id) &&
            !res.skippedDuplicateIds.includes(id),
        ),
      );
      if (res.failed.length > 0) {
        setRowErrors((prev) => {
          const next = { ...prev };
          for (const f of res.failed) {
            next[f.id] = getApproveErrorMessage(f.errorCode, f.error, lang);
          }
          return next;
        });
      }
      if (res.approvedIds.length > 0) {
        const n = res.approvedIds.length;
        pushToast(
          lang === 'hi'
            ? `${n} लेन-देन खर्च में सेव हो गए।`
            : lang === 'hg'
              ? `${n} transaction Expenses mein save ho gaye.`
              : `Approved ${n} transaction(s) into Expenses.`,
          'success',
        );
      }
      if (res.skippedDuplicateIds.length > 0) {
        const n = res.skippedDuplicateIds.length;
        pushToast(
          lang === 'hi'
            ? `${n} संभावित डुप्लीकेट / बिना तारीख वाले सुझाव छोड़े गए — उन्हें अलग से जांचें।`
            : lang === 'hg'
              ? `${n} possible duplicate / unconfirmed date entries skip ki gayi — unhein alag se review karein.`
              : `Skipped ${n} flagged item(s) — review them individually before approving.`,
          'info',
        );
      }
      if (res.failed.length > 0) {
        const n = res.failed.length;
        pushToast(
          lang === 'hi'
            ? `${n} एंट्री सेव नहीं हो सकीं और रिव्यू लिस्ट में सुरक्षित हैं।`
            : lang === 'hg'
              ? `${n} entry save nahi hui aur Review list mein Retry ke liye safe hai.`
              : `${n} entry(ies) failed to save and stayed in Review Transactions.`,
          'error',
        );
      }
    } finally {
      setBulkApproving(false);
    }
  };

  const handleSaveEdit = () => {
    if (!editingDraft) return;
    const calc = evaluateAmountExpression(editRawAmountRef.current, lang);
    if (!calc.ok) {
      setEditAmountError(calc.error);
      editAmountInputRef.current?.focus();
      return;
    }
    if (!isValidIsoCalendarDate(editDate)) {
      setEditDateError(t(lang, 'reviewConfirmDateErr'));
      editDateInputRef.current?.focus();
      return;
    }
    setEditDateError(null);
    const updated = updateDraftInStore(
      scopeId,
      editingDraft.id,
      {
        amount: calc.value,
        merchant: editMerchant.trim().slice(0, 48),
        category: editCategory,
        date: editDate,
        dateNeedsConfirmation: false,
        dateSource: 'user_confirmed',
        paymentMethod: editMethod,
        notes: editNotes.trim() || undefined,
      },
      undefined,
      data.expenses,
    );
    setDrafts(updated);
    setEditingDraft(null);
    pushToast(t(lang, 'reviewUpdatedToast'), 'info');
  };

  const handleParsePastedAlert = () => {
    const res = parsePastedBankAlertText({
      text: pastedAlertText,
      availableCategories: data.categories.map((c) => c.name),
      timeZone: INDIA_TIMEZONE,
    });

    if (!res.ok) {
      // Clear OTP and any rejected sensitive text immediately so it never lingers on screen
      if (res.reason !== 'empty') {
        setPastedAlertText('');
      }
      setPasteFeedback({
        type: res.reason === 'empty' ? 'warn' : 'err',
        text: getPastedAlertRejectMessage(res.reason, lang),
      });
      return;
    }

    // Discard raw pasted SMS immediately so OTP/account/card/UPI details are never retained
    setPastedAlertText('');

    const { drafts: updated, outcome } = ingestSingleDraftWithOutcome({
      scopeId,
      incoming: res.draft,
      existingExpenses: data.expenses,
    });
    setDrafts(updated);
    onPendingCountChange?.(updated.length);

    const amt = formatMoney(res.draft.amount, currency);
    if (outcome === 'already_approved') {
      setPasteFeedback({
        type: 'warn',
        text:
          lang === 'hi'
            ? 'छोड़ा गया: इस वेरिफ़ाइड पेमेंट रेफ़रेंस वाला खर्च पहले ही मंज़ूर हो चुका है।'
            : lang === 'hg'
              ? 'Skipped: Is verified payment reference ka expense pehle hi approve ho chuka hai.'
              : 'Skipped: A transaction with this verified payment reference was already approved earlier.',
      });
    } else if (outcome === 'merged_verified_ref') {
      setPasteFeedback({
        type: 'ok',
        text:
          lang === 'hi'
            ? `वेरिफ़ाइड पेमेंट रेफ़रेंस से मौजूदा सुझाव (${amt}) में मर्ज हो गया।`
            : lang === 'hg'
              ? `Verified payment reference se existing pending suggestion (${amt}) mein merge ho gaya.`
              : `Merged with an existing pending suggestion (${amt}) using its verified payment reference.`,
      });
    } else if (outcome === 'added_possible_duplicate') {
      setPasteFeedback({
        type: 'warn',
        text:
          lang === 'hi'
            ? `${amt} जोड़ा गया और संभावित डुप्लीकेट चिह्नित किया गया (रेफ़रेंस मैच नहीं मिला)। मंज़ूरी से पहले जांचें।`
            : lang === 'hg'
              ? `${amt} add hua aur possible duplicate flag hua (reference match nahi mila). Approve se pehle review karein.`
              : `Added ${amt} and flagged as a possible duplicate (no matching reference). Review before approving.`,
      });
    } else if (res.draft.dateNeedsConfirmation) {
      setPasteFeedback({
        type: 'warn',
        text:
          lang === 'hi'
            ? `${amt} जोड़ा गया। तारीख अधूरी/अस्पष्ट थी — मंज़ूरी से पहले "तारीख पक्की करें" दबाएं। कच्चा SMS टेक्स्ट हटा दिया गया है।`
            : lang === 'hg'
              ? `${amt} add hua. Date missing/unclear thi — approve se pehle "Date confirm karein". Raw SMS clear ho gaya hai.`
              : `Added ${amt}. Transaction date is missing or incomplete — tap Confirm date before approving. Raw SMS text was discarded.`,
      });
    } else {
      setPasteFeedback({
        type: 'ok',
        text:
          lang === 'hi'
            ? `${amt} रिव्यू लिस्ट में जोड़ा गया। कच्चा SMS टेक्स्ट हटा दिया गया — खर्च जोड़ने के लिए मंज़ूर करें दबाएं।`
            : lang === 'hg'
              ? `${amt} Review list mein add hua. Raw SMS clear ho gaya — expense add karne ke liye Approve tap karein.`
              : `Added ${amt} to Review Transactions. Raw SMS text was discarded — tap Approve to add expense.`,
      });
    }
  };

  const nativeScope = resolveNativeCaptureScope(user?.id ?? null, isGuest);
  const bridgeActive =
    bridgeAvailable &&
    Boolean(
      nativeScope &&
        bridgeStatus?.notificationAccessGranted &&
        bridgeStatus?.listenerEnabled &&
        bridgeStatus?.disclosureConsented,
    );

  return (
    <div className="space-y-4">
      {/* Honest status notice */}
      <div className="pb-card p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 min-w-0">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B]" />
          <div className="text-xs sm:text-sm space-y-1">
            <div className="font-bold">{t(lang, 'reviewStatusTitle')}</div>
            <p className="text-xs text-[var(--pb-text-secondary)]">
              {t(lang, 'reviewStatusDeviceLocal')}{' '}
              <strong>
                {user ? t(lang, 'reviewStatusSignedIn') : t(lang, 'reviewStatusGuest')}
              </strong>
              .{' '}
              {!bridgeAvailable
                ? t(lang, 'reviewStatusWebNote')
                : bridgeActive
                  ? t(lang, 'reviewStatusAndroidOn')
                  : t(lang, 'reviewStatusAndroidOff')}
            </p>
          </div>
        </div>
        {bridgeAvailable ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={syncFromStorageAndBridge}
              className="pb-btn-secondary min-h-[44px] px-3 text-xs"
            >
              <RefreshCw className="h-4 w-4" /> {t(lang, 'reviewRefreshBtn')}
            </button>
            <Link to="/app/settings" className="pb-btn-secondary min-h-[44px] px-3 text-xs">
              {t(lang, 'reviewNotifSettingsBtn')}
            </Link>
          </div>
        ) : null}
      </div>

      {/* Risk-free Paste Bank SMS / Alert card (Web/PWA primary flow + Android, zero SMS permissions) */}
      <div className="pb-card p-4 sm:p-5 space-y-3">
        <div className="flex items-start gap-2.5">
          <ClipboardPaste className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B]" />
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-extrabold">
              {t(lang, 'reviewPasteHeading')}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#065F46] dark:text-emerald-300">
              <span>{t(lang, 'reviewFlowStep1')}</span>
              <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{t(lang, 'reviewFlowStep2')}</span>
              <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{t(lang, 'reviewFlowStep3')}</span>
            </div>
            <p className="text-xs text-[var(--pb-text-secondary)]">
              {t(lang, 'reviewPasteDesc')}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="paste-bank-alert-input"
            className="block text-xs font-bold text-[var(--pb-text-primary)]"
          >
            {t(lang, 'reviewPasteInputLabel')}
          </label>
          <textarea
            id="paste-bank-alert-input"
            rows={3}
            value={pastedAlertText}
            onChange={(e) => {
              setPastedAlertText(e.target.value);
              if (pasteFeedback) setPasteFeedback(null);
            }}
            placeholder="e.g. Rs. 450.00 debited from A/c XXXX1234 to SWIGGY on 12-Dec-2026. UPI Ref 435012345678. Avl Bal Rs. 12,400.00"
            className="pb-input resize-none text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleParsePastedAlert}
            className="pb-btn-primary min-h-[44px] px-4 text-xs sm:text-sm"
          >
            <ClipboardPaste className="h-4 w-4" />
            {t(lang, 'reviewCheckBtn')}
          </button>
          {pastedAlertText ? (
            <button
              type="button"
              onClick={() => {
                setPastedAlertText('');
                setPasteFeedback(null);
              }}
              className="pb-btn-secondary min-h-[44px] px-3 text-xs"
            >
              {t(lang, 'reviewClearTextBtn')}
            </button>
          ) : null}
        </div>

        {pasteFeedback ? (
          <div
            role={pasteFeedback.type === 'err' ? 'alert' : 'status'}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
              pasteFeedback.type === 'ok'
                ? 'border-emerald-200 bg-[#E8F8F0] text-[#065F46] dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                : pasteFeedback.type === 'warn'
                  ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                  : 'border-red-200 bg-red-50 text-[#C2413B] dark:border-red-900 dark:bg-red-950/60 dark:text-red-200'
            }`}
          >
            {pasteFeedback.text}
          </div>
        ) : null}
      </div>

      {/* Bulk actions toolbar */}
      {drafts.length > 0 ? (
        <div className="pb-card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 px-1 text-sm font-semibold">
            <input
              type="checkbox"
              disabled={selectableDrafts.length === 0}
              checked={
                selectableDrafts.length > 0 &&
                effectiveSelectedIds.length === selectableDrafts.length
              }
              onChange={toggleSelectAll}
              className="h-5 w-5 accent-[#087F5B] disabled:opacity-40"
            />
            {t(lang, 'reviewSelectAllLabel')} ({effectiveSelectedIds.length}/{selectableDrafts.length})
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={effectiveSelectedIds.length === 0 || bulkApproving}
              onClick={() => void handleApproveSelected()}
              className="pb-btn-primary min-h-[44px] px-4 text-xs disabled:opacity-50"
            >
              <CheckSquare className="h-4 w-4" />
              {bulkApproving
                ? t(lang, 'reviewApproving')
                : `${t(lang, 'reviewSelectApproveBtn')} (${effectiveSelectedIds.length})`}
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-bold text-[#C2413B] hover:bg-red-50 dark:border-red-900"
            >
              <Trash2 className="h-4 w-4" /> {t(lang, 'reviewClearAllBtn')}
            </button>
          </div>
        </div>
      ) : null}

      {/* Pending suggestions list */}
      {drafts.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={t(lang, 'reviewEmptyTitle')}
          description={
            bridgeAvailable ? t(lang, 'reviewEmptyDescAndroid') : t(lang, 'reviewEmptyDescWeb')
          }
        />
      ) : (
        <ul className="space-y-3">
          {drafts.map((draft) => {
            const selectable = isDraftBulkSelectable(draft);
            const checked = selectable && effectiveSelectedIds.includes(draft.id);
            const isApproving = approvingIds.includes(draft.id);
            const rowErr = rowErrors[draft.id];
            const isMerged = (draft.mergedSources?.length ?? 0) > 1;
            const needsDateConfirm =
              Boolean(draft.dateNeedsConfirmation) || !isValidIsoCalendarDate(draft.date);

            return (
              <li
                key={draft.id}
                className={`pb-card p-4 space-y-3 ${
                  draft.possibleDuplicate || needsDateConfirm
                    ? 'border-amber-300 dark:border-amber-800'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {/* Accessible 44×44 px touch target for row checkbox */}
                    <label
                      className={`-ml-2 -mt-2 flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl ${
                        selectable ? 'cursor-pointer hover:bg-[var(--pb-surface-muted)]' : 'cursor-not-allowed'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!selectable}
                        aria-label={
                          selectable
                            ? `${t(lang, 'reviewSelectAllLabel')}: ${draft.merchant || t(lang, 'reviewUnknownMerchant')} ${formatMoney(draft.amount, currency)}`
                            : `${draft.merchant || t(lang, 'reviewUnknownMerchant')} — ${
                                draft.possibleDuplicate
                                  ? t(lang, 'reviewPossibleDupBadge')
                                  : t(lang, 'reviewConfirmDateBtn')
                              }`
                        }
                        checked={checked}
                        onChange={() => toggleSelect(draft.id)}
                        className="h-5 w-5 shrink-0 accent-[#087F5B] disabled:opacity-40"
                      />
                    </label>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm sm:text-base">
                          {draft.merchant ? (
                            draft.merchant
                          ) : (
                            <span className="italic text-[var(--pb-text-secondary)]">
                              {t(lang, 'reviewUnknownMerchant')}
                            </span>
                          )}
                        </span>
                        {isMerged ? (
                          <span className="rounded bg-[#E8F8F0] px-2 py-0.5 text-[11px] font-bold text-[#065F46] dark:bg-emerald-950/70 dark:text-emerald-200">
                            {t(lang, 'reviewMergedBadge')}
                          </span>
                        ) : null}
                        {draft.possibleDuplicate ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-[#B45309] dark:bg-amber-950/70 dark:text-amber-200">
                            <AlertTriangle className="h-3 w-3" />
                            {t(lang, 'reviewPossibleDupBadge')}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-[var(--pb-text-secondary)]">
                        {draft.sourceLabel} • {getPaymentMethodLabel(draft.paymentMethod, lang)} •{' '}
                        {needsDateConfirm ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-[#92400E] dark:bg-amber-950/70 dark:text-amber-200">
                            {isValidIsoCalendarDate(draft.date)
                              ? `${formatTransactionDateDisplay(draft.date)} — ${t(lang, 'reviewConfirmDateBtn')}`
                              : t(lang, 'reviewConfirmDateBtn')}
                          </span>
                        ) : (
                          <span>{formatTransactionDateDisplay(draft.date)}</span>
                        )}
                      </div>
                      {draft.possibleDuplicate ? (
                        <p className="text-[11px] font-medium text-[#B45309] dark:text-amber-300">
                          {draft.duplicateReason === 'existing_expense'
                            ? t(lang, 'reviewDupExistingHint')
                            : t(lang, 'reviewDupPendingHint')}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-lg font-extrabold tabular-nums">
                    {formatMoney(draft.amount, currency)}
                  </div>
                </div>

                {/* Inline editable category + action buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--pb-border)] pt-3">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={`review-cat-${draft.id}`}
                      className="text-xs font-semibold text-[var(--pb-text-secondary)]"
                    >
                      {t(lang, 'reviewCategoryLabel')}
                    </label>
                    <select
                      id={`review-cat-${draft.id}`}
                      value={draft.category}
                      onChange={(e) => handleCategoryChange(draft.id, e.target.value)}
                      className="pb-input min-h-[44px] w-36 px-2.5 py-1 text-xs font-semibold"
                    >
                      {data.categories.map((cat) => (
                        <option key={cat.id} value={cat.name}>
                          {getCategoryLabel(cat.name, lang)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={(e) => openEditModal(draft, { triggerEl: e.currentTarget })}
                      className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> {t(lang, 'reviewEditBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={isApproving}
                      onClick={() => handleIgnore(draft.id)}
                      className="pb-btn-secondary min-h-[44px] px-3 text-xs text-[var(--pb-text-secondary)]"
                    >
                      <X className="h-3.5 w-3.5" /> {t(lang, 'reviewIgnoreBtn')}
                    </button>
                    {needsDateConfirm ? (
                      <button
                        type="button"
                        disabled={isApproving || bulkApproving}
                        onClick={(e) =>
                          openEditModal(draft, { focusDate: true, triggerEl: e.currentTarget })
                        }
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-100 px-3.5 text-xs font-bold text-[#92400E] hover:bg-amber-200 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-200"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {t(lang, 'reviewConfirmDateBtn')}
                      </button>
                    ) : draft.possibleDuplicate ? (
                      <button
                        type="button"
                        disabled={isApproving || bulkApproving}
                        onClick={(e) => openDuplicateModal(draft, e.currentTarget)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-100 px-3.5 text-xs font-bold text-[#92400E] hover:bg-amber-200 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-200"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {t(lang, 'reviewDupBtn')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isApproving || bulkApproving}
                        onClick={(e) => void handleApproveOne(draft, { triggerEl: e.currentTarget })}
                        className="pb-btn-primary min-h-[44px] px-3.5 text-xs disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {isApproving ? t(lang, 'reviewSaving') : t(lang, 'reviewApproveBtn')}
                      </button>
                    )}
                  </div>
                </div>

                {rowErr ? (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-[#C2413B] dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
                  >
                    <span>{rowErr}</span>
                    <button
                      type="button"
                      disabled={isApproving || bulkApproving}
                      onClick={(e) =>
                        draft.possibleDuplicate
                          ? openDuplicateModal(draft, e.currentTarget)
                          : needsDateConfirm
                            ? openEditModal(draft, { focusDate: true, triggerEl: e.currentTarget })
                            : void handleApproveOne(draft, { triggerEl: e.currentTarget })
                      }
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 text-xs font-bold text-[#C2413B] hover:bg-red-100 disabled:opacity-50 dark:border-red-800 dark:bg-red-950"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> {t(lang, 'retry')}
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Duplicate Review Bottom Sheet (Mobile) / Centered Dialog (Desktop) */}
      {reviewingDuplicateDraft
        ? (() => {
            const matches = findDuplicateMatchesForDraft(
              reviewingDuplicateDraft,
              drafts,
              data.expenses,
            );
            const dupApproving = approvingIds.includes(reviewingDuplicateDraft.id);
            return (
              <div
                className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
                onClick={() => setReviewingDuplicateDraft(null)}
              >
                <div
                  ref={dupDialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="review-dup-modal-title"
                  tabIndex={-1}
                  onClick={(e) => e.stopPropagation()}
                  style={
                    dupViewport.maxHeightPx
                      ? { maxHeight: `${dupViewport.maxHeightPx}px` }
                      : undefined
                  }
                  className="flex w-full max-w-md max-h-[90vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] shadow-2xl"
                >
                  <div className="flex shrink-0 items-center justify-between border-b border-[var(--pb-border)] px-5 py-3.5">
                    <h3
                      id="review-dup-modal-title"
                      className="flex items-center gap-2 text-base font-extrabold"
                    >
                      <AlertTriangle className="h-5 w-5 shrink-0 text-[#B45309]" />
                      {t(lang, 'reviewDupModalTitle')}
                    </h3>
                    <button
                      type="button"
                      aria-label={t(lang, 'reviewCloseBtn')}
                      onClick={() => setReviewingDuplicateDraft(null)}
                      className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3 text-sm">
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs space-y-1 dark:border-amber-800 dark:bg-amber-950/50">
                      <div className="font-bold text-[#92400E] dark:text-amber-200">
                        {t(lang, 'reviewDupCurrentLabel')}
                      </div>
                      <div className="font-extrabold tabular-nums text-sm">
                        {formatMoney(reviewingDuplicateDraft.amount, currency)} •{' '}
                        {reviewingDuplicateDraft.merchant || t(lang, 'reviewUnknownMerchant')}
                      </div>
                      <div className="text-[var(--pb-text-secondary)]">
                        {formatTransactionDateDisplay(reviewingDuplicateDraft.date) ||
                          t(lang, 'reviewConfirmDateBtn')}{' '}
                        • {reviewingDuplicateDraft.sourceLabel}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-bold uppercase tracking-wide text-[var(--pb-text-secondary)]">
                        {t(lang, 'reviewDupMatchesLabel')}
                      </div>
                      {matches.length === 0 ? (
                        <p className="text-xs text-[var(--pb-text-secondary)]">
                          {t(lang, 'reviewDupNoMatches')}
                        </p>
                      ) : (
                        matches.map((m) => (
                          <div
                            key={`${m.kind}-${m.id}`}
                            className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-3 text-xs space-y-1"
                          >
                            <div className="font-bold">
                              {m.kind === 'existing_expense'
                                ? t(lang, 'reviewDupKindExpense')
                                : t(lang, 'reviewDupKindAlert')}
                            </div>
                            <div className="font-extrabold tabular-nums text-sm">
                              {formatMoney(m.amount, currency)} •{' '}
                              {m.merchant || t(lang, 'reviewUnknownMerchant')}
                            </div>
                            <div className="text-[var(--pb-text-secondary)]">
                              {formatTransactionDateDisplay(m.date) ||
                                t(lang, 'reviewConfirmDateBtn')}{' '}
                              • {m.sourceLabel}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {rowErrors[reviewingDuplicateDraft.id] ? (
                      <div
                        role="alert"
                        className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-[#C2413B] dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
                      >
                        {rowErrors[reviewingDuplicateDraft.id]}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-5 py-3 pb-safe-bottom">
                    <button
                      type="button"
                      onClick={() => handleIgnore(reviewingDuplicateDraft.id)}
                      className="pb-btn-secondary min-h-[44px] px-3.5 text-xs text-[#C2413B]"
                    >
                      {t(lang, 'reviewIgnoreDupBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={dupApproving}
                      onClick={() =>
                        void handleApproveOne(reviewingDuplicateDraft, {
                          confirmSeparateExpense: true,
                        })
                      }
                      className="pb-btn-primary min-h-[44px] px-3.5 text-xs disabled:opacity-50"
                    >
                      {dupApproving
                        ? t(lang, 'reviewSaving')
                        : t(lang, 'reviewSaveSeparateBtn')}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()
        : null}

      {/* Edit Draft Bottom Sheet (Mobile, keyboard-safe scrollable) / Centered Dialog (Desktop) */}
      {editingDraft ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
          onClick={() => setEditingDraft(null)}
        >
          <form
            ref={editDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-edit-modal-title"
            tabIndex={-1}
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const calcOnly = evaluateAmountExpression(editRawAmountRef.current, lang);
              if (calcOnly.ok) {
                editRawAmountRef.current = calcOnly.formatted;
                setEditAmount(calcOnly.formatted);
                setEditAmountError(null);
              } else {
                setEditAmountError(calcOnly.error);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            style={
              editViewport.maxHeightPx
                ? { maxHeight: `${editViewport.maxHeightPx}px` }
                : undefined
            }
            className="flex w-full max-w-md max-h-[92vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] shadow-2xl"
          >
            {/* Sticky Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--pb-border)] bg-[var(--pb-surface)] px-5 py-3.5">
              <h3 id="review-edit-modal-title" className="text-lg font-extrabold">
                {t(lang, 'reviewEditModalTitle')}
              </h3>
              <button
                type="button"
                aria-label={t(lang, 'reviewCloseBtn')}
                onClick={() => setEditingDraft(null)}
                className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div>
                <label htmlFor="review-edit-amount" className="mb-1 block text-xs font-semibold">
                  {t(lang, 'amountLabel')}
                </label>
                <AmountCalculatorInput
                  id="review-edit-amount"
                  variant="form"
                  value={editAmount}
                  onChangeValue={setEditAmount}
                  error={editAmountError}
                  onChangeError={setEditAmountError}
                  lang={lang}
                  currency={currency}
                  inputRef={editAmountInputRef}
                  rawValueRef={editRawAmountRef}
                />
              </div>

              <div>
                <label htmlFor="review-edit-merchant" className="mb-1 block text-xs font-semibold">
                  {t(lang, 'reviewMerchantLabel')}
                </label>
                <input
                  id="review-edit-merchant"
                  type="text"
                  value={editMerchant}
                  onChange={(e) => setEditMerchant(e.target.value)}
                  placeholder="e.g. Local Kirana, Swiggy"
                  className="pb-input"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="review-edit-category" className="mb-1 block text-xs font-semibold">
                    {t(lang, 'categoryLabel')}
                  </label>
                  <select
                    id="review-edit-category"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="pb-input"
                  >
                    {data.categories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {getCategoryLabel(cat.name, lang)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="review-edit-method" className="mb-1 block text-xs font-semibold">
                    {t(lang, 'paymentMethodLabel')}
                  </label>
                  <select
                    id="review-edit-method"
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value as PaymentMethod)}
                    className="pb-input"
                  >
                    {PAYMENT_METHODS.slice(0, 5).map((pm) => (
                      <option key={pm.id} value={pm.id}>
                        {getPaymentMethodLabel(pm.id, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="review-edit-date" className="text-xs font-semibold">
                      {t(lang, 'reviewTxDateLabel')}
                    </label>
                    {editingDraft.dateNeedsConfirmation ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditDate(todayIso(INDIA_TIMEZONE));
                          setEditDateError(null);
                        }}
                        className="text-[11px] font-bold text-[#087F5B] hover:underline"
                      >
                        {t(lang, 'reviewUseTodayIst')}
                      </button>
                    ) : null}
                  </div>
                  <input
                    ref={editDateInputRef}
                    id="review-edit-date"
                    type="date"
                    required
                    aria-invalid={Boolean(editDateError)}
                    value={editDate}
                    onChange={(e) => {
                      setEditDate(e.target.value);
                      if (editDateError && isValidIsoCalendarDate(e.target.value)) {
                        setEditDateError(null);
                      }
                    }}
                    className={`pb-input ${editDateError ? 'border-amber-500' : ''}`}
                  />
                  {editDateError ? (
                    <p
                      role="alert"
                      className="mt-1 text-[11px] font-semibold text-[#B45309] dark:text-amber-300"
                    >
                      {editDateError}
                    </p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="review-edit-notes" className="mb-1 block text-xs font-semibold">
                    {t(lang, 'reviewNotesLabel')}
                  </label>
                  <input
                    id="review-edit-notes"
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder={t(lang, 'reviewNotesPlaceholder')}
                    className="pb-input"
                  />
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-5 py-3 pb-safe-bottom">
              <button
                type="button"
                onClick={() => setEditingDraft(null)}
                className="pb-btn-secondary min-h-[44px] px-4 text-sm"
              >
                {t(lang, 'cancelEditBtn')}
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="pb-btn-primary min-h-[44px] px-4 text-sm"
              >
                {t(lang, 'reviewUpdateBtn')}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
