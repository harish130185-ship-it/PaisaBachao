import type {
  ExpenseEntry,
  PaymentMethod,
  UdharEntry,
  UdharRepayment,
} from '@/types/domain';
import {
  addMoney,
  fromPaise,
  isOutgoingLoanRepayment,
  toPaise,
  UDHAR_REPAY_IN_MARKER,
  UDHAR_REPAY_OUT_MARKER,
} from './finance';
import { formatMoneyClean } from './format';

export { isOutgoingLoanRepayment, UDHAR_REPAY_IN_MARKER, UDHAR_REPAY_OUT_MARKER };

export interface UdharRepaymentValidation {
  ok: boolean;
  remainingAmount: number;
  remainingPaise: number;
  amountPaise: number;
  error?: string;
}

/**
 * Returns remaining principal balance in paise (never negative).
 */
export function getUdharOutstandingPaise(
  entry: Pick<UdharEntry, 'principalAmount' | 'repaidAmount' | 'status'>,
): number {
  if (entry.status === 'settled') return 0;
  return Math.max(0, toPaise(entry.principalAmount) - toPaise(entry.repaidAmount));
}

/**
 * Strictly validates a principal repayment against the current outstanding balance.
 * Rejects zero/negative/non-finite amounts, already-settled entries, and any overpayment.
 */
export function validateUdharRepayment(params: {
  entry: Pick<UdharEntry, 'principalAmount' | 'repaidAmount' | 'status' | 'personName'>;
  amount: number;
  currency?: 'INR' | 'USD';
}): UdharRepaymentValidation {
  const { entry, amount, currency = 'INR' } = params;
  const remainingPaise = getUdharOutstandingPaise(entry);
  const remainingAmount = fromPaise(remainingPaise);

  if (!Number.isFinite(amount) || toPaise(amount) <= 0) {
    return {
      ok: false,
      remainingAmount,
      remainingPaise,
      amountPaise: 0,
      error: 'Repayment amount must be greater than zero.',
    };
  }
  const amountPaise = toPaise(amount);
  if (remainingPaise <= 0) {
    return {
      ok: false,
      remainingAmount: 0,
      remainingPaise: 0,
      amountPaise,
      error: `Udhar with ${entry.personName} is already fully settled.`,
    };
  }
  if (amountPaise > remainingPaise) {
    return {
      ok: false,
      remainingAmount,
      remainingPaise,
      amountPaise,
      error: `Repayment (${formatMoneyClean(fromPaise(amountPaise), currency)}) exceeds outstanding balance (${formatMoneyClean(remainingAmount, currency)}).`,
    };
  }

  return {
    ok: true,
    remainingAmount,
    remainingPaise,
    amountPaise,
  };
}

export function buildUdharPrincipalExpense(params: {
  udhar: UdharEntry;
  expenseId: string;
  memberLabel: string;
  syncStatus: ExpenseEntry['syncStatus'];
  createdAt?: string;
}): ExpenseEntry {
  const { udhar, expenseId, memberLabel, syncStatus, createdAt } = params;
  const mutKey = udhar.clientMutationId || `udhar-${udhar.id}`;
  const isGiven = udhar.direction === 'given';
  return {
    id: expenseId,
    description: isGiven
      ? `Udhar given to ${udhar.personName}`
      : `Udhar received from ${udhar.personName}`,
    amount: fromPaise(toPaise(udhar.principalAmount)),
    category: 'Udhar',
    memberLabel: memberLabel || 'Me',
    date: udhar.entryDate,
    visibility: 'private',
    isRecurring: false,
    paymentMethod: udhar.paymentMethod ?? 'upi',
    transactionType: isGiven ? 'loan_given' : 'loan_received',
    accountId: udhar.accountId ?? null,
    personName: udhar.personName,
    entrySource: 'manual',
    udharEntryId: udhar.id,
    notes: udhar.notes
      ? `${udhar.notes} [udhar:${udhar.id}]`
      : `Linked Udhar principal [udhar:${udhar.id}]`,
    clientMutationId: `udhar-init-${mutKey}`,
    createdAt: createdAt || new Date().toISOString(),
    syncStatus,
  };
}

export function buildUdharRepaymentExpense(params: {
  udhar: UdharEntry;
  repaymentId: string;
  repaymentMutationId: string;
  expenseId: string;
  amount: number;
  date: string;
  accountId?: string | null;
  paymentMethod?: PaymentMethod;
  note?: string;
  memberLabel: string;
  syncStatus: ExpenseEntry['syncStatus'];
  createdAt?: string;
}): ExpenseEntry {
  const {
    udhar,
    repaymentId,
    repaymentMutationId,
    expenseId,
    amount,
    date,
    accountId,
    paymentMethod,
    note,
    memberLabel,
    syncStatus,
    createdAt,
  } = params;
  const isPayingBack = udhar.direction === 'received';
  const marker = isPayingBack ? UDHAR_REPAY_OUT_MARKER : UDHAR_REPAY_IN_MARKER;
  const cleanNote = (note || '').trim();
  return {
    id: expenseId,
    description: isPayingBack
      ? `Udhar repaid to ${udhar.personName}`
      : `Udhar repaid by ${udhar.personName}`,
    amount: fromPaise(toPaise(amount)),
    category: 'Udhar',
    memberLabel: memberLabel || 'Me',
    date,
    visibility: 'private',
    isRecurring: false,
    paymentMethod: paymentMethod ?? udhar.paymentMethod ?? 'upi',
    transactionType: 'loan_repayment',
    accountId: accountId !== undefined ? accountId : (udhar.accountId ?? null),
    personName: udhar.personName,
    entrySource: 'manual',
    udharEntryId: udhar.id,
    notes: cleanNote
      ? `${cleanNote} ${marker} [rep:${repaymentId}]`
      : `${marker} [rep:${repaymentId}]`,
    clientMutationId: `udhar-rep-${repaymentMutationId}`,
    createdAt: createdAt || new Date().toISOString(),
    syncStatus,
  };
}

/**
 * Pure, atomic, idempotent state transition for applying a Udhar repayment + linked account movement.
 * Used identically by Guest Mode, optimistic UI updates, and tests.
 */
export function applyUdharRepaymentAtomicLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  udharId: string;
  amount: number;
  date: string;
  note?: string;
  accountId?: string | null;
  paymentMethod?: PaymentMethod;
  repaymentId: string;
  repaymentMutationId: string;
  expenseId: string;
  memberLabel: string;
  syncStatus: UdharEntry['syncStatus'];
  currency?: 'INR' | 'USD';
  nowIso?: string;
}):
  | { ok: false; error: string }
  | {
      ok: true;
      deduplicated: boolean;
      updatedUdhar: UdharEntry;
      linkedExpense: ExpenseEntry | null;
      nextUdharEntries: UdharEntry[];
      nextExpenses: ExpenseEntry[];
    } {
  const {
    udharEntries,
    expenses,
    udharId,
    amount,
    date,
    note,
    accountId,
    paymentMethod,
    repaymentId,
    repaymentMutationId,
    expenseId,
    memberLabel,
    syncStatus,
    currency = 'INR',
    nowIso = new Date().toISOString(),
  } = params;

  const target = udharEntries.find((u) => u.id === udharId);
  if (!target) {
    return { ok: false, error: 'Udhar entry not found.' };
  }

  // Idempotency guard: if this exact repaymentMutationId already exists, return cleanly without double-applying
  const existingRep = target.repayments.find(
    (r) => r.clientMutationId && r.clientMutationId === repaymentMutationId,
  );
  if (existingRep) {
    const existingExp =
      expenses.find((e) => e.clientMutationId === `udhar-rep-${repaymentMutationId}`) ?? null;
    return {
      ok: true,
      deduplicated: true,
      updatedUdhar: target,
      linkedExpense: existingExp,
      nextUdharEntries: udharEntries,
      nextExpenses: expenses,
    };
  }

  const check = validateUdharRepayment({ entry: target, amount, currency });
  if (!check.ok) {
    return { ok: false, error: check.error || 'Invalid repayment amount.' };
  }

  const cleanAmount = fromPaise(check.amountPaise);
  const nextRepaid = addMoney(target.repaidAmount, cleanAmount);
  const nextStatus: UdharEntry['status'] =
    toPaise(nextRepaid) >= toPaise(target.principalAmount)
      ? 'settled'
      : toPaise(nextRepaid) > 0
        ? 'partial'
        : 'open';

  const repaymentExpMutId = `udhar-rep-${repaymentMutationId}`;
  const alreadyHasExp = expenses.some((e) => e.clientMutationId === repaymentExpMutId);
  const linkedExpense = alreadyHasExp
    ? (expenses.find((e) => e.clientMutationId === repaymentExpMutId) ?? null)
    : buildUdharRepaymentExpense({
        udhar: target,
        repaymentId,
        repaymentMutationId,
        expenseId,
        amount: cleanAmount,
        date,
        accountId,
        paymentMethod,
        note,
        memberLabel,
        syncStatus,
        createdAt: nowIso,
      });

  const repRecord: UdharRepayment = {
    id: repaymentId,
    amount: cleanAmount,
    date,
    accountId: accountId !== undefined ? accountId : (target.accountId ?? null),
    paymentMethod: paymentMethod ?? target.paymentMethod ?? 'upi',
    note,
    linkedExpenseId: linkedExpense?.id ?? null,
    clientMutationId: repaymentMutationId,
  };

  const updatedUdhar: UdharEntry = {
    ...target,
    repaidAmount: nextRepaid,
    status: nextStatus,
    repayments: [...target.repayments, repRecord],
    updatedAt: nowIso,
    syncStatus,
  };

  const nextUdharEntries = udharEntries.map((u) => (u.id === udharId ? updatedUdhar : u));
  const nextExpenses =
    linkedExpense && !alreadyHasExp ? [linkedExpense, ...expenses] : expenses;

  return {
    ok: true,
    deduplicated: false,
    updatedUdhar,
    linkedExpense,
    nextUdharEntries,
    nextExpenses,
  };
}
