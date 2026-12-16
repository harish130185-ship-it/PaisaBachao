import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ClipboardPaste,
  Edit3,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AmountCalculatorInput } from '@/components/expenses/AmountCalculatorInput';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { evaluateAmountExpression } from '@/lib/amountCalculator';
import {
  drainAndroidPendingSuggestions,
  getAndroidBridgeStatus,
  isAndroidNotificationBridgeAvailable,
  setAndroidActiveProfileScope,
} from '@/lib/androidBridge';
import { formatMoney } from '@/lib/format';
import { getCategoryLabel, getPaymentMethodLabel } from '@/lib/i18n';
import {
  flagDraftsAgainstExistingExpenses,
  parsePastedBankAlertText,
  type ReviewTransactionDraft,
} from '@/lib/paymentNotificationParser';
import {
  approveReviewDraft,
  clearReviewDataForScope,
  ignoreDraftInStore,
  ingestSanitizedDraftsForScope,
  ingestSingleDraftWithOutcome,
  loadReviewDrafts,
  updateDraftInStore,
} from '@/lib/reviewTransactionsStore';
import { PAYMENT_METHODS, type PaymentMethod } from '@/types/domain';

interface ReviewTransactionsPanelProps {
  onPendingCountChange?: (count: number) => void;
}

function formatAlertTime(iso: string, timeZone = 'Asia/Kolkata'): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    });
  } catch {
    return iso;
  }
}

export const ReviewTransactionsPanel: React.FC<ReviewTransactionsPanelProps> = ({
  onPendingCountChange,
}) => {
  const { user } = useAuth();
  const { data, addExpense, pushToast } = useData();
  const scopeId = user?.id ?? 'guest';
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone || 'Asia/Kolkata';

  const bridgeAvailable = isAndroidNotificationBridgeAvailable();
  const inFlightApproveRef = useRef<Set<string>>(new Set());

  const [drafts, setDrafts] = useState<ReviewTransactionDraft[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [approvingIds, setApprovingIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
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
  const [editMethod, setEditMethod] = useState<PaymentMethod>('upi');
  const [editNotes, setEditNotes] = useState('');

  const syncFromStorageAndBridge = useCallback(() => {
    if (bridgeAvailable) {
      setAndroidActiveProfileScope(scopeId);
      setBridgeStatus(getAndroidBridgeStatus());
      const incoming = drainAndroidPendingSuggestions();
      if (incoming.length > 0) {
        const updated = ingestSanitizedDraftsForScope({
          scopeId,
          incoming,
          existingExpenses: data.expenses,
        });
        setDrafts(updated);
        onPendingCountChange?.(updated.length);
        return;
      }
    }
    const local = flagDraftsAgainstExistingExpenses(loadReviewDrafts(scopeId), data.expenses);
    setDrafts(local);
    onPendingCountChange?.(local.length);
  }, [bridgeAvailable, scopeId, data.expenses, onPendingCountChange]);

  useEffect(() => {
    setSelectedIds([]);
    setRowErrors({});
    setEditingDraft(null);
    setPastedAlertText('');
    setPasteFeedback(null);
    syncFromStorageAndBridge();
  }, [scopeId, syncFromStorageAndBridge]);

  useEffect(() => {
    if (!bridgeAvailable) return;
    const onResume = () => syncFromStorageAndBridge();
    window.addEventListener('paisabachao-android-resume', onResume);
    window.addEventListener('focus', onResume);
    return () => {
      window.removeEventListener('paisabachao-android-resume', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, [bridgeAvailable, syncFromStorageAndBridge]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === drafts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(drafts.map((d) => d.id));
    }
  };

  const handleCategoryChange = (draftId: string, nextCat: string) => {
    const updated = updateDraftInStore(scopeId, draftId, { category: nextCat });
    setDrafts(updated);
  };

  const handleIgnore = (draftId: string) => {
    const updated = ignoreDraftInStore(scopeId, draftId);
    setDrafts(updated);
    setSelectedIds((prev) => prev.filter((id) => id !== draftId));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[draftId];
      return next;
    });
    onPendingCountChange?.(updated.length);
  };

  const handleClearAll = () => {
    clearReviewDataForScope(scopeId);
    setDrafts([]);
    setSelectedIds([]);
    setRowErrors({});
    onPendingCountChange?.(0);
    pushToast('All pending suggestions cleared.', 'info');
  };

  const handleApproveOne = async (draft: ReviewTransactionDraft) => {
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
      });
      setDrafts(res.remainingDrafts);
      onPendingCountChange?.(res.remainingDrafts.length);
      if (res.ok) {
        setSelectedIds((prev) => prev.filter((id) => id !== draft.id));
        pushToast(
          res.alreadySaved
            ? 'Already saved earlier — removed duplicate suggestion.'
            : `Approved ${formatMoney(draft.amount, currency)} into Expenses.`,
          'success',
        );
      } else {
        setRowErrors((prev) => ({
          ...prev,
          [draft.id]: res.error || 'Save failed. Entry kept in Review Transactions.',
        }));
      }
    } finally {
      setApprovingIds((prev) => prev.filter((id) => id !== draft.id));
    }
  };

  const handleApproveSelected = async () => {
    const targets = drafts.filter((d) => selectedIds.includes(d.id));
    if (targets.length === 0 || bulkApproving) return;
    setBulkApproving(true);
    let approvedCount = 0;
    let failedCount = 0;
    try {
      for (const draft of targets) {
        const res = await approveReviewDraft({
          draft,
          scopeId,
          memberLabel: data.localFamilyLabels[0] || 'Me',
          existingExpenses: data.expenses,
          addExpense,
          inFlightIds: inFlightApproveRef.current,
        });
        setDrafts(res.remainingDrafts);
        onPendingCountChange?.(res.remainingDrafts.length);
        if (res.ok) {
          approvedCount += 1;
          setSelectedIds((prev) => prev.filter((id) => id !== draft.id));
        } else {
          failedCount += 1;
          setRowErrors((prev) => ({
            ...prev,
            [draft.id]: res.error || 'Save failed. Kept for retry.',
          }));
        }
      }
      if (approvedCount > 0) {
        pushToast(`Approved ${approvedCount} transaction(s) into Expenses.`, 'success');
      }
      if (failedCount > 0) {
        pushToast(`${failedCount} entry(ies) failed to save and stayed in Review Transactions.`, 'error');
      }
    } finally {
      setBulkApproving(false);
    }
  };

  const openEditModal = (draft: ReviewTransactionDraft) => {
    const amtStr = draft.amount.toFixed(2);
    editRawAmountRef.current = amtStr;
    setEditAmount(amtStr);
    setEditAmountError(null);
    setEditMerchant(draft.merchant);
    setEditCategory(draft.category);
    setEditDate(draft.date);
    setEditMethod(draft.paymentMethod);
    setEditNotes(draft.notes ?? '');
    setEditingDraft(draft);
  };

  const handleSaveEdit = () => {
    if (!editingDraft) return;
    const calc = evaluateAmountExpression(editRawAmountRef.current, lang);
    if (!calc.ok) {
      setEditAmountError(calc.error);
      return;
    }
    const updated = updateDraftInStore(scopeId, editingDraft.id, {
      amount: calc.value,
      merchant: editMerchant.trim().slice(0, 48),
      category: editCategory,
      date: editDate || editingDraft.date,
      paymentMethod: editMethod,
      notes: editNotes.trim() || undefined,
    });
    setDrafts(updated);
    setEditingDraft(null);
    pushToast('Suggestion updated (not yet saved as an expense until approved).', 'info');
  };

  const handleParsePastedAlert = () => {
    const res = parsePastedBankAlertText({
      text: pastedAlertText,
      availableCategories: data.categories.map((c) => c.name),
      timeZone: tz,
    });

    if (!res.ok) {
      setPasteFeedback({
        type: res.reason === 'empty' ? 'warn' : 'err',
        text: res.message,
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

    if (outcome === 'already_approved') {
      setPasteFeedback({
        type: 'warn',
        text: 'Skipped: A transaction with this verified payment reference was already approved earlier.',
      });
    } else if (outcome === 'merged_verified_ref') {
      setPasteFeedback({
        type: 'ok',
        text: `Merged with an existing pending suggestion (${formatMoney(res.draft.amount, currency)}) using its verified payment reference.`,
      });
    } else if (outcome === 'added_possible_duplicate') {
      setPasteFeedback({
        type: 'warn',
        text: `Added ${formatMoney(res.draft.amount, currency)} and flagged as a possible duplicate (no matching reference). Review before approving.`,
      });
    } else {
      setPasteFeedback({
        type: 'ok',
        text: `Added ${formatMoney(res.draft.amount, currency)} to Review Transactions. Raw SMS text was discarded — tap Approve to save as an expense.`,
      });
    }
  };

  const bridgeActive =
    bridgeAvailable &&
    Boolean(bridgeStatus?.notificationAccessGranted && bridgeStatus?.listenerEnabled && bridgeStatus?.disclosureConsented);

  return (
    <div className="space-y-4">
      {/* Honest status notice */}
      <div className="pb-card p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 min-w-0">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B]" />
          <div className="text-xs sm:text-sm space-y-1">
            <div className="font-bold">
              Nothing here affects your budget, reports, or Supabase until you approve it.
            </div>
            <p className="text-xs text-[var(--pb-text-secondary)]">
              Drafts stay strictly on this device for your current{' '}
              <strong>{user ? 'signed-in account' : 'Guest profile'}</strong>.
              {!bridgeAvailable
                ? ' Automatic detection requires the PaisaBachao Android app — web browsers cannot read payment notifications.'
                : bridgeActive
                  ? ' Android payment notification detection is active for your selected apps only.'
                  : ' Android payment notification detection is currently OFF or permission is not granted.'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {bridgeAvailable ? (
            <button
              type="button"
              onClick={syncFromStorageAndBridge}
              className="pb-btn-secondary min-h-[44px] px-3 text-xs"
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
          ) : null}
          <Link to="/app/settings" className="pb-btn-secondary min-h-[44px] px-3 text-xs">
            Notification Settings
          </Link>
        </div>
      </div>

      {/* Risk-free Paste Bank SMS / Alert card (Web/PWA + Android, zero SMS permissions) */}
      <div className="pb-card p-4 sm:p-5 space-y-3">
        <div className="flex items-start gap-2.5">
          <ClipboardPaste className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B]" />
          <div className="space-y-0.5">
            <h2 className="text-sm sm:text-base font-extrabold">
              {lang === 'hi'
                ? 'बैंक SMS / पेमेंट अलर्ट पेस्ट करें (कोई परमिशन नहीं)'
                : lang === 'hg'
                  ? 'Bank SMS / Alert Paste Karein (Zero SMS Permission)'
                  : 'Paste Bank SMS / Payment Alert (No SMS Permission Needed)'}
            </h2>
            <p className="text-xs text-[var(--pb-text-secondary)]">
              {lang === 'hi'
                ? 'टेक्स्ट सिर्फ़ इसी डिवाइस पर पढ़ा जाता है। OTP, अकाउंट/कार्ड नंबर, पूरा UPI ID और कच्चा SMS टेक्स्ट सेव या अपलोड नहीं होता।'
                : lang === 'hg'
                  ? 'Text sirf isi device par parse hota hai. Raw SMS, OTP, account/card number aur full UPI ID store ya upload nahi hote.'
                  : 'Parsed strictly on your device. Raw SMS text, OTPs, account/card numbers, and full UPI IDs are discarded immediately and never stored or uploaded.'}
            </p>
          </div>
        </div>

        <textarea
          id="paste-bank-alert-input"
          rows={3}
          value={pastedAlertText}
          onChange={(e) => {
            setPastedAlertText(e.target.value);
            if (pasteFeedback) setPasteFeedback(null);
          }}
          placeholder="e.g. Rs. 450.00 debited from A/c XXXX1234 to SWIGGY on 16-Dec-2026. UPI Ref 435012345678. Avl Bal Rs. 12,400.00"
          className="pb-input resize-none text-sm"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleParsePastedAlert}
            className="pb-btn-primary min-h-[44px] px-4 text-xs sm:text-sm"
          >
            <ClipboardPaste className="h-4 w-4" />
            Add to Review List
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
              Clear text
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
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={selectedIds.length === drafts.length && drafts.length > 0}
              onChange={toggleSelectAll}
              className="h-4 w-4 accent-[#087F5B]"
            />
            Select all ({selectedIds.length}/{drafts.length})
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={selectedIds.length === 0 || bulkApproving}
              onClick={() => void handleApproveSelected()}
              className="pb-btn-primary min-h-[44px] px-4 text-xs disabled:opacity-50"
            >
              <CheckSquare className="h-4 w-4" />
              {bulkApproving
                ? 'Approving...'
                : `Select & Approve (${selectedIds.length})`}
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-bold text-[#C2413B] hover:bg-red-50 dark:border-red-900"
            >
              <Trash2 className="h-4 w-4" /> Clear all
            </button>
          </div>
        </div>
      ) : null}

      {/* Pending suggestions list */}
      {drafts.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No pending transactions to review"
          description={
            bridgeAvailable
              ? 'When a clear, successful outgoing payment alert arrives from one of your selected payment or bank apps, it will appear here for review before being added as an expense.'
              : 'No payment suggestions are pending. Automatic detection runs only on the PaisaBachao Android app after you opt in and grant Notification Access in Settings.'
          }
        />
      ) : (
        <ul className="space-y-3">
          {drafts.map((draft) => {
            const checked = selectedIds.includes(draft.id);
            const isApproving = approvingIds.includes(draft.id);
            const rowErr = rowErrors[draft.id];
            const isMerged = (draft.mergedSources?.length ?? 0) > 1;

            return (
              <li
                key={draft.id}
                className={`pb-card p-4 space-y-3 ${
                  draft.possibleDuplicate
                    ? 'border-amber-300 dark:border-amber-800'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Select ${draft.merchant || 'payment'} ${formatMoney(draft.amount, currency)}`}
                      checked={checked}
                      onChange={() => toggleSelect(draft.id)}
                      className="mt-1 h-5 w-5 shrink-0 accent-[#087F5B]"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm sm:text-base">
                          {draft.merchant ? (
                            draft.merchant
                          ) : (
                            <span className="italic text-[var(--pb-text-secondary)]">
                              Unknown merchant (tap Edit)
                            </span>
                          )}
                        </span>
                        {isMerged ? (
                          <span className="rounded bg-[#E8F8F0] px-2 py-0.5 text-[11px] font-bold text-[#065F46] dark:bg-emerald-950/70 dark:text-emerald-200">
                            Merged via verified reference
                          </span>
                        ) : null}
                        {draft.possibleDuplicate ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-[#B45309] dark:bg-amber-950/70 dark:text-amber-200">
                            <AlertTriangle className="h-3 w-3" />
                            Possible duplicate
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-[var(--pb-text-secondary)]">
                        {draft.sourceLabel} • {getPaymentMethodLabel(draft.paymentMethod, lang)} •{' '}
                        {formatAlertTime(draft.occurredAt, tz)}
                      </div>
                      {draft.possibleDuplicate ? (
                        <p className="text-[11px] font-medium text-[#B45309] dark:text-amber-300">
                          {draft.duplicateReason === 'existing_expense'
                            ? 'Matches the amount and date of an existing expense — verify before approving.'
                            : 'Same amount detected without a matching reference — not auto-merged. Check before approving.'}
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
                      Category:
                    </label>
                    <select
                      id={`review-cat-${draft.id}`}
                      value={draft.category}
                      onChange={(e) => handleCategoryChange(draft.id, e.target.value)}
                      className="pb-input min-h-[40px] w-36 px-2.5 py-1 text-xs font-semibold"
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
                      onClick={() => openEditModal(draft)}
                      className="pb-btn-secondary min-h-[42px] px-3 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      disabled={isApproving}
                      onClick={() => handleIgnore(draft.id)}
                      className="pb-btn-secondary min-h-[42px] px-3 text-xs text-[var(--pb-text-secondary)]"
                    >
                      <X className="h-3.5 w-3.5" /> Ignore
                    </button>
                    <button
                      type="button"
                      disabled={isApproving || bulkApproving}
                      onClick={() => void handleApproveOne(draft)}
                      className="pb-btn-primary min-h-[42px] px-3.5 text-xs disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {isApproving ? 'Saving...' : 'Approve'}
                    </button>
                  </div>
                </div>

                {rowErr ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-[#C2413B] dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
                  >
                    {rowErr}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Edit Draft Modal */}
      {editingDraft ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Suggested Transaction"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
          onClick={() => setEditingDraft(null)}
        >
          <form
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
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">Edit Suggestion</h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditingDraft(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label htmlFor="review-edit-amount" className="mb-1 block text-xs font-semibold">
                Amount ({currency === 'USD' ? '$' : '₹'})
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
                rawValueRef={editRawAmountRef}
              />
            </div>

            <div>
              <label htmlFor="review-edit-merchant" className="mb-1 block text-xs font-semibold">
                Merchant / Description (leave blank if unknown)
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
                  Category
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
                  Payment Method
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
                <label htmlFor="review-edit-date" className="mb-1 block text-xs font-semibold">
                  Date
                </label>
                <input
                  id="review-edit-date"
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div>
                <label htmlFor="review-edit-notes" className="mb-1 block text-xs font-semibold">
                  Notes (optional)
                </label>
                <input
                  id="review-edit-notes"
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Optional note"
                  className="pb-input"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingDraft(null)}
                className="pb-btn-secondary text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="pb-btn-primary text-sm"
              >
                Update Suggestion
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
