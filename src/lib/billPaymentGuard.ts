import type { BillReminder, BillPaymentRecord } from '@/types/domain';
import { advanceDueDateSafe, type GenericSyncOutboxItem } from './cloudSyncHelpers';

export type BillPaymentBlockReason =
  | 'in_progress'
  | 'payment_pending'
  | 'already_paid_installment'
  | 'already_paid_today';

export interface BillPaymentEligibility {
  allowed: boolean;
  reason?: BillPaymentBlockReason;
  installmentKey: string;
}

/**
 * Returns true when this bill reminder already has a recorded payment on `localTodayIso`
 * (using the account's local calendar date YYYY-MM-DD).
 */
export function isBillPaidOnDate(
  bill: Pick<BillReminder, 'lastPaidDate' | 'paymentHistory'>,
  localTodayIso: string,
): boolean {
  if (!localTodayIso) return false;
  if (bill.lastPaidDate === localTodayIso) return true;
  return (bill.paymentHistory ?? []).some((rec) => rec.paidDate === localTodayIso);
}

/**
 * Returns bill reminder IDs that have an unsynced atomic payment queued in the V4 outbox.
 */
export function getPendingPayBillIds(outbox: GenericSyncOutboxItem[]): string[] {
  const ids = new Set<string>();
  for (const item of outbox) {
    if (item.table === 'bill_reminders' && item.op === 'pay_bill_atomic') {
      ids.add(item.targetId);
    }
  }
  return Array.from(ids);
}

/**
 * Shared guard enforced by BillsPage UI, DataContext (cloud/offline/guest), and unit tests:
 * - Blocks double-tap while saving (`in_progress`).
 * - Blocks retrying while an atomic payment is queued offline (`payment_pending`).
 * - Blocks re-paying an already-paid installment (`already_paid_installment`).
 * - Blocks paying the next installment of a recurring bill on the same local calendar day (`already_paid_today`).
 */
export function canMarkBillPaid(
  bill: BillReminder,
  localTodayIso: string,
  payingBillIds: Iterable<string> = [],
  pendingPayBillIds: Iterable<string> = [],
): BillPaymentEligibility {
  const installmentKey = `${bill.id}:${bill.dueDate}`;
  for (const id of payingBillIds) {
    if (id === bill.id) return { allowed: false, reason: 'in_progress', installmentKey };
  }
  for (const id of pendingPayBillIds) {
    if (id === bill.id) return { allowed: false, reason: 'payment_pending', installmentKey };
  }
  if (
    bill.isPaid ||
    bill.lastPaidInstallmentKey === installmentKey ||
    (bill.paymentHistory ?? []).some((h) => h.installmentKey === installmentKey)
  ) {
    return { allowed: false, reason: 'already_paid_installment', installmentKey };
  }
  if (isBillPaidOnDate(bill, localTodayIso)) {
    return { allowed: false, reason: 'already_paid_today', installmentKey };
  }
  return { allowed: true, installmentKey };
}

/**
 * Pure local transition used by Guest Mode after any linked expense has already succeeded.
 * Never mutates the input bill; preserves anchorDayOfMonth (e.g. Jan 31 -> Feb 28 -> Mar 31).
 */
export function applyLocalBillPayment(
  bill: BillReminder,
  params: {
    paidDate: string;
    expenseId: string | null;
    paymentRecId?: string;
    syncStatus?: BillReminder['syncStatus'];
  },
): BillReminder {
  const installmentKey = `${bill.id}:${bill.dueDate}`;
  const anchorDay =
    bill.anchorDayOfMonth ?? (Number(bill.dueDate.slice(8, 10)) || null);
  const paymentRec: BillPaymentRecord = {
    id: params.paymentRecId || `bp-${installmentKey}`,
    paidDate: params.paidDate,
    amount: bill.amount,
    expenseId: params.expenseId,
    installmentKey,
  };
  const nextHistory = [paymentRec, ...(bill.paymentHistory ?? [])];

  let nextDueDate = bill.dueDate;
  let nextPaidState = true;
  if (bill.frequency !== 'one-time') {
    nextDueDate = advanceDueDateSafe(bill.dueDate, bill.frequency, anchorDay);
    nextPaidState = false;
  }

  return {
    ...bill,
    isPaid: nextPaidState,
    dueDate: nextDueDate,
    anchorDayOfMonth: anchorDay,
    lastPaidDate: params.paidDate,
    lastPaidInstallmentKey: installmentKey,
    linkedExpenseId: params.expenseId,
    paymentHistory: nextHistory,
    ...(params.syncStatus ? { syncStatus: params.syncStatus } : {}),
  };
}
