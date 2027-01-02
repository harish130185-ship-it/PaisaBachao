import type {
  ExpenseEntry,
  PaymentMethod,
  UdharEntry,
  UdharRepayment,
} from '@/types/domain';
import type { GenericSyncOutboxItem } from './cloudSyncHelpers';
import {
  addMoney,
  fromPaise,
  isOutgoingLoanRepayment,
  toPaise,
  UDHAR_REPAY_IN_MARKER,
  UDHAR_REPAY_OUT_MARKER,
} from './finance';
import { DEFAULT_TIMEZONE, formatMoneyClean, sortExpensesLatestFirst, todayIso } from './format';

export { isOutgoingLoanRepayment, UDHAR_REPAY_IN_MARKER, UDHAR_REPAY_OUT_MARKER };

export const LINKED_UDHAR_EDIT_DELETE_ERROR =
  'This entry is linked to Udhar Khata. Edit or reverse it from Accounts → Udhar Khata so balances and net worth stay accurate.';

/**
 * Returns true if an expense/ledger row is linked to an Udhar principal or repayment.
 * Ordinary Transactions must NEVER edit, delete, or duplicate-restore these rows directly.
 */
export function isLinkedUdharExpense(
  entry: Pick<
    ExpenseEntry,
    'udharEntryId' | 'transactionType' | 'notes' | 'clientMutationId'
  > | null | undefined,
): boolean {
  if (!entry) return false;
  if (typeof entry.udharEntryId === 'string' && entry.udharEntryId.trim().length > 0) {
    return true;
  }
  const tx = entry.transactionType ?? 'expense';
  if (tx === 'loan_given' || tx === 'loan_received' || tx === 'loan_repayment') {
    return true;
  }
  if (
    typeof entry.clientMutationId === 'string' &&
    (entry.clientMutationId.startsWith('udhar-init-') ||
      entry.clientMutationId.startsWith('udhar-rep-'))
  ) {
    return true;
  }
  if (
    typeof entry.notes === 'string' &&
    (/\[udhar:/i.test(entry.notes) || /\[rep:/i.test(entry.notes))
  ) {
    return true;
  }
  return false;
}

/** Shared monetary ceiling matching public.expenses.amount numeric(12, 2). */
export const MAX_MONETARY_AMOUNT = 9999999999.99;

export interface MonetaryValidationResult {
  ok: boolean;
  amountPaise: number;
  amount: number;
  error?: string;
}

/**
 * Strictly validates a positive monetary amount for both principal and repayment flows:
 * rejects null/non-finite (NaN, Infinity, -Infinity), zero, negative, sub-paise (>2 decimals),
 * and amounts exceeding the shared numeric(12, 2) ceiling across udhar_entries and expenses.
 */
export function validateMonetaryAmount(
  amount: unknown,
  label = 'Amount',
): MonetaryValidationResult {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return {
      ok: false,
      amountPaise: 0,
      amount: 0,
      error: `${label} must be a finite number.`,
    };
  }
  if (amount <= 0) {
    return {
      ok: false,
      amountPaise: 0,
      amount: 0,
      error: `${label} must be greater than zero.`,
    };
  }
  if (amount > MAX_MONETARY_AMOUNT) {
    return {
      ok: false,
      amountPaise: 0,
      amount: 0,
      error: `${label} exceeds maximum supported limit.`,
    };
  }
  if (amount < 0.01 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
    return {
      ok: false,
      amountPaise: 0,
      amount: 0,
      error: `${label} supports at most 2 decimal places.`,
    };
  }
  const amountPaise = Math.round(amount * 100);
  if (amountPaise <= 0) {
    return {
      ok: false,
      amountPaise: 0,
      amount: 0,
      error: `${label} must be greater than zero.`,
    };
  }
  return {
    ok: true,
    amountPaise,
    amount: fromPaise(amountPaise),
  };
}

export function validateUdharPrincipalAmount(amount: unknown): MonetaryValidationResult {
  return validateMonetaryAmount(amount, 'Amount');
}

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
 * Rejects NaN/Infinity/zero/negative/sub-paise/out-of-range amounts, already-settled entries,
 * and any overpayment.
 */
export function validateUdharRepayment(params: {
  entry: Pick<UdharEntry, 'principalAmount' | 'repaidAmount' | 'status' | 'personName'>;
  amount: number;
  currency?: 'INR' | 'USD';
}): UdharRepaymentValidation {
  const { entry, amount, currency = 'INR' } = params;
  const remainingPaise = getUdharOutstandingPaise(entry);
  const remainingAmount = fromPaise(remainingPaise);

  const amtCheck = validateMonetaryAmount(amount, 'Repayment amount');
  if (!amtCheck.ok) {
    return {
      ok: false,
      remainingAmount,
      remainingPaise,
      amountPaise: 0,
      error: amtCheck.error || 'Repayment amount must be greater than zero.',
    };
  }
  const amountPaise = amtCheck.amountPaise;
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

/**
 * Targeted rollback for a failed optimistic Udhar creation: removes ONLY the created
 * Udhar entry and its linked principal expense, preserving any unrelated concurrent edits.
 */
export function rollbackCreatedUdharLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  udharId: string;
  linkedExpenseId?: string | null;
}): { udharEntries: UdharEntry[]; expenses: ExpenseEntry[] } {
  const { udharEntries, expenses, udharId, linkedExpenseId } = params;
  return {
    udharEntries: udharEntries.filter((u) => u.id !== udharId),
    expenses: linkedExpenseId
      ? expenses.filter((e) => e.id !== linkedExpenseId)
      : expenses,
  };
}

/**
 * Targeted rollback for a failed optimistic Udhar repayment: removes ONLY the specific
 * repayment identified by `repaymentMutationId` and its linked expense, recomputes
 * `repaidAmount` and `status` in integer paise from the current row (so concurrent
 * repayments that succeeded in the meantime are NEVER erased).
 */
export function rollbackUdharRepaymentLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  udharId: string;
  repaymentMutationId: string;
  linkedExpenseId?: string | null;
}): { udharEntries: UdharEntry[]; expenses: ExpenseEntry[] } {
  const { udharEntries, expenses, udharId, repaymentMutationId, linkedExpenseId } = params;
  const repExpMutId = `udhar-rep-${repaymentMutationId}`;

  const nextUdharEntries = udharEntries.map((u) => {
    if (u.id !== udharId) return u;
    const removed = u.repayments.find((r) => r.clientMutationId === repaymentMutationId);
    if (!removed) return u;
    const nextRepayments = u.repayments.filter((r) => r.clientMutationId !== repaymentMutationId);
    const nextRepaidPaise = Math.max(0, toPaise(u.repaidAmount) - toPaise(removed.amount));
    const principalPaise = toPaise(u.principalAmount);
    const nextStatus: UdharEntry['status'] =
      nextRepaidPaise >= principalPaise && principalPaise > 0
        ? 'settled'
        : nextRepaidPaise > 0
          ? 'partial'
          : 'open';
    return {
      ...u,
      repaidAmount: fromPaise(nextRepaidPaise),
      status: nextStatus,
      repayments: nextRepayments,
    };
  });

  const nextExpenses = expenses.filter(
    (e) =>
      e.clientMutationId !== repExpMutId &&
      (!linkedExpenseId || e.id !== linkedExpenseId),
  );

  return { udharEntries: nextUdharEntries, expenses: nextExpenses };
}

/**
 * Pure, atomic, idempotent state transition for reversing (removing) a single Udhar repayment
 * and its linked account movement together so outstanding balance, account balance, and
 * net worth remain 100% consistent.
 */
export function reverseUdharRepaymentAtomicLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  udharId: string;
  repaymentId: string;
  repaymentMutationId?: string | null;
  nowIso?: string;
}):
  | { ok: false; error: string }
  | {
      ok: true;
      deduplicated: boolean;
      updatedUdhar: UdharEntry;
      removedRepayment: UdharRepayment | null;
      removedExpense: ExpenseEntry | null;
      nextUdharEntries: UdharEntry[];
      nextExpenses: ExpenseEntry[];
    } {
  const {
    udharEntries,
    expenses,
    udharId,
    repaymentId,
    repaymentMutationId,
    nowIso = new Date().toISOString(),
  } = params;

  const target = udharEntries.find((u) => u.id === udharId);
  if (!target) {
    return { ok: false, error: 'Udhar entry not found.' };
  }

  const matchedRep = target.repayments.find(
    (r) =>
      r.id === repaymentId ||
      (repaymentMutationId && r.clientMutationId === repaymentMutationId),
  );

  if (!matchedRep) {
    // Idempotent: already reversed on retry or stale request
    return {
      ok: true,
      deduplicated: true,
      updatedUdhar: target,
      removedRepayment: null,
      removedExpense: null,
      nextUdharEntries: udharEntries,
      nextExpenses: expenses,
    };
  }

  const nextRepayments = target.repayments.filter((r) => r !== matchedRep);
  const nextRepaidPaise = nextRepayments.reduce(
    (sum, r) => sum + Math.max(0, toPaise(r.amount)),
    0,
  );
  const principalPaise = Math.max(0, toPaise(target.principalAmount));
  const nextStatus: UdharEntry['status'] =
    principalPaise > 0 && nextRepaidPaise >= principalPaise
      ? 'settled'
      : nextRepaidPaise > 0
        ? 'partial'
        : 'open';

  const updatedUdhar: UdharEntry = {
    ...target,
    repaidAmount: fromPaise(Math.min(principalPaise, nextRepaidPaise)),
    status: nextStatus,
    repayments: nextRepayments,
    updatedAt: nowIso,
  };

  const repExpMutId = matchedRep.clientMutationId
    ? `udhar-rep-${matchedRep.clientMutationId}`
    : null;
  const repMarker = `[rep:${matchedRep.id}]`;

  const removedExpense =
    expenses.find(
      (e) =>
        (matchedRep.linkedExpenseId && e.id === matchedRep.linkedExpenseId) ||
        (repExpMutId && e.clientMutationId === repExpMutId) ||
        (e.udharEntryId === udharId &&
          e.transactionType === 'loan_repayment' &&
          typeof e.notes === 'string' &&
          e.notes.includes(repMarker)),
    ) ?? null;

  const nextUdharEntries = udharEntries.map((u) => (u.id === udharId ? updatedUdhar : u));
  const nextExpenses = removedExpense
    ? expenses.filter((e) => e.id !== removedExpense.id)
    : expenses;

  return {
    ok: true,
    deduplicated: false,
    updatedUdhar,
    removedRepayment: matchedRep,
    removedExpense,
    nextUdharEntries,
    nextExpenses,
  };
}

/**
 * Targeted rollback if an optimistic single-repayment reversal fails on the server.
 */
export function rollbackReversedUdharRepaymentLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  udharId: string;
  removedRepayment: UdharRepayment | null;
  removedExpense: ExpenseEntry | null;
}): { udharEntries: UdharEntry[]; expenses: ExpenseEntry[] } {
  const { udharEntries, expenses, udharId, removedRepayment, removedExpense } = params;
  if (!removedRepayment) return { udharEntries, expenses };

  const nextUdharEntries = udharEntries.map((u) => {
    if (u.id !== udharId) return u;
    if (
      u.repayments.some(
        (r) =>
          r.id === removedRepayment.id ||
          (removedRepayment.clientMutationId &&
            r.clientMutationId === removedRepayment.clientMutationId),
      )
    ) {
      return u;
    }
    const nextRepayments = [...u.repayments, removedRepayment];
    const nextRepaidPaise = nextRepayments.reduce(
      (sum, r) => sum + Math.max(0, toPaise(r.amount)),
      0,
    );
    const principalPaise = Math.max(0, toPaise(u.principalAmount));
    const nextStatus: UdharEntry['status'] =
      principalPaise > 0 && nextRepaidPaise >= principalPaise
        ? 'settled'
        : nextRepaidPaise > 0
          ? 'partial'
          : 'open';
    return {
      ...u,
      repaidAmount: fromPaise(Math.min(principalPaise, nextRepaidPaise)),
      status: nextStatus,
      repayments: nextRepayments,
    };
  });

  const nextExpenses =
    removedExpense && !expenses.some((e) => e.id === removedExpense.id)
      ? [removedExpense, ...expenses]
      : expenses;

  return { udharEntries: nextUdharEntries, expenses: nextExpenses };
}

/**
 * Safely updates non-financial Udhar metadata (party name, due date, notes) and keeps
 * linked principal/repayment ledger descriptions synchronized.
 */
export function updateUdharEntryMetadataLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  udharId: string;
  patch: { personName?: string; dueDate?: string | null; notes?: string | null };
  nowIso?: string;
}):
  | { ok: false; error: string }
  | {
      ok: true;
      updatedUdhar: UdharEntry;
      nextUdharEntries: UdharEntry[];
      nextExpenses: ExpenseEntry[];
    } {
  const { udharEntries, expenses, udharId, patch, nowIso = new Date().toISOString() } = params;
  const target = udharEntries.find((u) => u.id === udharId);
  if (!target) return { ok: false, error: 'Udhar entry not found.' };

  const nextPerson =
    patch.personName !== undefined ? patch.personName.trim() : target.personName;
  if (!nextPerson) return { ok: false, error: 'Person name is required.' };

  const nextDue = patch.dueDate !== undefined ? (patch.dueDate?.trim() || null) : (target.dueDate ?? null);
  const nextNotes = patch.notes !== undefined ? (patch.notes?.trim() || undefined) : target.notes;

  const updatedUdhar: UdharEntry = {
    ...target,
    personName: nextPerson,
    dueDate: nextDue,
    notes: nextNotes,
    updatedAt: nowIso,
  };

  const nextUdharEntries = udharEntries.map((u) => (u.id === udharId ? updatedUdhar : u));
  const nextExpenses = expenses.map((e) => {
    if (e.udharEntryId !== udharId) return e;
    const tx = e.transactionType ?? 'expense';
    const nextDesc =
      tx === 'loan_given'
        ? `Udhar given to ${nextPerson}`
        : tx === 'loan_received'
          ? `Udhar received from ${nextPerson}`
          : tx === 'loan_repayment'
            ? target.direction === 'received'
              ? `Udhar repaid to ${nextPerson}`
              : `Udhar repaid by ${nextPerson}`
            : e.description;
    return {
      ...e,
      personName: nextPerson,
      description: nextDesc,
    };
  });

  return {
    ok: true,
    updatedUdhar,
    nextUdharEntries,
    nextExpenses,
  };
}

/**
 * Targeted rollback for a failed optimistic Udhar deletion: restores ONLY the deleted
 * Udhar entry and its deleted linked expenses if absent, preserving all concurrent edits.
 */
export function rollbackDeletedUdharLocal(params: {
  udharEntries: UdharEntry[];
  expenses: ExpenseEntry[];
  deletedUdhar: UdharEntry | null;
  deletedExpenses: ExpenseEntry[];
}): { udharEntries: UdharEntry[]; expenses: ExpenseEntry[] } {
  const { udharEntries, expenses, deletedUdhar, deletedExpenses } = params;
  const nextUdharEntries =
    deletedUdhar && !udharEntries.some((u) => u.id === deletedUdhar.id)
      ? [deletedUdhar, ...udharEntries]
      : udharEntries;
  const existingExpIds = new Set(expenses.map((e) => e.id));
  const missingExpenses = deletedExpenses.filter((e) => !existingExpIds.has(e.id));
  const nextExpenses =
    missingExpenses.length > 0 ? [...missingExpenses, ...expenses] : expenses;
  return { udharEntries: nextUdharEntries, expenses: nextExpenses };
}

const VALID_PM = new Set<PaymentMethod>(['upi', 'cash', 'card', 'netbanking', 'wallet', 'other']);
function coercePaymentMethod(raw: unknown, fallback: PaymentMethod = 'upi'): PaymentMethod {
  return typeof raw === 'string' && VALID_PM.has(raw as PaymentMethod)
    ? (raw as PaymentMethod)
    : fallback;
}

/**
 * Replays pending `udhar_entries` mutations from the V4 outbox in exact FIFO order onto
 * freshly pulled `(cloudUdharEntries, cloudExpenses)` so the Udhar entry and its linked
 * Cash/Bank movement(s) ALWAYS remain consistent across refreshes, reconnects, cold boots,
 * and retries — preventing any temporary net-worth drift.
 */
export function reconcilePendingUdharStateIntoCloud(params: {
  cloudUdharEntries: UdharEntry[];
  cloudExpenses: ExpenseEntry[];
  v4Outbox: GenericSyncOutboxItem[];
  localFallbackUdharEntries?: UdharEntry[];
  timeZone?: string;
  currency?: 'INR' | 'USD';
}): { udharEntries: UdharEntry[]; expenses: ExpenseEntry[] } {
  const {
    cloudUdharEntries,
    cloudExpenses,
    v4Outbox,
    localFallbackUdharEntries = [],
    timeZone = DEFAULT_TIMEZONE,
    currency = 'INR',
  } = params;
  const udharOps = v4Outbox.filter((item) => item.table === 'udhar_entries');
  if (udharOps.length === 0) {
    return { udharEntries: cloudUdharEntries, expenses: cloudExpenses };
  }

  let udharEntries = [...cloudUdharEntries];
  let expenses = [...cloudExpenses];
  let mutatedExpenses = false;
  const localById = new Map(localFallbackUdharEntries.map((u) => [u.id, u]));

  for (const op of udharOps) {
    const p = op.payload ?? {};
    if (op.op === 'create_udhar_atomic') {
      const id = typeof p.p_id === 'string' && p.p_id.trim() ? p.p_id.trim() : op.targetId;
      const mutId =
        typeof p.p_client_mutation_id === 'string' && p.p_client_mutation_id.trim()
          ? p.p_client_mutation_id.trim()
          : op.clientMutationId;
      const isHistorical = Boolean(p.p_is_historical);
      const existing = udharEntries.find(
        (u) => u.id === id || (mutId && u.clientMutationId === mutId),
      );
      if (existing) {
        if (!existing.isHistorical && !isHistorical) {
          const initMutId = `udhar-init-${existing.clientMutationId || mutId}`;
          if (!expenses.some((e) => e.clientMutationId === initMutId)) {
            const principalExp = buildUdharPrincipalExpense({
              udhar: existing,
              expenseId: `pending-${initMutId}`,
              memberLabel: typeof p.p_member_label === 'string' ? p.p_member_label : 'Me',
              syncStatus: 'pending',
              createdAt: op.createdAt,
            });
            expenses = [principalExp, ...expenses];
            mutatedExpenses = true;
          }
        }
        continue;
      }

      const rawPrincipal = Number(p.p_principal_amount);
      const amtCheck = validateUdharPrincipalAmount(rawPrincipal);
      const personName = typeof p.p_person_name === 'string' ? p.p_person_name.trim() : '';
      const direction = p.p_direction === 'received' ? 'received' : 'given';
      if (!amtCheck.ok || !personName) continue;

      const created: UdharEntry = {
        id,
        personName,
        direction,
        principalAmount: amtCheck.amount,
        repaidAmount: 0,
        entryDate:
          typeof p.p_entry_date === 'string' && p.p_entry_date.trim()
            ? p.p_entry_date.trim()
            : todayIso(timeZone),
        dueDate: typeof p.p_due_date === 'string' && p.p_due_date.trim() ? p.p_due_date.trim() : null,
        status: 'open',
        accountId: typeof p.p_account_id === 'string' && p.p_account_id.trim() ? p.p_account_id.trim() : null,
        paymentMethod: coercePaymentMethod(p.p_payment_method, 'upi'),
        isHistorical,
        notes: typeof p.p_notes === 'string' && p.p_notes.trim() ? p.p_notes.trim() : undefined,
        repayments: [],
        clientMutationId: mutId,
        updatedAt: op.createdAt,
        syncStatus: 'pending',
      };
      udharEntries = [created, ...udharEntries];

      if (!isHistorical) {
        const initMutId = `udhar-init-${mutId}`;
        if (!expenses.some((e) => e.clientMutationId === initMutId)) {
          const linkedExp = buildUdharPrincipalExpense({
            udhar: created,
            expenseId: `pending-${initMutId}`,
            memberLabel: typeof p.p_member_label === 'string' ? p.p_member_label : 'Me',
            syncStatus: 'pending',
            createdAt: op.createdAt,
          });
          expenses = [linkedExp, ...expenses];
          mutatedExpenses = true;
        }
      }
    } else if (op.op === 'repay_udhar_atomic') {
      const udharId = typeof p.p_udhar_id === 'string' && p.p_udhar_id.trim() ? p.p_udhar_id.trim() : op.targetId;
      const mutId =
        typeof p.p_repayment_mutation_id === 'string' && p.p_repayment_mutation_id.trim()
          ? p.p_repayment_mutation_id.trim()
          : op.clientMutationId;
      const repId =
        typeof p.p_repayment_id === 'string' && p.p_repayment_id.trim()
          ? p.p_repayment_id.trim()
          : `rep-${mutId}`;
      const amount = Number(p.p_amount);
      const date =
        typeof p.p_date === 'string' && p.p_date.trim() ? p.p_date.trim() : todayIso(timeZone);
      const accountId =
        p.p_account_id === null
          ? null
          : typeof p.p_account_id === 'string' && p.p_account_id.trim()
            ? p.p_account_id.trim()
            : undefined;
      const paymentMethod =
        typeof p.p_payment_method === 'string' ? coercePaymentMethod(p.p_payment_method) : undefined;
      const note = typeof p.p_note === 'string' && p.p_note.trim() ? p.p_note.trim() : undefined;
      const memberLabel = typeof p.p_member_label === 'string' && p.p_member_label.trim() ? p.p_member_label.trim() : 'Me';

      if (!mutId) continue;
      const applied = applyUdharRepaymentAtomicLocal({
        udharEntries,
        expenses,
        udharId,
        amount,
        date,
        note,
        accountId,
        paymentMethod,
        repaymentId: repId,
        repaymentMutationId: mutId,
        expenseId: `pending-udhar-rep-${mutId}`,
        memberLabel,
        syncStatus: 'pending',
        currency,
        nowIso: op.createdAt,
      });
      if (applied.ok && !applied.deduplicated) {
        udharEntries = applied.nextUdharEntries;
        if (applied.nextExpenses !== expenses) {
          expenses = applied.nextExpenses;
          mutatedExpenses = true;
        }
      }
    } else if (op.op === 'reverse_repayment_udhar_atomic') {
      const udharId = typeof p.p_udhar_id === 'string' && p.p_udhar_id.trim() ? p.p_udhar_id.trim() : op.targetId;
      const repId = typeof p.p_repayment_id === 'string' ? p.p_repayment_id.trim() : '';
      const repMutId =
        typeof p.p_repayment_mutation_id === 'string' && p.p_repayment_mutation_id.trim()
          ? p.p_repayment_mutation_id.trim()
          : null;
      const reversed = reverseUdharRepaymentAtomicLocal({
        udharEntries,
        expenses,
        udharId,
        repaymentId: repId,
        repaymentMutationId: repMutId,
        nowIso: op.createdAt,
      });
      if (reversed.ok && !reversed.deduplicated) {
        udharEntries = reversed.nextUdharEntries;
        if (reversed.nextExpenses !== expenses) {
          expenses = reversed.nextExpenses;
          mutatedExpenses = true;
        }
      }
    } else if (op.op === 'update_udhar_atomic') {
      const udharId = typeof p.p_udhar_id === 'string' && p.p_udhar_id.trim() ? p.p_udhar_id.trim() : op.targetId;
      const updated = updateUdharEntryMetadataLocal({
        udharEntries,
        expenses,
        udharId,
        patch: {
          personName: typeof p.p_person_name === 'string' ? p.p_person_name : undefined,
          dueDate: p.p_due_date === null ? null : typeof p.p_due_date === 'string' ? p.p_due_date : undefined,
          notes: p.p_notes === null ? null : typeof p.p_notes === 'string' ? p.p_notes : undefined,
        },
        nowIso: op.createdAt,
      });
      if (updated.ok) {
        udharEntries = updated.nextUdharEntries;
        if (updated.nextExpenses !== expenses) {
          expenses = updated.nextExpenses;
          mutatedExpenses = true;
        }
      }
    } else if (op.op === 'delete_udhar_atomic') {
      const udharId = typeof p.p_udhar_id === 'string' && p.p_udhar_id.trim() ? p.p_udhar_id.trim() : op.targetId;
      udharEntries = udharEntries.filter((u) => u.id !== udharId);
      const nextExp = expenses.filter((e) => e.udharEntryId !== udharId);
      if (nextExp.length !== expenses.length) {
        expenses = nextExp;
        mutatedExpenses = true;
      }
    } else if (op.op === 'delete') {
      udharEntries = udharEntries.filter((u) => u.id !== op.targetId);
    } else if (op.op === 'upsert') {
      const fallback = localById.get(op.targetId);
      if (!fallback) continue;
      const idx = udharEntries.findIndex((u) => u.id === op.targetId);
      if (idx >= 0) {
        udharEntries = udharEntries.map((u) =>
          u.id === op.targetId ? { ...fallback, syncStatus: 'pending' as const } : u,
        );
      } else {
        udharEntries = [{ ...fallback, syncStatus: 'pending' as const }, ...udharEntries];
      }
    }
  }

  return {
    udharEntries,
    expenses: mutatedExpenses ? sortExpensesLatestFirst(expenses, timeZone) : expenses,
  };
}
