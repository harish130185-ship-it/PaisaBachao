import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Pencil, Trash2, X } from 'lucide-react';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { formatExpenseTime, formatIndianDate, formatMoney } from '@/lib/format';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import { isLinkedUdharExpense } from '@/lib/udharAccounting';
import type { CurrencyCode, ExpenseEntry, LanguageCode } from '@/types/domain';

interface ExpenseRowDetailSheetProps {
  expense: ExpenseEntry | null;
  lang: LanguageCode;
  currency: CurrencyCode;
  timeZone: string;
  onClose: () => void;
  onEdit: (expense: ExpenseEntry) => void;
  onDelete: (expense: ExpenseEntry) => void;
  deleting?: boolean;
}

export const ExpenseRowDetailSheet: React.FC<ExpenseRowDetailSheetProps> = ({
  expense,
  lang,
  currency,
  timeZone,
  onClose,
  onEdit,
  onDelete,
  deleting = false,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const { maxHeightPx } = useAccessibleDialog({
    open: Boolean(expense),
    dialogRef,
    onClose,
  });

  if (!expense) return null;

  const tx = expense.transactionType ?? 'expense';
  const isRefund = tx === 'refund';
  const isUdharLinked = isLinkedUdharExpense(expense);
  const isTransfer = tx === 'transfer' || tx === 'cc_payment';
  const isNonSpend =
    isTransfer || tx === 'goal_contribution' || tx === 'loan_given' || tx === 'loan_received' || tx === 'loan_repayment';

  const typeLabel =
    tx === 'refund'
      ? t(lang, 'refundBadge')
      : tx === 'transfer'
        ? t(lang, 'transferBadge')
        : tx === 'cc_payment'
          ? 'CC Bill Payment'
          : tx === 'goal_contribution'
            ? 'Goal Contribution'
            : tx === 'loan_given'
              ? 'Udhar Given'
              : tx === 'loan_received'
                ? 'Udhar Received'
                : tx === 'loan_repayment'
                  ? 'Udhar Repayment'
                  : tx === 'interest'
                    ? 'Interest'
                    : t(lang, 'expenseBadge');

  const amountPrefix = isRefund ? '+' : isNonSpend ? '⇄ ' : '−';
  const amountColor = isRefund
    ? 'text-[#087F5B] dark:text-emerald-300'
    : isNonSpend
      ? 'text-[var(--pb-info)]'
      : 'text-[var(--pb-expense)]';

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-detail-title"
        tabIndex={-1}
        style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
        className="w-full max-w-md overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-4 sm:p-5 pb-safe-bottom shadow-2xl space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-[var(--pb-border)] pb-2.5">
          <div className="min-w-0">
            <h2 id="expense-detail-title" className="pb-heading-section">
              {t(lang, 'detailsTitle')}
            </h2>
            <p className="pb-secondary-text">
              {formatIndianDate(expense.date, timeZone)}
              {formatExpenseTime(expense, timeZone)
                ? ` · ${formatExpenseTime(expense, timeZone)}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'closeBtn')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--pb-surface-muted)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--pb-surface-muted)] px-3.5 py-3">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-bold ${
              isRefund
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                : isNonSpend
                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
            }`}
          >
            {typeLabel}
          </span>
          <span className={`text-xl font-extrabold tabular-nums whitespace-nowrap ${amountColor}`}>
            {amountPrefix}
            {formatMoney(expense.amount, currency)}
          </span>
        </div>

        <dl className="divide-y divide-[var(--pb-border)] text-sm">
          <div className="flex justify-between gap-3 py-2">
            <dt className="pb-secondary-text shrink-0">Description</dt>
            <dd className="text-right font-semibold break-words min-w-0">{expense.description}</dd>
          </div>
          <div className="flex justify-between gap-3 py-2">
            <dt className="pb-secondary-text shrink-0">{t(lang, 'categoryLabel')}</dt>
            <dd className="text-right font-medium">{getCategoryLabel(expense.category, lang)}</dd>
          </div>
          <div className="flex justify-between gap-3 py-2">
            <dt className="pb-secondary-text shrink-0">{t(lang, 'paymentMethodLabel')}</dt>
            <dd className="text-right font-medium">
              {getPaymentMethodLabel(expense.paymentMethod || 'other', lang)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 py-2">
            <dt className="pb-secondary-text shrink-0">Member</dt>
            <dd className="text-right font-medium">{expense.memberLabel || 'Me'}</dd>
          </div>
          <div className="flex justify-between gap-3 py-2">
            <dt className="pb-secondary-text shrink-0">Visibility</dt>
            <dd className="text-right font-medium capitalize">{expense.visibility}</dd>
          </div>
          {expense.notes ? (
            <div className="flex justify-between gap-3 py-2">
              <dt className="pb-secondary-text shrink-0">Notes</dt>
              <dd className="text-right break-words min-w-0">{expense.notes}</dd>
            </div>
          ) : null}
          {expense.dealSavedAmount && expense.dealSavedAmount > 0 ? (
            <div className="flex justify-between gap-3 py-2">
              <dt className="pb-secondary-text shrink-0">Deal Saved</dt>
              <dd className="text-right font-semibold text-[#087F5B]">
                {formatMoney(expense.dealSavedAmount, currency)}
              </dd>
            </div>
          ) : null}
          {expense.isRecurring ? (
            <div className="flex justify-between gap-3 py-2">
              <dt className="pb-secondary-text shrink-0">Recurring</dt>
              <dd className="text-right capitalize">
                {expense.recurrenceInterval || 'yes'}
                {expense.nextDueDate ? ` (next ${formatIndianDate(expense.nextDueDate, timeZone)})` : ''}
              </dd>
            </div>
          ) : null}
          {expense.syncStatus === 'pending' ? (
            <div className="flex justify-between gap-3 py-2">
              <dt className="pb-secondary-text shrink-0">Sync</dt>
              <dd className="text-right font-bold text-[#B45309]">{t(lang, 'waitingInternet')}</dd>
            </div>
          ) : null}
        </dl>

        {isUdharLinked ? (
          <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <div className="flex items-center gap-1.5 font-bold">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t(lang, 'udharProtectedNotice')}</span>
            </div>
            <Link
              to="/app/accounts?tab=udhar"
              onClick={onClose}
              className="pb-btn-primary w-full text-xs"
            >
              {t(lang, 'manageInUdharBtn')}
            </Link>
          </div>
        ) : (
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(expense);
              }}
              className="pb-btn-secondary flex-1"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {t(lang, 'editBtn')}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                onClose();
                onDelete(expense);
              }}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--pb-radius-btn)] border border-red-200 px-3 text-sm font-bold text-[#C2413B] hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-4 w-4" />
              {t(lang, 'deleteBtn')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
