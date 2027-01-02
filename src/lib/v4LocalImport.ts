import type {
  BillPaymentRecord,
  BillReminder,
  FinanceAccount,
  RecurringRule,
  UdharEntry,
  UdharRepayment,
} from '@/types/domain';
import {
  doUdharRepaymentsAgree,
  isMissingRpcError,
  isValidUuid,
  type V4LocalImportPreview,
} from './cloudSyncHelpers';
import { fromPaise, toPaise } from './finance';
import { isNetworkLikelyError } from './offlineSync';
import { sha256HexPrefix } from './paymentNotificationParser';

export type V4ImportTable =
  | 'finance_accounts'
  | 'udhar_entries'
  | 'recurring_rules'
  | 'bill_reminders';

export interface V4ImportDbError {
  message: string;
  code?: string;
}

export interface V4ImportDbAdapter {
  selectRows: (
    table: V4ImportTable,
    userId: string,
  ) => Promise<{ data: Array<Record<string, unknown>> | null; error: V4ImportDbError | null }>;
  insertRow: (
    table: V4ImportTable,
    payload: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown> | null; error: V4ImportDbError | null }>;
  restoreUdharBundle?: (
    rpcParams: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown> | null; error: V4ImportDbError | null }>;
}

export type V4ImportOverallStatus =
  | 'verified'
  | 'needs_review'
  | 'offline'
  | 'missing_schema'
  | 'partial_failure'
  | 'verification_failed';

export interface V4LocalImportResult {
  status: V4ImportOverallStatus;
  snapshotSafeToClear: boolean;
  insertedCounts: {
    accounts: number;
    udhar: number;
    recurring: number;
    bills: number;
  };
  verifiedCounts: {
    accounts: number;
    udhar: number;
    recurring: number;
    bills: number;
  };
  skippedExistingCounts: {
    accounts: number;
    udhar: number;
    recurring: number;
    bills: number;
  };
  unconfirmed: V4LocalImportPreview;
  accountIdMap: Record<string, string>;
  errors: string[];
}

const isMissingSchemaColumnErr = (msg: string, code?: string): boolean =>
  code === 'PGRST204' ||
  code === '42703' ||
  /column .* does not exist|could not find the .* column/i.test(msg);

const isMissingTableErr = (msg: string, code?: string): boolean =>
  code === '42P01' ||
  code === 'PGRST205' ||
  /relation .* does not exist|could not find the table/i.test(msg);

const isUniqueViolationErr = (msg: string, code?: string): boolean =>
  code === '23505' || /duplicate key value|unique constraint/i.test(msg);

const normalizeText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const normalizeNullableText = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed ? trimmed : null;
};

/**
 * Generates a deterministic RFC-4122-shaped UUID from a stable namespace string so
 * interrupted imports and retries always target the exact same primary key.
 */
export function deterministicImportUuid(
  userId: string,
  kind: 'acc' | 'udhar' | 'rec' | 'bill',
  stableKey: string,
): string {
  const hex = sha256HexPrefix(`pb-v4-import|${userId}|${kind}|${stableKey}`, 32);
  const p1 = hex.slice(0, 8);
  const p2 = hex.slice(8, 12);
  const p3 = `5${hex.slice(13, 16)}`;
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const p4 = `${variantNibble}${hex.slice(17, 20)}`;
  const p5 = hex.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

function fpAccount(name: string, kind: string): string {
  return `${name.trim().toLowerCase()}|${kind}`;
}

function fpUdhar(personName: string, direction: string, principal: number, entryDate: string): string {
  return `${personName.trim().toLowerCase()}|${direction}|${toPaise(principal)}|${entryDate}`;
}

function fpRecurring(
  description: string,
  amount: number,
  frequency: string,
  dayOfMonth: number | null | undefined,
): string {
  return `${description.trim().toLowerCase()}|${toPaise(amount)}|${frequency}|${dayOfMonth ?? ''}`;
}

function fpBill(title: string, amount: number, category: string, dueDate: string): string {
  return `${title.trim().toLowerCase()}|${toPaise(amount)}|${category}|${dueDate}`;
}

function normalizeRepayments(raw: unknown, fallbackDate: string): UdharRepayment[] {
  if (!Array.isArray(raw)) return [];
  const out: UdharRepayment[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const amt = Number(obj.amount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const entry: UdharRepayment = {
      id: normalizeText(obj.id) || `rep-import-${idx + 1}`,
      amount: fromPaise(toPaise(amt)),
      date: normalizeText(obj.date) || fallbackDate,
    };
    const note = normalizeNullableText(obj.note);
    if (note) entry.note = note;
    const mut = normalizeNullableText(obj.clientMutationId);
    if (mut) entry.clientMutationId = mut;
    out.push(entry);
  });
  return out;
}

function normalizeBillHistory(raw: unknown): BillPaymentRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: BillPaymentRecord[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const amt = Number(obj.amount);
    if (!Number.isFinite(amt) || amt < 0) return;
    const rec: BillPaymentRecord = {
      id: normalizeText(obj.id) || `bp-import-${idx + 1}`,
      paidDate: normalizeText(obj.paidDate) || '',
      amount: fromPaise(toPaise(amt)),
    };
    if (typeof obj.expenseId === 'string') rec.expenseId = obj.expenseId;
    out.push(rec);
  });
  return out;
}

export interface NormalizedImportUdhar {
  personName: string;
  direction: UdharEntry['direction'];
  principalAmount: number;
  repaidAmount: number;
  interestAmount: number;
  entryDate: string;
  dueDate: string | null;
  status: UdharEntry['status'];
  accountId: string | null;
  paymentMethod: UdharEntry['paymentMethod'];
  notes: string | null;
  repayments: UdharRepayment[];
  clientMutationId: string;
}

/**
 * Normalizes a legacy local Udhar entry for import WITHOUT resetting repayment
 * history, repaidAmount, status, dates, notes, or linked account.
 */
export function normalizeImportedUdharRecord(
  u: UdharEntry,
  mappedAccountId: string | null,
  mutationId: string,
): NormalizedImportUdhar {
  const principalPaise = Math.max(0, toPaise(Number(u.principalAmount) || 0));
  const repayments = normalizeRepayments(u.repayments, u.entryDate);
  const rawRepaid = Number(u.repaidAmount);
  const repaymentsSumPaise = repayments.reduce((acc, r) => acc + toPaise(r.amount), 0);
  const repaidPaise = Number.isFinite(rawRepaid)
    ? Math.min(principalPaise, Math.max(0, toPaise(rawRepaid)))
    : Math.min(principalPaise, Math.max(0, repaymentsSumPaise));

  let status: UdharEntry['status'];
  if (u.status === 'open' || u.status === 'partial' || u.status === 'settled') {
    status = u.status;
  } else if (principalPaise > 0 && repaidPaise >= principalPaise) {
    status = 'settled';
  } else if (repaidPaise > 0) {
    status = 'partial';
  } else {
    status = 'open';
  }

  const rawInterest = Number(u.interestAmount ?? 0);
  const interestAmount =
    Number.isFinite(rawInterest) && rawInterest >= 0 ? fromPaise(toPaise(rawInterest)) : 0;

  return {
    personName: u.personName.trim(),
    direction: u.direction === 'received' ? 'received' : 'given',
    principalAmount: fromPaise(principalPaise),
    repaidAmount: fromPaise(repaidPaise),
    interestAmount,
    entryDate: u.entryDate,
    dueDate: normalizeNullableText(u.dueDate),
    status,
    accountId: mappedAccountId,
    paymentMethod: u.paymentMethod || 'upi',
    notes: normalizeNullableText(u.notes),
    repayments,
    clientMutationId: mutationId,
  };
}

function repaymentsMatch(expected: UdharRepayment[], actualRaw: unknown, fallbackDate: string): boolean {
  const actual = normalizeRepayments(actualRaw, fallbackDate);
  if (expected.length !== actual.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    const e = expected[i];
    const a = actual[i];
    if (e.id !== a.id) return false;
    if (toPaise(e.amount) !== toPaise(a.amount)) return false;
    if (e.date !== a.date) return false;
    if (normalizeNullableText(e.note) !== normalizeNullableText(a.note)) return false;
  }
  return true;
}

function verifyAccountRow(expected: FinanceAccount, row: Record<string, unknown>): boolean {
  return (
    normalizeText(row.name) === expected.name.trim() &&
    normalizeText(row.kind) === expected.kind &&
    toPaise(Number(row.opening_balance ?? 0)) === toPaise(Number(expected.openingBalance ?? 0))
  );
}

function verifyUdharRow(expected: NormalizedImportUdhar, row: Record<string, unknown>): boolean {
  return (
    normalizeText(row.person_name) === expected.personName &&
    normalizeText(row.direction) === expected.direction &&
    toPaise(Number(row.principal_amount ?? 0)) === toPaise(expected.principalAmount) &&
    toPaise(Number(row.repaid_amount ?? 0)) === toPaise(expected.repaidAmount) &&
    toPaise(Number(row.interest_amount ?? 0)) === toPaise(expected.interestAmount) &&
    normalizeText(row.entry_date) === expected.entryDate &&
    normalizeNullableText(row.due_date) === expected.dueDate &&
    normalizeText(row.status) === expected.status &&
    normalizeNullableText(row.account_id) === expected.accountId &&
    normalizeNullableText(row.notes) === expected.notes &&
    repaymentsMatch(expected.repayments, row.repayments, expected.entryDate)
  );
}

function verifyRecurringRow(
  expected: RecurringRule,
  mappedAccountId: string | null,
  row: Record<string, unknown>,
): boolean {
  return (
    normalizeText(row.description) === expected.description.trim() &&
    toPaise(Number(row.amount ?? 0)) === toPaise(expected.amount) &&
    normalizeText(row.frequency) === expected.frequency &&
    Boolean(row.active) === Boolean(expected.active) &&
    normalizeText(row.next_due_date) === expected.nextDueDate &&
    normalizeNullableText(row.account_id) === mappedAccountId
  );
}

function verifyBillRow(expected: BillReminder, row: Record<string, unknown>): boolean {
  const actualHistory = normalizeBillHistory(row.payment_history);
  const expectedHistory = normalizeBillHistory(expected.paymentHistory);
  return (
    normalizeText(row.title) === expected.title.trim() &&
    toPaise(Number(row.amount ?? 0)) === toPaise(expected.amount) &&
    normalizeText(row.category) === expected.category &&
    normalizeText(row.due_date) === expected.dueDate &&
    Boolean(row.is_paid) === Boolean(expected.isPaid) &&
    actualHistory.length === expectedHistory.length
  );
}

function cloudRowToUdharEntry(row: Record<string, unknown>): UdharEntry {
  const entryDate = normalizeText(row.entry_date);
  const rawStatus = normalizeText(row.status);
  const status: UdharEntry['status'] =
    rawStatus === 'settled' || rawStatus === 'partial' || rawStatus === 'open'
      ? rawStatus
      : 'open';
  return {
    id: normalizeText(row.id),
    personName: normalizeText(row.person_name),
    direction: normalizeText(row.direction) === 'received' ? 'received' : 'given',
    principalAmount: fromPaise(toPaise(Number(row.principal_amount ?? 0))),
    repaidAmount: fromPaise(toPaise(Number(row.repaid_amount ?? 0))),
    interestAmount:
      row.interest_amount !== null && row.interest_amount !== undefined
        ? fromPaise(toPaise(Number(row.interest_amount)))
        : undefined,
    entryDate,
    dueDate: normalizeNullableText(row.due_date),
    status,
    accountId: normalizeNullableText(row.account_id),
    paymentMethod: (normalizeText(row.payment_method) || 'upi') as UdharEntry['paymentMethod'],
    isHistorical: Boolean(row.is_historical),
    notes: normalizeNullableText(row.notes) ?? undefined,
    repayments: normalizeRepayments(row.repayments, entryDate),
    clientMutationId: normalizeNullableText(row.client_mutation_id) ?? undefined,
    updatedAt: normalizeNullableText(row.updated_at) ?? undefined,
    syncStatus: 'synced',
  };
}

function findCloudRowByIdMutOrFp(
  rows: Array<Record<string, unknown>>,
  targetId: string,
  mutationId: string,
  fp: string,
  rowFpFn: (r: Record<string, unknown>) => string,
): { row: Record<string, unknown>; matchedByIdentity: boolean } | null {
  const byId = rows.find((r) => normalizeText(r.id) === targetId);
  if (byId) return { row: byId, matchedByIdentity: true };
  const byMut = rows.find((r) => mutationId && normalizeText(r.client_mutation_id) === mutationId);
  if (byMut) return { row: byMut, matchedByIdentity: true };
  const byFp = rows.find((r) => rowFpFn(r) === fp);
  if (byFp) return { row: byFp, matchedByIdentity: false };
  return null;
}

/**
 * Dedicated one-time import path for legacy device-local V4 records.
 * - Never calls addUdharEntry() / addBillReminder() (so repayments, settled status, notes,
 *   dates, and payment history are preserved verbatim).
 * - Maps changed account IDs explicitly onto linked Udhar entries and recurring rules.
 * - Never overwrites existing cloud records; retries skip already-confirmed items via stable IDs.
 * - Performs fresh cloud read-back verification before declaring the local snapshot safe to clear.
 */
export async function executeV4LocalImport(params: {
  userId: string;
  preview: V4LocalImportPreview;
  allLocalAccounts?: FinanceAccount[];
  isOnline: boolean;
  adapter: V4ImportDbAdapter;
  isStillCurrent?: () => boolean;
}): Promise<V4LocalImportResult> {
  const { userId, preview, isOnline, adapter } = params;
  const isCurrent = params.isStillCurrent ?? (() => true);

  const emptyCounts = () => ({ accounts: 0, udhar: 0, recurring: 0, bills: 0 });
  const result: V4LocalImportResult = {
    status: 'verified',
    snapshotSafeToClear: false,
    insertedCounts: emptyCounts(),
    verifiedCounts: emptyCounts(),
    skippedExistingCounts: emptyCounts(),
    unconfirmed: {
      hasData: false,
      accountsToImport: [],
      udharToImport: [],
      udharConflicts: [],
      recurringToImport: [],
      billsToImport: [],
      skippedDuplicates: preview.skippedDuplicates,
    },
    accountIdMap: {},
    errors: [],
  };

  if (!isOnline) {
    result.status = 'offline';
    result.unconfirmed = { ...preview };
    result.errors.push('Offline — connect to the internet before importing local records.');
    return result;
  }

  const tablesNeeded: V4ImportTable[] = ['finance_accounts', 'udhar_entries', 'recurring_rules', 'bill_reminders'];
  const existingRows = new Map<V4ImportTable, Array<Record<string, unknown>>>();

  // Phase 0: Read existing cloud state (owner-scoped) to prevent duplicates/overwrites & map accounts
  for (const tbl of tablesNeeded) {
    if (!isCurrent()) return result;
    const res = await adapter.selectRows(tbl, userId);
    if (res.error) {
      if (isMissingTableErr(res.error.message, res.error.code)) {
        result.status = 'missing_schema';
        result.unconfirmed = { ...preview };
        result.errors.push(`Cloud table ${tbl} is missing — run Supabase migrations before importing.`);
        return result;
      }
      if (isNetworkLikelyError(res.error.message)) {
        result.status = 'offline';
        result.unconfirmed = { ...preview };
        result.errors.push(`Network error while reading ${tbl}: ${res.error.message}`);
        return result;
      }
      result.status = 'partial_failure';
      result.unconfirmed = { ...preview };
      result.errors.push(`Failed reading ${tbl}: ${res.error.message}`);
      return result;
    }
    existingRows.set(tbl, res.data ?? []);
  }

  const cloudAccounts = existingRows.get('finance_accounts') ?? [];
  const cloudAccountIdSet = new Set(cloudAccounts.map((r) => normalizeText(r.id)).filter(Boolean));
  const accountIdMap = new Map<string, string>();
  const failedAccountLocalIds = new Set<string>();

  // Pre-seed accountIdMap from any local accounts already present on cloud (crucial for retries!)
  for (const acc of params.allLocalAccounts ?? []) {
    const mutId = acc.clientMutationId || `local-acc:${acc.id || fpAccount(acc.name, acc.kind)}`;
    const targetId = isValidUuid(acc.id) ? acc.id : deterministicImportUuid(userId, 'acc', mutId);
    const match = findCloudRowByIdMutOrFp(
      cloudAccounts,
      targetId,
      mutId,
      fpAccount(acc.name, acc.kind),
      (r) => fpAccount(normalizeText(r.name), normalizeText(r.kind)),
    );
    if (match) {
      const matchedId = normalizeText(match.row.id);
      if (matchedId) {
        accountIdMap.set(acc.id, matchedId);
      }
    }
  }

  const expectedAccountsToVerify: Array<{ local: FinanceAccount; targetId: string; mutId: string }> = [];
  const expectedUdharToVerify: Array<{
    local: UdharEntry;
    targetId: string;
    normalized: NormalizedImportUdhar;
  }> = [];
  const expectedRecurringToVerify: Array<{
    local: RecurringRule;
    targetId: string;
    mutId: string;
    mappedAccountId: string | null;
  }> = [];
  const expectedBillsToVerify: Array<{ local: BillReminder; targetId: string; mutId: string }> = [];

  let sawOffline = false;
  let sawMissingSchema = false;

  const insertWithFallback = async (
    table: V4ImportTable,
    payload: Record<string, unknown>,
  ): Promise<{ ok: boolean; duplicate?: boolean; error?: V4ImportDbError }> => {
    const first = await adapter.insertRow(table, payload);
    if (!first.error) return { ok: true };
    if (isUniqueViolationErr(first.error.message, first.error.code)) {
      return { ok: true, duplicate: true };
    }
    if (isMissingSchemaColumnErr(first.error.message, first.error.code)) {
      const stripped = { ...payload };
      if (table === 'udhar_entries' && /is_historical/i.test(first.error.message)) {
        delete stripped.is_historical;
      } else {
        delete stripped.client_mutation_id;
        if (table === 'udhar_entries') delete stripped.is_historical;
      }
      const second = await adapter.insertRow(table, stripped);
      if (!second.error) return { ok: true };
      if (isUniqueViolationErr(second.error.message, second.error.code)) {
        return { ok: true, duplicate: true };
      }
      if (
        table === 'udhar_entries' &&
        isMissingSchemaColumnErr(second.error.message, second.error.code)
      ) {
        const strippedBoth = { ...payload };
        delete strippedBoth.is_historical;
        delete strippedBoth.client_mutation_id;
        const third = await adapter.insertRow(table, strippedBoth);
        if (!third.error) return { ok: true };
        if (isUniqueViolationErr(third.error.message, third.error.code)) {
          return { ok: true, duplicate: true };
        }
        return { ok: false, error: third.error };
      }
      return { ok: false, error: second.error };
    }
    return { ok: false, error: first.error };
  };

  // Phase 1: Import Accounts first so accountIdMap is complete before Udhar / Recurring
  for (const acc of preview.accountsToImport) {
    if (!isCurrent()) return result;
    const fp = fpAccount(acc.name, acc.kind);
    const mutId = acc.clientMutationId || `local-acc:${acc.id || fp}`;
    const targetId = isValidUuid(acc.id) ? acc.id : deterministicImportUuid(userId, 'acc', mutId);
    const match = findCloudRowByIdMutOrFp(
      cloudAccounts,
      targetId,
      mutId,
      fp,
      (r) => fpAccount(normalizeText(r.name), normalizeText(r.kind)),
    );
    if (match) {
      const matchedId = normalizeText(match.row.id);
      if (matchedId) accountIdMap.set(acc.id, matchedId);
      if (match.matchedByIdentity) {
        expectedAccountsToVerify.push({ local: acc, targetId: matchedId || targetId, mutId });
      } else {
        result.skippedExistingCounts.accounts += 1;
      }
      continue;
    }

    const ins = await insertWithFallback('finance_accounts', {
      id: targetId,
      user_id: userId,
      name: acc.name.trim(),
      kind: acc.kind,
      opening_balance: acc.openingBalance,
      credit_limit: acc.creditLimit ?? null,
      upi_enabled: Boolean(acc.upiEnabled),
      is_default: Boolean(acc.isDefault),
      is_archived: Boolean(acc.isArchived),
      notes: normalizeNullableText(acc.notes),
      client_mutation_id: mutId,
    });
    if (!ins.ok && ins.error) {
      failedAccountLocalIds.add(acc.id);
      result.unconfirmed.accountsToImport.push(acc);
      result.errors.push(`Account "${acc.name}": ${ins.error.message}`);
      if (isMissingTableErr(ins.error.message, ins.error.code)) sawMissingSchema = true;
      else if (isNetworkLikelyError(ins.error.message)) sawOffline = true;
      continue;
    }
    accountIdMap.set(acc.id, targetId);
    if (!ins.duplicate) result.insertedCounts.accounts += 1;
    expectedAccountsToVerify.push({ local: acc, targetId, mutId });
  }

  const resolveLinkedAccountId = (rawAccId: string | null | undefined): { ok: boolean; value: string | null } => {
    const trimmed = normalizeNullableText(rawAccId);
    if (!trimmed) return { ok: true, value: null };
    if (accountIdMap.has(trimmed)) return { ok: true, value: accountIdMap.get(trimmed)! };
    if (cloudAccountIdSet.has(trimmed)) return { ok: true, value: trimmed };
    if (failedAccountLocalIds.has(trimmed)) return { ok: false, value: trimmed };
    // Unknown legacy orphan ID string — preserve verbatim instead of silently dropping to null
    return { ok: true, value: trimmed };
  };

  // Phase 2: Import Udhar entries via dedicated path preserving repayments, status, notes & mapped accountId.
  // A fingerprint match alone is ONLY a possible duplicate: skip only if repayment amount, history & status agree.
  const cloudUdhar = existingRows.get('udhar_entries') ?? [];
  const pushConflict = (local: UdharEntry, cloudRow: Record<string, unknown>, localNormalized?: NormalizedImportUdhar) => {
    const cloudEntry = cloudRowToUdharEntry(cloudRow);
    const localRepaid = localNormalized ? localNormalized.repaidAmount : local.repaidAmount;
    const localStatus = localNormalized ? localNormalized.status : local.status;
    result.unconfirmed.udharConflicts.push({
      local,
      cloud: cloudEntry,
      reason: 'repayment_mismatch',
    });
    result.errors.push(
      `Udhar "${local.personName}": needs review (local ₹${localRepaid} repaid / ${localStatus} vs cloud ₹${cloudEntry.repaidAmount} repaid / ${cloudEntry.status}).`,
    );
  };

  // Re-check any already-flagged conflicts from preview so they stay visible until reconciled
  for (const conflict of preview.udharConflicts ?? []) {
    if (!isCurrent()) return result;
    const u = conflict.local;
    const fp = fpUdhar(u.personName, u.direction, u.principalAmount, u.entryDate);
    const mutId = u.clientMutationId || `local-udhar:${u.id || fp}`;
    const targetId = isValidUuid(u.id) ? u.id : deterministicImportUuid(userId, 'udhar', mutId);
    const match = findCloudRowByIdMutOrFp(
      cloudUdhar,
      targetId,
      mutId,
      fp,
      (r) =>
        fpUdhar(
          normalizeText(r.person_name),
          normalizeText(r.direction),
          Number(r.principal_amount ?? 0),
          normalizeText(r.entry_date),
        ),
    );
    if (!match) {
      result.unconfirmed.udharConflicts.push(conflict);
      result.errors.push(`Udhar "${u.personName}": conflict remains unresolved (cloud row changed or missing).`);
      continue;
    }
    const cloudEntry = cloudRowToUdharEntry(match.row);
    if (doUdharRepaymentsAgree(u, cloudEntry)) {
      result.skippedExistingCounts.udhar += 1;
    } else {
      pushConflict(u, match.row);
    }
  }

  for (const u of preview.udharToImport) {
    if (!isCurrent()) return result;
    const fp = fpUdhar(u.personName, u.direction, u.principalAmount, u.entryDate);
    const mutId = u.clientMutationId || `local-udhar:${u.id || fp}`;
    const targetId = isValidUuid(u.id) ? u.id : deterministicImportUuid(userId, 'udhar', mutId);

    const linked = resolveLinkedAccountId(u.accountId);
    if (!linked.ok) {
      result.unconfirmed.udharToImport.push(u);
      result.errors.push(`Udhar "${u.personName}": waiting for linked account to finish importing.`);
      continue;
    }
    const normalized = normalizeImportedUdharRecord(u, linked.value, mutId);

    const match = findCloudRowByIdMutOrFp(
      cloudUdhar,
      targetId,
      mutId,
      fp,
      (r) =>
        fpUdhar(
          normalizeText(r.person_name),
          normalizeText(r.direction),
          Number(r.principal_amount ?? 0),
          normalizeText(r.entry_date),
        ),
    );
    if (match) {
      const cloudEntry = cloudRowToUdharEntry(match.row);
      const agrees = doUdharRepaymentsAgree(normalized, cloudEntry);
      if (!agrees) {
        // Differing repayment amount, history, or status -> NEEDS REVIEW!
        // Never overwrite cloud row, never insert a second loan, never mark batch verified.
        pushConflict(u, match.row, normalized);
        continue;
      }
      if (match.matchedByIdentity) {
        expectedUdharToVerify.push({
          local: u,
          targetId: normalizeText(match.row.id) || targetId,
          normalized,
        });
      } else {
        // Fingerprint match ONLY skipped when repayment amount, history, and status ALL agree.
        result.skippedExistingCounts.udhar += 1;
      }
      continue;
    }

    let restoredViaRpc = false;
    let fallbackNeeded = typeof adapter.restoreUdharBundle !== 'function';
    let resolvedTargetId = targetId;

    if (adapter.restoreUdharBundle) {
      const rpcRes = await adapter.restoreUdharBundle({
        p_id: targetId,
        p_person_name: normalized.personName,
        p_direction: normalized.direction,
        p_principal_amount: normalized.principalAmount,
        p_repaid_amount: normalized.repaidAmount,
        p_interest_amount: normalized.interestAmount,
        p_entry_date: normalized.entryDate,
        p_due_date: normalized.dueDate,
        p_status: normalized.status,
        p_account_id: normalized.accountId,
        p_payment_method: normalized.paymentMethod,
        p_is_historical: u.isHistorical ?? true,
        p_notes: normalized.notes,
        p_repayments: normalized.repayments,
        p_client_mutation_id: normalized.clientMutationId,
        p_principal_expense: null,
        p_repayment_expenses: [],
      });
      if (rpcRes.error) {
        const missingBundleRpc =
          rpcRes.error.code === 'PGRST202' ||
          rpcRes.error.code === '42883' ||
          isMissingRpcError(rpcRes.error.message);
        if (missingBundleRpc) {
          fallbackNeeded = true;
        } else {
          result.unconfirmed.udharToImport.push(u);
          result.errors.push(`Udhar "${u.personName}": ${rpcRes.error.message}`);
          if (isMissingTableErr(rpcRes.error.message, rpcRes.error.code)) sawMissingSchema = true;
          else if (isNetworkLikelyError(rpcRes.error.message)) sawOffline = true;
          continue;
        }
      } else {
        restoredViaRpc = true;
        const status = normalizeText(rpcRes.data?.status);
        if (typeof rpcRes.data?.udhar_id === 'string' && rpcRes.data.udhar_id.trim()) {
          resolvedTargetId = rpcRes.data.udhar_id.trim();
        }
        if (status !== 'already_exists') {
          result.insertedCounts.udhar += 1;
        }
        expectedUdharToVerify.push({ local: u, targetId: resolvedTargetId, normalized });
      }
    }

    if (!restoredViaRpc && fallbackNeeded) {
      const ins = await insertWithFallback('udhar_entries', {
        id: targetId,
        user_id: userId,
        person_name: normalized.personName,
        direction: normalized.direction,
        principal_amount: normalized.principalAmount,
        repaid_amount: normalized.repaidAmount,
        interest_amount: normalized.interestAmount,
        entry_date: normalized.entryDate,
        due_date: normalized.dueDate,
        status: normalized.status,
        account_id: normalized.accountId,
        payment_method: normalized.paymentMethod,
        is_historical: Boolean(u.isHistorical ?? true),
        notes: normalized.notes,
        repayments: normalized.repayments,
        client_mutation_id: normalized.clientMutationId,
      });
      if (!ins.ok && ins.error) {
        result.unconfirmed.udharToImport.push(u);
        result.errors.push(`Udhar "${u.personName}": ${ins.error.message}`);
        if (isMissingTableErr(ins.error.message, ins.error.code)) sawMissingSchema = true;
        else if (isNetworkLikelyError(ins.error.message)) sawOffline = true;
        continue;
      }
      if (!ins.duplicate) result.insertedCounts.udhar += 1;
      expectedUdharToVerify.push({ local: u, targetId, normalized });
    }
  }

  // Phase 3: Import Recurring Rules with mapped accountId
  const cloudRecurring = existingRows.get('recurring_rules') ?? [];
  for (const rec of preview.recurringToImport) {
    if (!isCurrent()) return result;
    const fp = fpRecurring(rec.description, rec.amount, rec.frequency, rec.dayOfMonth);
    const mutId = rec.clientMutationId || `local-rec:${rec.id || fp}`;
    const targetId = isValidUuid(rec.id) ? rec.id : deterministicImportUuid(userId, 'rec', mutId);
    const linked = resolveLinkedAccountId(rec.accountId);
    if (!linked.ok) {
      result.unconfirmed.recurringToImport.push(rec);
      result.errors.push(`Recurring "${rec.description}": waiting for linked account to finish importing.`);
      continue;
    }
    const match = findCloudRowByIdMutOrFp(
      cloudRecurring,
      targetId,
      mutId,
      fp,
      (r) =>
        fpRecurring(
          normalizeText(r.description),
          Number(r.amount ?? 0),
          normalizeText(r.frequency),
          r.day_of_month === null || r.day_of_month === undefined ? null : Number(r.day_of_month),
        ),
    );
    if (match) {
      if (match.matchedByIdentity) {
        expectedRecurringToVerify.push({
          local: rec,
          targetId: normalizeText(match.row.id) || targetId,
          mutId,
          mappedAccountId: linked.value,
        });
      } else {
        result.skippedExistingCounts.recurring += 1;
      }
      continue;
    }

    const ins = await insertWithFallback('recurring_rules', {
      id: targetId,
      user_id: userId,
      description: rec.description.trim(),
      amount: rec.amount,
      category: rec.category,
      transaction_type: rec.transactionType,
      payment_method: rec.paymentMethod,
      account_id: linked.value,
      frequency: rec.frequency,
      day_of_month: rec.dayOfMonth ?? null,
      next_due_date: rec.nextDueDate,
      active: Boolean(rec.active),
      notes: normalizeNullableText(rec.notes),
      client_mutation_id: mutId,
    });
    if (!ins.ok && ins.error) {
      result.unconfirmed.recurringToImport.push(rec);
      result.errors.push(`Recurring "${rec.description}": ${ins.error.message}`);
      if (isMissingTableErr(ins.error.message, ins.error.code)) sawMissingSchema = true;
      else if (isNetworkLikelyError(ins.error.message)) sawOffline = true;
      continue;
    }
    if (!ins.duplicate) result.insertedCounts.recurring += 1;
    expectedRecurringToVerify.push({ local: rec, targetId, mutId, mappedAccountId: linked.value });
  }

  // Phase 4: Import Bill Reminders preserving isPaid, lastPaidDate & paymentHistory
  const cloudBills = existingRows.get('bill_reminders') ?? [];
  for (const b of preview.billsToImport) {
    if (!isCurrent()) return result;
    const fp = fpBill(b.title, b.amount, b.category, b.dueDate);
    const mutId = b.clientMutationId || `local-bill:${b.id || fp}`;
    const targetId = isValidUuid(b.id) ? b.id : deterministicImportUuid(userId, 'bill', mutId);
    const match = findCloudRowByIdMutOrFp(
      cloudBills,
      targetId,
      mutId,
      fp,
      (r) =>
        fpBill(
          normalizeText(r.title),
          Number(r.amount ?? 0),
          normalizeText(r.category),
          normalizeText(r.due_date),
        ),
    );
    if (match) {
      if (match.matchedByIdentity) {
        expectedBillsToVerify.push({
          local: b,
          targetId: normalizeText(match.row.id) || targetId,
          mutId,
        });
      } else {
        result.skippedExistingCounts.bills += 1;
      }
      continue;
    }

    const ins = await insertWithFallback('bill_reminders', {
      id: targetId,
      user_id: userId,
      title: b.title.trim(),
      category: b.category,
      amount: b.amount,
      due_date: b.dueDate,
      frequency: b.frequency,
      reminder_days_before: b.reminderDaysBefore,
      is_paid: Boolean(b.isPaid),
      last_paid_date: normalizeNullableText(b.lastPaidDate),
      notes: normalizeNullableText(b.notes),
      payment_history: normalizeBillHistory(b.paymentHistory),
      client_mutation_id: mutId,
    });
    if (!ins.ok && ins.error) {
      result.unconfirmed.billsToImport.push(b);
      result.errors.push(`Bill "${b.title}": ${ins.error.message}`);
      if (isMissingTableErr(ins.error.message, ins.error.code)) sawMissingSchema = true;
      else if (isNetworkLikelyError(ins.error.message)) sawOffline = true;
      continue;
    }
    if (!ins.duplicate) result.insertedCounts.bills += 1;
    expectedBillsToVerify.push({ local: b, targetId, mutId });
  }

  // Phase 5: Mandatory fresh cloud read-back verification before marking snapshot clearable
  let readBackFailed = false;

  if (expectedAccountsToVerify.length > 0) {
    const rb = await adapter.selectRows('finance_accounts', userId);
    if (rb.error || !rb.data) {
      readBackFailed = true;
      if (rb.error && isNetworkLikelyError(rb.error.message)) sawOffline = true;
      result.unconfirmed.accountsToImport.push(...expectedAccountsToVerify.map((x) => x.local));
      result.errors.push(`Read-back verification failed for finance_accounts: ${rb.error?.message || 'empty'}`);
    } else {
      for (const item of expectedAccountsToVerify) {
        const row = rb.data.find(
          (r) =>
            normalizeText(r.id) === item.targetId ||
            normalizeText(r.client_mutation_id) === item.mutId,
        );
        if (row && verifyAccountRow(item.local, row)) {
          result.verifiedCounts.accounts += 1;
          accountIdMap.set(item.local.id, normalizeText(row.id) || item.targetId);
        } else {
          readBackFailed = true;
          result.unconfirmed.accountsToImport.push(item.local);
          result.errors.push(`Read-back mismatch for account "${item.local.name}".`);
        }
      }
    }
  }

  if (expectedUdharToVerify.length > 0) {
    const rb = await adapter.selectRows('udhar_entries', userId);
    if (rb.error || !rb.data) {
      readBackFailed = true;
      if (rb.error && isNetworkLikelyError(rb.error.message)) sawOffline = true;
      result.unconfirmed.udharToImport.push(...expectedUdharToVerify.map((x) => x.local));
      result.errors.push(`Read-back verification failed for udhar_entries: ${rb.error?.message || 'empty'}`);
    } else {
      for (const item of expectedUdharToVerify) {
        const row = rb.data.find(
          (r) =>
            normalizeText(r.id) === item.targetId ||
            normalizeText(r.client_mutation_id) === item.normalized.clientMutationId,
        );
        if (row && verifyUdharRow(item.normalized, row)) {
          result.verifiedCounts.udhar += 1;
        } else {
          readBackFailed = true;
          result.unconfirmed.udharToImport.push(item.local);
          result.errors.push(`Read-back mismatch for Udhar "${item.local.personName}".`);
        }
      }
    }
  }

  if (expectedRecurringToVerify.length > 0) {
    const rb = await adapter.selectRows('recurring_rules', userId);
    if (rb.error || !rb.data) {
      readBackFailed = true;
      if (rb.error && isNetworkLikelyError(rb.error.message)) sawOffline = true;
      result.unconfirmed.recurringToImport.push(...expectedRecurringToVerify.map((x) => x.local));
      result.errors.push(`Read-back verification failed for recurring_rules: ${rb.error?.message || 'empty'}`);
    } else {
      for (const item of expectedRecurringToVerify) {
        const row = rb.data.find(
          (r) =>
            normalizeText(r.id) === item.targetId ||
            normalizeText(r.client_mutation_id) === item.mutId,
        );
        if (row && verifyRecurringRow(item.local, item.mappedAccountId, row)) {
          result.verifiedCounts.recurring += 1;
        } else {
          readBackFailed = true;
          result.unconfirmed.recurringToImport.push(item.local);
          result.errors.push(`Read-back mismatch for recurring rule "${item.local.description}".`);
        }
      }
    }
  }

  if (expectedBillsToVerify.length > 0) {
    const rb = await adapter.selectRows('bill_reminders', userId);
    if (rb.error || !rb.data) {
      readBackFailed = true;
      if (rb.error && isNetworkLikelyError(rb.error.message)) sawOffline = true;
      result.unconfirmed.billsToImport.push(...expectedBillsToVerify.map((x) => x.local));
      result.errors.push(`Read-back verification failed for bill_reminders: ${rb.error?.message || 'empty'}`);
    } else {
      for (const item of expectedBillsToVerify) {
        const row = rb.data.find(
          (r) =>
            normalizeText(r.id) === item.targetId ||
            normalizeText(r.client_mutation_id) === item.mutId,
        );
        if (row && verifyBillRow(item.local, row)) {
          result.verifiedCounts.bills += 1;
        } else {
          readBackFailed = true;
          result.unconfirmed.billsToImport.push(item.local);
          result.errors.push(`Read-back mismatch for bill "${item.local.title}".`);
        }
      }
    }
  }

  result.accountIdMap = Object.fromEntries(accountIdMap.entries());
  const conflictCount = result.unconfirmed.udharConflicts.length;
  const unconfirmedTotal =
    result.unconfirmed.accountsToImport.length +
    result.unconfirmed.udharToImport.length +
    result.unconfirmed.recurringToImport.length +
    result.unconfirmed.billsToImport.length +
    conflictCount;
  result.unconfirmed.hasData = unconfirmedTotal > 0;

  if (sawMissingSchema) {
    result.status = 'missing_schema';
    result.snapshotSafeToClear = false;
  } else if (sawOffline && unconfirmedTotal > 0) {
    result.status = 'offline';
    result.snapshotSafeToClear = false;
  } else if (conflictCount > 0) {
    // NEVER mark batch verified or allow clearing snapshot while any Udhar conflict remains
    result.status = 'needs_review';
    result.snapshotSafeToClear = false;
  } else if (readBackFailed && unconfirmedTotal > 0) {
    result.status = 'verification_failed';
    result.snapshotSafeToClear = false;
  } else if (unconfirmedTotal > 0) {
    result.status = 'partial_failure';
    result.snapshotSafeToClear = false;
  } else {
    result.status = 'verified';
    result.snapshotSafeToClear = true;
  }

  return result;
}
