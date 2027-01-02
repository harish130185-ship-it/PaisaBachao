import type {
  AppDataState,
  BillHistoryEntry,
  BillReminder,
  ExpenseCategory,
  ExpenseEntry,
  FinanceAccount,
  IncomeEntry,
  OfferEntry,
  PriceQuoteItem,
  RechargePlan,
  RecurringRule,
  SavedBasketComparison,
  SavingsGoal,
  ShoppingItem,
  ShoppingList,
  StoreConfigItem,
  UdharEntry,
  WishlistItem,
} from '@/types/domain';
import {
  doUdharRepaymentsAgree,
  isValidUuid,
  type V4UdharImportConflict,
} from './cloudSyncHelpers';
import { toPaise } from './finance';
import { createDefaultAppState, migrateV1ObjectToV2 } from './migrationV1';
import { sha256HexPrefix } from './paymentNotificationParser';
import { isLinkedUdharExpense } from './udharAccounting';

export type CloudRestoreTable =
  | 'expense_categories'
  | 'finance_accounts'
  | 'udhar_entries'
  | 'recurring_rules'
  | 'incomes'
  | 'expenses'
  | 'savings_goals'
  | 'bill_reminders'
  | 'bill_records'
  | 'shopping_lists'
  | 'shopping_items'
  | 'store_configs'
  | 'price_quotes'
  | 'saved_basket_comparisons'
  | 'wishlist_items'
  | 'recharge_plans'
  | 'offers';

export interface CloudRestoreDbAdapter {
  selectRows: (
    table: CloudRestoreTable,
    userId: string,
  ) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string; code?: string } | null }>;
  insertRow: (
    table: CloudRestoreTable,
    payload: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown> | null; error: { message: string; code?: string } | null }>;
  upsertRow?: (
    table: CloudRestoreTable,
    payload: Record<string, unknown>,
    onConflict: string,
  ) => Promise<{ data: Record<string, unknown> | null; error: { message: string; code?: string } | null }>;
  restoreUdharBundle?: (
    rpcParams: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown> | null; error: { message: string; code?: string } | null }>;
}

export interface CloudRestoreCounts {
  categories: number;
  accounts: number;
  udharEntries: number;
  recurringRules: number;
  incomes: number;
  expenses: number;
  goals: number;
  billReminders: number;
  billHistory: number;
  shoppingLists: number;
  shoppingItems: number;
  storeConfigs: number;
  priceQuotes: number;
  savedComparisons: number;
  wishlist: number;
  rechargePlans: number;
  offers: number;
}

export interface CloudRestorePreview {
  sourceSchema: 'v1' | 'v2_v4' | 'encrypted_pbbackup';
  hasNewRecords: boolean;
  totalNew: number;
  totalSkipped: number;
  newCounts: CloudRestoreCounts;
  skippedCounts: CloudRestoreCounts;
  udharConflicts: V4UdharImportConflict[];
  incoming: AppDataState;
}

export type CloudRestoreOverallStatus =
  | 'verified'
  | 'needs_review'
  | 'partial_failure'
  | 'offline'
  | 'error';

export interface CloudRestoreResult {
  status: CloudRestoreOverallStatus;
  verifiedCounts: CloudRestoreCounts;
  totalVerified: number;
  failedCount: number;
  missingTables: CloudRestoreTable[];
  udharConflicts: V4UdharImportConflict[];
  errors: string[];
  message: string;
}

function emptyCounts(): CloudRestoreCounts {
  return {
    categories: 0,
    accounts: 0,
    udharEntries: 0,
    recurringRules: 0,
    incomes: 0,
    expenses: 0,
    goals: 0,
    billReminders: 0,
    billHistory: 0,
    shoppingLists: 0,
    shoppingItems: 0,
    storeConfigs: 0,
    priceQuotes: 0,
    savedComparisons: 0,
    wishlist: 0,
    rechargePlans: 0,
    offers: 0,
  };
}

function sumCounts(c: CloudRestoreCounts): number {
  return Object.values(c).reduce((s, v) => s + v, 0);
}

const isMissingCol = (msg: string, code?: string): boolean =>
  code === 'PGRST204' ||
  code === '42703' ||
  /column .* does not exist|could not find the .* column/i.test(msg);

const isMissingTbl = (msg: string, code?: string): boolean =>
  code === '42P01' ||
  code === 'PGRST205' ||
  /relation .* does not exist|could not find the table/i.test(msg);

const isUniqueErr = (msg: string, code?: string): boolean =>
  code === '23505' || /duplicate key value|unique constraint/i.test(msg);

export function deterministicRestoreUuid(
  userId: string,
  table: string,
  stableKey: string,
): string {
  const hex = sha256HexPrefix(`pb-restore|${userId}|${table}|${stableKey}`, 32);
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variantNibble}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function stableMut(table: string, rawId: string | undefined, fallbackFp: string): string {
  const key = rawId && rawId.trim() ? rawId.trim() : sha256HexPrefix(fallbackFp, 16);
  return `restore-${table}-${key}`;
}

export function parseBackupJsonToState(
  jsonText: string,
  activeScope: string,
): { state: AppDataState; sourceSchema: 'v1' | 'v2_v4' } {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray(parsed.expenses) &&
    typeof parsed.budget === 'number' &&
    !parsed.profile
  ) {
    const converted = migrateV1ObjectToV2(parsed);
    return {
      sourceSchema: 'v1',
      state: {
        ...converted,
        profile: { ...converted.profile, id: activeScope },
      },
    };
  }
  // Support wrapped sanitized payload ({ schemaVersion, data: { ... } }) too
  const candidate =
    parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object' && !parsed.profile
      ? (parsed.data as Record<string, unknown>)
      : parsed;

  if (candidate && typeof candidate === 'object' && Array.isArray(candidate.expenses)) {
    const defaults = createDefaultAppState();
    const rawProfile = (candidate.profile ?? {}) as Partial<AppDataState['profile']>;
    return {
      sourceSchema: 'v2_v4',
      state: {
        ...defaults,
        ...(candidate as Partial<AppDataState>),
        profile: { ...defaults.profile, ...rawProfile, id: activeScope },
        categories: Array.isArray(candidate.categories) ? (candidate.categories as ExpenseCategory[]) : [],
        incomes: Array.isArray(candidate.incomes) ? (candidate.incomes as IncomeEntry[]) : [],
        expenses: candidate.expenses as ExpenseEntry[],
        goals: Array.isArray(candidate.goals) ? (candidate.goals as SavingsGoal[]) : [],
        billReminders: Array.isArray(candidate.billReminders) ? (candidate.billReminders as BillReminder[]) : [],
        billHistory: Array.isArray(candidate.billHistory) ? (candidate.billHistory as BillHistoryEntry[]) : [],
        shoppingLists: Array.isArray(candidate.shoppingLists) ? (candidate.shoppingLists as ShoppingList[]) : [],
        shoppingItems: Array.isArray(candidate.shoppingItems) ? (candidate.shoppingItems as ShoppingItem[]) : [],
        storeConfigs: Array.isArray(candidate.storeConfigs) ? (candidate.storeConfigs as StoreConfigItem[]) : [],
        priceQuotes: Array.isArray(candidate.priceQuotes) ? (candidate.priceQuotes as PriceQuoteItem[]) : [],
        savedComparisons: Array.isArray(candidate.savedComparisons) ? (candidate.savedComparisons as SavedBasketComparison[]) : [],
        wishlist: Array.isArray(candidate.wishlist) ? (candidate.wishlist as WishlistItem[]) : [],
        rechargePlans: Array.isArray(candidate.rechargePlans) ? (candidate.rechargePlans as RechargePlan[]) : [],
        offers: Array.isArray(candidate.offers) ? (candidate.offers as OfferEntry[]) : [],
        accounts: Array.isArray(candidate.accounts) ? (candidate.accounts as FinanceAccount[]) : [],
        udharEntries: Array.isArray(candidate.udharEntries) ? (candidate.udharEntries as UdharEntry[]) : [],
        recurringRules: Array.isArray(candidate.recurringRules) ? (candidate.recurringRules as RecurringRule[]) : [],
      },
    };
  }
  throw new Error('Unrecognized backup JSON schema.');
}

const fpExpense = (e: ExpenseEntry) =>
  `${e.date}|${toPaise(e.amount)}|${e.description.trim().toLowerCase()}|${e.category.trim().toLowerCase()}|${e.transactionType ?? 'expense'}`;
const fpIncome = (i: IncomeEntry) =>
  `${i.receivedDate}|${toPaise(i.amount)}|${i.source.trim().toLowerCase()}|${i.frequency}`;
const fpGoal = (g: SavingsGoal) => `${g.title.trim().toLowerCase()}|${toPaise(g.targetAmount)}`;
const fpAccount = (a: FinanceAccount) => `${a.name.trim().toLowerCase()}|${a.kind}`;
const fpUdhar = (u: UdharEntry) =>
  `${u.personName.trim().toLowerCase()}|${u.direction}|${toPaise(u.principalAmount)}|${u.entryDate}`;
const fpRecurring = (r: RecurringRule) =>
  `${r.description.trim().toLowerCase()}|${toPaise(r.amount)}|${r.frequency}|${r.dayOfMonth ?? ''}`;
const fpBill = (b: BillReminder) =>
  `${b.title.trim().toLowerCase()}|${toPaise(b.amount)}|${b.category}|${b.dueDate}`;
const fpBillHist = (bh: BillHistoryEntry) =>
  bh.billHash || `${bh.storeName.trim().toLowerCase()}|${bh.billDate}|${toPaise(bh.totalAmount)}`;
const fpList = (l: ShoppingList) => l.name.trim().toLowerCase();
const fpItem = (it: ShoppingItem) => `${it.name.trim().toLowerCase()}|${it.unit}|${it.quantity}`;
const fpWishlist = (w: WishlistItem) =>
  `${w.name.trim().toLowerCase()}|${(w.storeName ?? '').trim().toLowerCase()}|${toPaise(w.targetPrice)}`;
const fpPlan = (p: RechargePlan) =>
  `${p.operator}|${toPaise(p.price)}|${p.validityDays}`;
const fpOffer = (o: OfferEntry) =>
  `${o.title.trim().toLowerCase()}|${o.merchant.trim().toLowerCase()}|${o.couponCode ?? ''}`;
const fpComp = (c: SavedBasketComparison) =>
  `${c.name.trim().toLowerCase()}|${toPaise(c.totalPayable)}|${c.itemCount}`;

export function buildCloudRestorePreview(
  incoming: AppDataState,
  current: AppDataState,
  sourceSchema: CloudRestorePreview['sourceSchema'] = 'v2_v4',
): CloudRestorePreview {
  const newCounts = emptyCounts();
  const skippedCounts = emptyCounts();
  const udharConflicts: V4UdharImportConflict[] = [];

  // Categories
  const curCatNames = new Set(current.categories.map((c) => c.name.trim().toLowerCase()));
  for (const c of incoming.categories ?? []) {
    if (!c.name?.trim() || curCatNames.has(c.name.trim().toLowerCase())) skippedCounts.categories += 1;
    else newCounts.categories += 1;
  }

  // Accounts
  const curAccIds = new Set((current.accounts ?? []).map((a) => a.id));
  const curAccMuts = new Set((current.accounts ?? []).map((a) => a.clientMutationId).filter(Boolean));
  const curAccFps = new Set((current.accounts ?? []).map(fpAccount));
  for (const a of incoming.accounts ?? []) {
    const mut = a.clientMutationId || stableMut('finance_accounts', a.id, fpAccount(a));
    if (curAccIds.has(a.id) || curAccMuts.has(mut) || curAccFps.has(fpAccount(a))) skippedCounts.accounts += 1;
    else newCounts.accounts += 1;
  }

  // Udhar (preserve repayment conflicts as Needs review)
  const curUdharById = new Map((current.udharEntries ?? []).map((u) => [u.id, u]));
  const curUdharByMut = new Map<string, UdharEntry>();
  const curUdharByFp = new Map<string, UdharEntry>();
  for (const cu of current.udharEntries ?? []) {
    if (cu.clientMutationId) curUdharByMut.set(cu.clientMutationId, cu);
    const fp = fpUdhar(cu);
    if (!curUdharByFp.has(fp)) curUdharByFp.set(fp, cu);
  }
  for (const u of incoming.udharEntries ?? []) {
    const mut = u.clientMutationId || stableMut('udhar_entries', u.id, fpUdhar(u));
    const match = curUdharById.get(u.id) ?? curUdharByMut.get(mut) ?? curUdharByFp.get(fpUdhar(u));
    if (match) {
      if (doUdharRepaymentsAgree(u, match)) skippedCounts.udharEntries += 1;
      else udharConflicts.push({ local: { ...u, clientMutationId: mut }, cloud: match, reason: 'repayment_mismatch' });
    } else {
      newCounts.udharEntries += 1;
    }
  }

  // Recurring rules
  const curRecIds = new Set((current.recurringRules ?? []).map((r) => r.id));
  const curRecMuts = new Set((current.recurringRules ?? []).map((r) => r.clientMutationId).filter(Boolean));
  const curRecFps = new Set((current.recurringRules ?? []).map(fpRecurring));
  for (const r of incoming.recurringRules ?? []) {
    const mut = r.clientMutationId || stableMut('recurring_rules', r.id, fpRecurring(r));
    if (curRecIds.has(r.id) || curRecMuts.has(mut) || curRecFps.has(fpRecurring(r))) skippedCounts.recurringRules += 1;
    else newCounts.recurringRules += 1;
  }

  // Incomes
  const curIncIds = new Set(current.incomes.map((i) => i.id));
  const curIncMuts = new Set(current.incomes.map((i) => i.clientMutationId).filter(Boolean));
  const curIncFps = new Set(current.incomes.map(fpIncome));
  for (const i of incoming.incomes ?? []) {
    const mut = i.clientMutationId || stableMut('incomes', i.id, fpIncome(i));
    if (curIncIds.has(i.id) || curIncMuts.has(mut) || curIncFps.has(fpIncome(i))) skippedCounts.incomes += 1;
    else newCounts.incomes += 1;
  }

  // Expenses
  const curExpIds = new Set(current.expenses.map((e) => e.id));
  const curExpMuts = new Set(current.expenses.map((e) => e.clientMutationId).filter(Boolean));
  const curExpFps = new Set(current.expenses.map(fpExpense));
  for (const e of incoming.expenses ?? []) {
    const mut = e.clientMutationId || stableMut('expenses', e.id, fpExpense(e));
    if (curExpIds.has(e.id) || curExpMuts.has(mut) || curExpFps.has(fpExpense(e))) skippedCounts.expenses += 1;
    else newCounts.expenses += 1;
  }

  // Goals
  const curGoalIds = new Set(current.goals.map((g) => g.id));
  const curGoalFps = new Set(current.goals.map(fpGoal));
  for (const g of incoming.goals ?? []) {
    if (curGoalIds.has(g.id) || curGoalFps.has(fpGoal(g))) skippedCounts.goals += 1;
    else newCounts.goals += 1;
  }

  // Bill reminders
  const curBillIds = new Set(current.billReminders.map((b) => b.id));
  const curBillMuts = new Set(current.billReminders.map((b) => b.clientMutationId).filter(Boolean));
  const curBillFps = new Set(current.billReminders.map(fpBill));
  for (const b of incoming.billReminders ?? []) {
    const mut = b.clientMutationId || stableMut('bill_reminders', b.id, fpBill(b));
    if (curBillIds.has(b.id) || curBillMuts.has(mut) || curBillFps.has(fpBill(b))) skippedCounts.billReminders += 1;
    else newCounts.billReminders += 1;
  }

  // Bill history
  const curBhIds = new Set(current.billHistory.map((b) => b.id));
  const curBhFps = new Set(current.billHistory.map(fpBillHist));
  for (const bh of incoming.billHistory ?? []) {
    if (curBhIds.has(bh.id) || curBhFps.has(fpBillHist(bh))) skippedCounts.billHistory += 1;
    else newCounts.billHistory += 1;
  }

  // Shopping lists & items
  const curListIds = new Set(current.shoppingLists.map((l) => l.id));
  const curListNames = new Set(current.shoppingLists.map(fpList));
  for (const l of incoming.shoppingLists ?? []) {
    if (curListIds.has(l.id) || curListNames.has(fpList(l))) skippedCounts.shoppingLists += 1;
    else newCounts.shoppingLists += 1;
  }
  const curItemIds = new Set(current.shoppingItems.map((it) => it.id));
  const curItemFps = new Set(current.shoppingItems.map(fpItem));
  for (const it of incoming.shoppingItems ?? []) {
    if (curItemIds.has(it.id) || curItemFps.has(fpItem(it))) skippedCounts.shoppingItems += 1;
    else newCounts.shoppingItems += 1;
  }

  // Store configs (only non-zero/customized configs count as new if absent or changed)
  for (const sc of incoming.storeConfigs ?? []) {
    const hasCustom =
      sc.deliveryFee > 0 ||
      sc.platformFee > 0 ||
      (sc.handlingFee ?? 0) > 0 ||
      sc.minOrderAmount > 0 ||
      sc.freeDeliveryAbove !== null ||
      sc.discountAmount > 0 ||
      Boolean(sc.couponCode) ||
      Boolean(sc.membershipFreeDelivery);
    if (!hasCustom) {
      skippedCounts.storeConfigs += 1;
    } else {
      const existing = current.storeConfigs.find((x) => x.store === sc.store);
      if (
        existing &&
        existing.deliveryFee === sc.deliveryFee &&
        existing.platformFee === sc.platformFee &&
        (existing.handlingFee ?? 0) === (sc.handlingFee ?? 0) &&
        existing.discountAmount === sc.discountAmount &&
        existing.minOrderAmount === sc.minOrderAmount
      ) {
        skippedCounts.storeConfigs += 1;
      } else {
        newCounts.storeConfigs += 1;
      }
    }
  }

  // Price quotes
  const curQuoteIds = new Set(current.priceQuotes.map((q) => q.id));
  for (const q of incoming.priceQuotes ?? []) {
    if (curQuoteIds.has(q.id)) skippedCounts.priceQuotes += 1;
    else newCounts.priceQuotes += 1;
  }

  // Saved comparisons
  const curCompIds = new Set(current.savedComparisons.map((c) => c.id));
  const curCompFps = new Set(current.savedComparisons.map(fpComp));
  for (const c of incoming.savedComparisons ?? []) {
    if (curCompIds.has(c.id) || curCompFps.has(fpComp(c))) skippedCounts.savedComparisons += 1;
    else newCounts.savedComparisons += 1;
  }

  // Wishlist
  const curWishIds = new Set(current.wishlist.map((w) => w.id));
  const curWishFps = new Set(current.wishlist.map(fpWishlist));
  for (const w of incoming.wishlist ?? []) {
    if (curWishIds.has(w.id) || curWishFps.has(fpWishlist(w))) skippedCounts.wishlist += 1;
    else newCounts.wishlist += 1;
  }

  // Recharge plans
  const curPlanIds = new Set(current.rechargePlans.map((p) => p.id));
  const curPlanFps = new Set(current.rechargePlans.map(fpPlan));
  for (const p of incoming.rechargePlans ?? []) {
    if (curPlanIds.has(p.id) || curPlanFps.has(fpPlan(p))) skippedCounts.rechargePlans += 1;
    else newCounts.rechargePlans += 1;
  }

  // Offers
  const curOfferIds = new Set(current.offers.map((o) => o.id));
  const curOfferFps = new Set(current.offers.map(fpOffer));
  for (const o of incoming.offers ?? []) {
    if (curOfferIds.has(o.id) || curOfferFps.has(fpOffer(o))) skippedCounts.offers += 1;
    else newCounts.offers += 1;
  }

  const totalNew = sumCounts(newCounts);
  const totalSkipped = sumCounts(skippedCounts);

  return {
    sourceSchema,
    hasNewRecords: totalNew > 0 || udharConflicts.length > 0,
    totalNew,
    totalSkipped,
    newCounts,
    skippedCounts,
    udharConflicts,
    incoming,
  };
}

function buildMissingSchemaFallback(
  table: CloudRestoreTable,
  payload: Record<string, unknown>,
  errorMessage?: string,
): Record<string, unknown> {
  const copy = { ...payload };
  if (table === 'udhar_entries') {
    if (errorMessage && /is_historical/i.test(errorMessage)) {
      delete copy.is_historical;
      return copy;
    }
    delete copy.is_historical;
  }
  delete copy.client_mutation_id;
  if (table === 'expenses') {
    delete copy.account_id;
    delete copy.to_account_id;
    delete copy.merchant;
    delete copy.person_name;
    delete copy.entry_source;
    delete copy.confidence_score;
    delete copy.udhar_entry_id;
    delete copy.entry_time;
  }
  if (table === 'incomes') {
    delete copy.payment_method;
    delete copy.updated_at;
  }
  if (table === 'savings_goals') {
    delete copy.icon;
    delete copy.transactions;
  }
  if (table === 'bill_reminders') {
    delete copy.anchor_day_of_month;
    delete copy.last_paid_installment_key;
  }
  if (table === 'price_quotes') {
    delete copy.pricing_mode;
  }
  if (table === 'bill_records') {
    delete copy.gst_amount;
    delete copy.discount_amount;
    delete copy.bill_hash;
  }
  return copy;
}

/**
 * Executes an owner-scoped, idempotent, read-back-verified cloud MERGE restore into Supabase.
 * - Never wipes existing cloud rows.
 * - Never overwrites conflicting Udhar repayment state (reports them as Needs review).
 * - Preserves deterministic IDs/mutation IDs so retries never duplicate records.
 * - Never reports success on partial failure or missing verification.
 */
export async function executeCloudMergeRestore(params: {
  userId: string;
  incoming: AppDataState;
  isOnline: boolean;
  adapter: CloudRestoreDbAdapter;
  isStillCurrent?: () => boolean;
}): Promise<CloudRestoreResult> {
  const { userId, incoming, isOnline, adapter, isStillCurrent = () => true } = params;
  const verifiedCounts = emptyCounts();
  const errors: string[] = [];
  const missingTablesSet = new Set<CloudRestoreTable>();
  const udharConflicts: V4UdharImportConflict[] = [];
  let failedCount = 0;

  if (!isOnline) {
    return {
      status: 'offline',
      verifiedCounts,
      totalVerified: 0,
      failedCount: 0,
      missingTables: [],
      udharConflicts: [],
      errors: ['You are offline. Reconnect to restore into your cloud account.'],
      message: 'Offline — backup was NOT restored to cloud. Original file and safety copy kept safe.',
    };
  }

  const readTable = async (table: CloudRestoreTable): Promise<Array<Record<string, unknown>> | null> => {
    const res = await adapter.selectRows(table, userId);
    if (res.error) {
      if (isMissingTbl(res.error.message, res.error.code)) {
        missingTablesSet.add(table);
        return null;
      }
      errors.push(`${table} read failed: ${res.error.message}`);
      failedCount += 1;
      return null;
    }
    return res.data ?? [];
  };

  const insertWithRetry = async (
    table: CloudRestoreTable,
    payload: Record<string, unknown>,
  ): Promise<{ id: string | null; duplicate: boolean; ok: boolean }> => {
    if (!isStillCurrent()) return { id: null, duplicate: false, ok: false };
    let res = await adapter.insertRow(table, payload);
    if (res.error && isMissingCol(res.error.message, res.error.code)) {
      res = await adapter.insertRow(table, buildMissingSchemaFallback(table, payload, res.error.message));
    }
    if (res.error) {
      if (isMissingTbl(res.error.message, res.error.code)) {
        missingTablesSet.add(table);
        return { id: null, duplicate: false, ok: false };
      }
      if (isUniqueErr(res.error.message, res.error.code)) {
        return { id: typeof payload.id === 'string' ? payload.id : null, duplicate: true, ok: true };
      }
      errors.push(`${table}: ${res.error.message}`);
      failedCount += 1;
      return { id: null, duplicate: false, ok: false };
    }
    const insertedId =
      typeof res.data?.id === 'string'
        ? res.data.id
        : typeof payload.id === 'string'
          ? payload.id
          : null;
    return { id: insertedId, duplicate: false, ok: true };
  };

  // Track inserted IDs / mutation IDs per table for strict read-back verification
  const expectedByTable = new Map<CloudRestoreTable, Array<{ id: string | null; mut?: string; fpKey?: string }>>();
  const recordExpected = (
    table: CloudRestoreTable,
    entry: { id: string | null; mut?: string; fpKey?: string },
  ) => {
    const arr = expectedByTable.get(table) ?? [];
    arr.push(entry);
    expectedByTable.set(table, arr);
  };

  // 1. Categories
  if ((incoming.categories ?? []).length > 0) {
    const existingCats = await readTable('expense_categories');
    if (existingCats !== null) {
      const catNames = new Set(existingCats.map((r) => String(r.name ?? '').trim().toLowerCase()));
      for (const c of incoming.categories) {
        const cleanName = c.name?.trim();
        if (!cleanName || catNames.has(cleanName.toLowerCase())) continue;
        const mut = c.clientMutationId || stableMut('expense_categories', c.id, cleanName.toLowerCase());
        const targetId = isValidUuid(c.id) ? c.id : deterministicRestoreUuid(userId, 'expense_categories', mut);
        const ins = await insertWithRetry('expense_categories', {
          id: targetId,
          user_id: userId,
          name: cleanName,
          monthly_limit: c.monthlyLimit ?? null,
          is_default: Boolean(c.isDefault),
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) {
          catNames.add(cleanName.toLowerCase());
          recordExpected('expense_categories', { id: ins.id, mut, fpKey: cleanName.toLowerCase() });
        }
      }
    }
  }

  // 2. Finance Accounts (map backup account IDs -> cloud account IDs)
  const accountIdMap = new Map<string, string>();
  if ((incoming.accounts ?? []).length > 0) {
    const existingAcc = await readTable('finance_accounts');
    if (existingAcc !== null) {
      const byId = new Set(existingAcc.map((r) => String(r.id)));
      const byMut = new Map<string, string>();
      const byFp = new Map<string, string>();
      for (const r of existingAcc) {
        const rid = String(r.id);
        if (typeof r.client_mutation_id === 'string') byMut.set(r.client_mutation_id, rid);
        byFp.set(`${String(r.name ?? '').trim().toLowerCase()}|${String(r.kind ?? '')}`, rid);
      }
      for (const a of incoming.accounts ?? []) {
        const fp = fpAccount(a);
        const mut = a.clientMutationId || stableMut('finance_accounts', a.id, fp);
        const matchId = byId.has(a.id) ? a.id : byMut.get(mut) ?? byFp.get(fp);
        if (matchId) {
          accountIdMap.set(a.id, matchId);
          continue;
        }
        const targetId = isValidUuid(a.id) ? a.id : deterministicRestoreUuid(userId, 'finance_accounts', mut);
        const ins = await insertWithRetry('finance_accounts', {
          id: targetId,
          user_id: userId,
          name: a.name,
          kind: a.kind,
          opening_balance: a.openingBalance,
          credit_limit: a.creditLimit ?? null,
          upi_enabled: Boolean(a.upiEnabled),
          is_default: Boolean(a.isDefault),
          is_archived: Boolean(a.isArchived),
          notes: a.notes ?? null,
          client_mutation_id: mut,
        });
        if (ins.ok && ins.id) {
          accountIdMap.set(a.id, ins.id);
          if (!ins.duplicate) recordExpected('finance_accounts', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 3. Expenses (restore ordinary expenses BEFORE bills so linkedExpenseId resolves;
  //    hold linked Udhar movements to restore atomically with their parent Udhar entry in step 5)
  const expenseIdMap = new Map<string, string>();
  const linkedExpensesByUdharKey = new Map<string, ExpenseEntry[]>();
  const orphanLinkedExpenses: ExpenseEntry[] = [];
  const incomingUdharIdSet = new Set((incoming.udharEntries ?? []).map((u) => u.id));
  const useAtomicUdharRestore = typeof adapter.restoreUdharBundle === 'function';

  const resolveLinkedUdharKey = (e: ExpenseEntry): string | null => {
    if (e.udharEntryId && e.udharEntryId.trim()) return e.udharEntryId.trim();
    if (typeof e.notes === 'string') {
      const m = e.notes.match(/\[udhar:([^\]\s]+)\]/i);
      if (m && m[1] && m[1].toLowerCase() !== 'repay_in' && m[1].toLowerCase() !== 'repay_out') {
        return m[1].trim();
      }
    }
    return null;
  };

  if ((incoming.expenses ?? []).length > 0) {
    const existingExp = await readTable('expenses');
    if (existingExp !== null) {
      const byId = new Set(existingExp.map((r) => String(r.id)));
      const byMut = new Map<string, string>();
      const byFp = new Map<string, string>();
      for (const r of existingExp) {
        const rid = String(r.id);
        if (typeof r.client_mutation_id === 'string') byMut.set(r.client_mutation_id, rid);
        const fp = `${String(r.expense_date ?? '')}|${toPaise(Number(r.amount) || 0)}|${String(r.description ?? '').trim().toLowerCase()}|${String(r.category ?? '').trim().toLowerCase()}|${String(r.transaction_type ?? 'expense')}`;
        if (!byFp.has(fp)) byFp.set(fp, rid);
      }
      for (const e of incoming.expenses ?? []) {
        if (useAtomicUdharRestore && isLinkedUdharExpense(e)) {
          const udharKey = resolveLinkedUdharKey(e);
          if (udharKey && incomingUdharIdSet.has(udharKey)) {
            const group = linkedExpensesByUdharKey.get(udharKey) ?? [];
            group.push(e);
            linkedExpensesByUdharKey.set(udharKey, group);
            continue;
          }
          const fp = fpExpense(e);
          const mut = e.clientMutationId || stableMut('expenses', e.id, fp);
          if (byId.has(e.id) || byMut.has(mut) || byFp.has(fp)) {
            const matchId = byId.has(e.id) ? e.id : byMut.get(mut) ?? byFp.get(fp);
            if (matchId) expenseIdMap.set(e.id, matchId);
            continue;
          }
          orphanLinkedExpenses.push(e);
          continue;
        }
        const fp = fpExpense(e);
        const mut = e.clientMutationId || stableMut('expenses', e.id, fp);
        const matchId = byId.has(e.id) ? e.id : byMut.get(mut) ?? byFp.get(fp);
        if (matchId) {
          expenseIdMap.set(e.id, matchId);
          continue;
        }
        const targetId = isValidUuid(e.id) ? e.id : deterministicRestoreUuid(userId, 'expenses', mut);
        const ins = await insertWithRetry('expenses', {
          id: targetId,
          user_id: userId,
          family_id: null,
          visibility: 'private', // Always owner-private on restore unless explicitly re-shared
          description: e.description,
          amount: e.amount,
          category: e.category,
          member_label: e.memberLabel || 'Me',
          expense_date: e.date,
          is_recurring: Boolean(e.isRecurring),
          recurrence_interval: e.recurrenceInterval ?? null,
          next_due_date: e.nextDueDate ?? null,
          bill_storage_path: null,
          notes: e.notes ?? null,
          payment_method: e.paymentMethod ?? 'other',
          transaction_type: e.transactionType ?? 'expense',
          deal_saved_amount: e.dealSavedAmount ?? 0,
          bill_hash: e.billHash ?? null,
          account_id: e.accountId ? (accountIdMap.get(e.accountId) ?? e.accountId) : null,
          to_account_id: e.toAccountId ? (accountIdMap.get(e.toAccountId) ?? e.toAccountId) : null,
          merchant: e.merchant ?? null,
          person_name: e.personName ?? null,
          entry_source: e.entrySource ?? 'import',
          confidence_score: e.confidenceScore ?? null,
          udhar_entry_id: e.udharEntryId ?? null,
          entry_time: e.time ?? null,
          client_mutation_id: mut,
        });
        if (ins.ok && ins.id) {
          expenseIdMap.set(e.id, ins.id);
          byId.add(ins.id);
          byMut.set(mut, ins.id);
          byFp.set(fp, ins.id);
          if (!ins.duplicate) recordExpected('expenses', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 4. Incomes
  if ((incoming.incomes ?? []).length > 0) {
    const existingInc = await readTable('incomes');
    if (existingInc !== null) {
      const byId = new Set(existingInc.map((r) => String(r.id)));
      const byMut = new Set(existingInc.map((r) => String(r.client_mutation_id ?? '')).filter(Boolean));
      const byFp = new Set(
        existingInc.map(
          (r) =>
            `${String(r.received_date ?? '')}|${toPaise(Number(r.amount) || 0)}|${String(r.source ?? '').trim().toLowerCase()}|${String(r.frequency ?? 'monthly')}`,
        ),
      );
      for (const i of incoming.incomes ?? []) {
        const fp = fpIncome(i);
        const mut = i.clientMutationId || stableMut('incomes', i.id, fp);
        if (byId.has(i.id) || byMut.has(mut) || byFp.has(fp)) continue;
        const targetId = isValidUuid(i.id) ? i.id : deterministicRestoreUuid(userId, 'incomes', mut);
        const ins = await insertWithRetry('incomes', {
          id: targetId,
          user_id: userId,
          source: i.source,
          amount: i.amount,
          frequency: i.frequency,
          received_date: i.receivedDate,
          payment_method: i.paymentMethod ?? 'other',
          notes: i.notes ?? null,
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) {
          byId.add(targetId);
          byMut.add(mut);
          byFp.add(fp);
          recordExpected('incomes', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 5. Udhar entries (preserve repayments, never overwrite differing cloud state)
  if ((incoming.udharEntries ?? []).length > 0) {
    const existingUdhar = await readTable('udhar_entries');
    if (existingUdhar !== null) {
      const rowToUdhar = (r: Record<string, unknown>): UdharEntry => ({
        id: String(r.id),
        personName: String(r.person_name ?? ''),
        direction: r.direction === 'received' ? 'received' : 'given',
        principalAmount: Number(r.principal_amount ?? 0),
        repaidAmount: Number(r.repaid_amount ?? 0),
        interestAmount: Number(r.interest_amount ?? 0),
        entryDate: String(r.entry_date ?? ''),
        dueDate: typeof r.due_date === 'string' ? r.due_date : null,
        status: r.status === 'settled' || r.status === 'partial' ? r.status : 'open',
        accountId: typeof r.account_id === 'string' ? r.account_id : null,
        paymentMethod: (r.payment_method as UdharEntry['paymentMethod']) ?? 'upi',
        isHistorical: Boolean(r.is_historical),
        notes: typeof r.notes === 'string' ? r.notes : undefined,
        repayments: Array.isArray(r.repayments) ? (r.repayments as UdharEntry['repayments']) : [],
        clientMutationId: typeof r.client_mutation_id === 'string' ? r.client_mutation_id : undefined,
      });
      const byId = new Map(existingUdhar.map((r) => [String(r.id), rowToUdhar(r)]));
      const byMut = new Map<string, UdharEntry>();
      const byFp = new Map<string, UdharEntry>();
      for (const r of existingUdhar) {
        const u = rowToUdhar(r);
        if (u.clientMutationId) byMut.set(u.clientMutationId, u);
        const fp = fpUdhar(u);
        if (!byFp.has(fp)) byFp.set(fp, u);
      }
      for (const u of incoming.udharEntries ?? []) {
        const fp = fpUdhar(u);
        const mut = u.clientMutationId || stableMut('udhar_entries', u.id, fp);
        const match = byId.get(u.id) ?? byMut.get(mut) ?? byFp.get(fp);
        if (match) {
          if (!doUdharRepaymentsAgree(u, match)) {
            udharConflicts.push({ local: { ...u, clientMutationId: mut }, cloud: match, reason: 'repayment_mismatch' });
          }
          continue;
        }
        const targetId = isValidUuid(u.id) ? u.id : deterministicRestoreUuid(userId, 'udhar_entries', mut);
        const mappedAccountId = u.accountId ? (accountIdMap.get(u.accountId) ?? u.accountId) : null;
        const groupedExpenses = linkedExpensesByUdharKey.get(u.id) ?? [];

        const toExpPayload = (e: ExpenseEntry) => {
          const eFp = fpExpense(e);
          const eMut = e.clientMutationId || stableMut('expenses', e.id, eFp);
          const eTargetId = isValidUuid(e.id) ? e.id : deterministicRestoreUuid(userId, 'expenses', eMut);
          return {
            id: eTargetId,
            description: e.description,
            amount: e.amount,
            category: e.category,
            member_label: e.memberLabel || 'Me',
            expense_date: e.date,
            payment_method: e.paymentMethod ?? 'upi',
            transaction_type: e.transactionType ?? 'expense',
            account_id: e.accountId ? (accountIdMap.get(e.accountId) ?? e.accountId) : null,
            entry_source: e.entrySource ?? 'import',
            entry_time: e.time ?? null,
            notes: e.notes ?? null,
            client_mutation_id: eMut,
          };
        };

        const principalExp = groupedExpenses.find(
          (e) => e.transactionType === 'loan_given' || e.transactionType === 'loan_received',
        );
        const repaymentExps = groupedExpenses.filter((e) => e.transactionType === 'loan_repayment');
        const unhandledExps = groupedExpenses.filter(
          (e) => e !== principalExp && !repaymentExps.includes(e),
        );

        let restoredViaBundle = false;
        let bundleFallbackNeeded = false;

        if (useAtomicUdharRestore && adapter.restoreUdharBundle) {
          const rpcRes = await adapter.restoreUdharBundle({
            p_id: targetId,
            p_person_name: u.personName,
            p_direction: u.direction,
            p_principal_amount: u.principalAmount,
            p_repaid_amount: u.repaidAmount,
            p_interest_amount: u.interestAmount ?? 0,
            p_entry_date: u.entryDate,
            p_due_date: u.dueDate ?? null,
            p_status: u.status,
            p_account_id: mappedAccountId,
            p_payment_method: u.paymentMethod ?? 'upi',
            p_is_historical: Boolean(u.isHistorical),
            p_notes: u.notes ?? null,
            p_repayments: u.repayments ?? [],
            p_client_mutation_id: mut,
            p_principal_expense: principalExp ? toExpPayload(principalExp) : null,
            p_repayment_expenses: repaymentExps.map(toExpPayload),
          });
          if (rpcRes.error) {
            const isMissingBundleRpc =
              rpcRes.error.code === 'PGRST202' ||
              rpcRes.error.code === '42883' ||
              /could not find the function|function .* does not exist/i.test(rpcRes.error.message);
            if (isMissingBundleRpc) {
              bundleFallbackNeeded = true;
            } else {
              errors.push(`udhar_entries: ${rpcRes.error.message}`);
              failedCount += 1;
              continue;
            }
          } else {
            restoredViaBundle = true;
            const status = String(rpcRes.data?.status ?? '');
            const restoredUdharId =
              typeof rpcRes.data?.udhar_id === 'string' ? rpcRes.data.udhar_id : targetId;
            if (status !== 'already_exists') {
              recordExpected('udhar_entries', { id: restoredUdharId, mut, fpKey: fp });
            }
            const expIds = Array.isArray(rpcRes.data?.expense_ids)
              ? (rpcRes.data?.expense_ids as string[])
              : [];
            for (const eid of expIds) {
              if (typeof eid === 'string') {
                recordExpected('expenses', { id: eid });
              }
            }
            for (const extra of unhandledExps) {
              errors.push(`expenses: Unmatched linked Udhar expense (${extra.id}) was not restored.`);
              failedCount += 1;
            }
          }
        } else {
          bundleFallbackNeeded = !useAtomicUdharRestore;
        }

        if (!restoredViaBundle && bundleFallbackNeeded) {
          const ins = await insertWithRetry('udhar_entries', {
            id: targetId,
            user_id: userId,
            person_name: u.personName,
            direction: u.direction,
            principal_amount: u.principalAmount,
            repaid_amount: u.repaidAmount,
            interest_amount: u.interestAmount ?? 0,
            entry_date: u.entryDate,
            due_date: u.dueDate ?? null,
            status: u.status,
            account_id: mappedAccountId,
            payment_method: u.paymentMethod ?? 'upi',
            is_historical: Boolean(u.isHistorical),
            notes: u.notes ?? null,
            repayments: u.repayments ?? [],
            client_mutation_id: mut,
          });
          if (ins.ok && !ins.duplicate) {
            recordExpected('udhar_entries', { id: ins.id, mut, fpKey: fp });
          }
          // Pre-0015 legacy fallback: insert grouped linked expenses directly with remapped udhar_entry_id
          if (ins.ok && ins.id && groupedExpenses.length > 0) {
            for (const e of groupedExpenses) {
              const eFp = fpExpense(e);
              const eMut = e.clientMutationId || stableMut('expenses', e.id, eFp);
              const eTargetId = isValidUuid(e.id) ? e.id : deterministicRestoreUuid(userId, 'expenses', eMut);
              const expIns = await insertWithRetry('expenses', {
                id: eTargetId,
                user_id: userId,
                family_id: null,
                visibility: 'private',
                description: e.description,
                amount: e.amount,
                category: e.category,
                member_label: e.memberLabel || 'Me',
                expense_date: e.date,
                is_recurring: Boolean(e.isRecurring),
                recurrence_interval: e.recurrenceInterval ?? null,
                next_due_date: e.nextDueDate ?? null,
                bill_storage_path: null,
                notes: e.notes ?? null,
                payment_method: e.paymentMethod ?? 'other',
                transaction_type: e.transactionType ?? 'expense',
                deal_saved_amount: e.dealSavedAmount ?? 0,
                bill_hash: e.billHash ?? null,
                account_id: e.accountId ? (accountIdMap.get(e.accountId) ?? e.accountId) : null,
                to_account_id: e.toAccountId ? (accountIdMap.get(e.toAccountId) ?? e.toAccountId) : null,
                merchant: e.merchant ?? null,
                person_name: e.personName ?? null,
                entry_source: e.entrySource ?? 'import',
                confidence_score: e.confidenceScore ?? null,
                udhar_entry_id: ins.id,
                entry_time: e.time ?? null,
                client_mutation_id: eMut,
              });
              if (expIns.ok && expIns.id && !expIns.duplicate) {
                expenseIdMap.set(e.id, expIns.id);
                recordExpected('expenses', { id: expIns.id, mut: eMut, fpKey: eFp });
              }
            }
          }
        }
      }
    }
  }

  // Flag any standalone orphan linked Udhar expenses that lacked a matching Udhar entry
  if (orphanLinkedExpenses.length > 0) {
    for (const orphan of orphanLinkedExpenses) {
      errors.push(
        `expenses: Linked Udhar transaction "${orphan.description}" lacks a matching Udhar entry and was skipped (backup kept intact).`,
      );
      failedCount += 1;
    }
  }

  // 6. Recurring rules
  if ((incoming.recurringRules ?? []).length > 0) {
    const existingRec = await readTable('recurring_rules');
    if (existingRec !== null) {
      const byId = new Set(existingRec.map((r) => String(r.id)));
      const byMut = new Set(existingRec.map((r) => String(r.client_mutation_id ?? '')).filter(Boolean));
      const byFp = new Set(
        existingRec.map(
          (r) =>
            `${String(r.description ?? '').trim().toLowerCase()}|${toPaise(Number(r.amount) || 0)}|${String(r.frequency ?? 'monthly')}|${r.day_of_month ?? ''}`,
        ),
      );
      for (const r of incoming.recurringRules ?? []) {
        const fp = fpRecurring(r);
        const mut = r.clientMutationId || stableMut('recurring_rules', r.id, fp);
        if (byId.has(r.id) || byMut.has(mut) || byFp.has(fp)) continue;
        const targetId = isValidUuid(r.id) ? r.id : deterministicRestoreUuid(userId, 'recurring_rules', mut);
        const ins = await insertWithRetry('recurring_rules', {
          id: targetId,
          user_id: userId,
          description: r.description,
          amount: r.amount,
          category: r.category,
          transaction_type: r.transactionType,
          payment_method: r.paymentMethod ?? 'upi',
          account_id: r.accountId ? (accountIdMap.get(r.accountId) ?? r.accountId) : null,
          frequency: r.frequency,
          day_of_month: r.dayOfMonth ?? null,
          next_due_date: r.nextDueDate,
          active: Boolean(r.active),
          notes: r.notes ?? null,
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) {
          recordExpected('recurring_rules', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 7. Savings goals
  if ((incoming.goals ?? []).length > 0) {
    const existingGoals = await readTable('savings_goals');
    if (existingGoals !== null) {
      const byId = new Set(existingGoals.map((r) => String(r.id)));
      const byFp = new Set(
        existingGoals.map(
          (r) => `${String(r.title ?? '').trim().toLowerCase()}|${toPaise(Number(r.target_amount) || 0)}`,
        ),
      );
      for (const g of incoming.goals ?? []) {
        const fp = fpGoal(g);
        const mut = g.clientMutationId || stableMut('savings_goals', g.id, fp);
        if (byId.has(g.id) || byFp.has(fp)) continue;
        const targetId = isValidUuid(g.id) ? g.id : deterministicRestoreUuid(userId, 'savings_goals', mut);
        const ins = await insertWithRetry('savings_goals', {
          id: targetId,
          user_id: userId,
          title: g.title,
          target_amount: g.targetAmount,
          saved_amount: g.savedAmount,
          target_date: g.targetDate ?? null,
          status: g.status,
          icon: g.icon ?? 'piggy-bank',
          transactions: g.transactions ?? [],
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) {
          recordExpected('savings_goals', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 8. Bill reminders
  if ((incoming.billReminders ?? []).length > 0) {
    const existingBills = await readTable('bill_reminders');
    if (existingBills !== null) {
      const byId = new Set(existingBills.map((r) => String(r.id)));
      const byMut = new Set(existingBills.map((r) => String(r.client_mutation_id ?? '')).filter(Boolean));
      const byFp = new Set(
        existingBills.map(
          (r) =>
            `${String(r.title ?? '').trim().toLowerCase()}|${toPaise(Number(r.amount) || 0)}|${String(r.category ?? '')}|${String(r.due_date ?? '')}`,
        ),
      );
      for (const b of incoming.billReminders ?? []) {
        const fp = fpBill(b);
        const mut = b.clientMutationId || stableMut('bill_reminders', b.id, fp);
        if (byId.has(b.id) || byMut.has(mut) || byFp.has(fp)) continue;
        const targetId = isValidUuid(b.id) ? b.id : deterministicRestoreUuid(userId, 'bill_reminders', mut);
        const mappedLinked = b.linkedExpenseId
          ? (expenseIdMap.get(b.linkedExpenseId) ?? (isValidUuid(b.linkedExpenseId) ? b.linkedExpenseId : null))
          : null;
        const ins = await insertWithRetry('bill_reminders', {
          id: targetId,
          user_id: userId,
          title: b.title,
          category: b.category,
          amount: b.amount,
          due_date: b.dueDate,
          frequency: b.frequency,
          reminder_days_before: b.reminderDaysBefore,
          is_paid: Boolean(b.isPaid),
          last_paid_date: b.lastPaidDate ?? null,
          last_paid_installment_key: b.lastPaidInstallmentKey ?? null,
          anchor_day_of_month: b.anchorDayOfMonth ?? null,
          linked_expense_id: mappedLinked,
          notes: b.notes ?? null,
          payment_history: b.paymentHistory ?? [],
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) {
          recordExpected('bill_reminders', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 9. Bill records (OCR history)
  if ((incoming.billHistory ?? []).length > 0) {
    const existingBh = await readTable('bill_records');
    if (existingBh !== null) {
      const byId = new Set(existingBh.map((r) => String(r.id)));
      const byFp = new Set(
        existingBh.map(
          (r) =>
            String(r.bill_hash || '') ||
            `${String(r.store_name ?? '').trim().toLowerCase()}|${String(r.bill_date ?? '')}|${toPaise(Number(r.total_amount) || 0)}`,
        ),
      );
      for (const bh of incoming.billHistory ?? []) {
        const fp = fpBillHist(bh);
        const mut = bh.clientMutationId || stableMut('bill_records', bh.id, fp);
        if (byId.has(bh.id) || byFp.has(fp)) continue;
        const targetId = isValidUuid(bh.id) ? bh.id : deterministicRestoreUuid(userId, 'bill_records', mut);
        const ins = await insertWithRetry('bill_records', {
          id: targetId,
          user_id: userId,
          expense_id: bh.expenseId ? (expenseIdMap.get(bh.expenseId) ?? (isValidUuid(bh.expenseId) ? bh.expenseId : null)) : null,
          store_name: bh.storeName,
          bill_date: bh.billDate,
          total_amount: bh.totalAmount,
          gst_amount: bh.gstAmount ?? 0,
          discount_amount: bh.discountAmount ?? 0,
          bill_hash: bh.billHash || null,
          extracted_items: bh.items ?? [],
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) recordExpected('bill_records', { id: ins.id, mut, fpKey: fp });
      }
    }
  }

  // 10. Shopping lists -> items -> price quotes
  const listIdMap = new Map<string, string>();
  if ((incoming.shoppingLists ?? []).length > 0) {
    const existingLists = await readTable('shopping_lists');
    if (existingLists !== null) {
      const byId = new Set(existingLists.map((r) => String(r.id)));
      const byName = new Map(existingLists.map((r) => [String(r.name ?? '').trim().toLowerCase(), String(r.id)]));
      for (const l of incoming.shoppingLists ?? []) {
        const fp = fpList(l);
        const matchId = byId.has(l.id) ? l.id : byName.get(fp);
        if (matchId) {
          listIdMap.set(l.id, matchId);
          continue;
        }
        const mut = l.clientMutationId || stableMut('shopping_lists', l.id, fp);
        const targetId = isValidUuid(l.id) ? l.id : deterministicRestoreUuid(userId, 'shopping_lists', mut);
        const ins = await insertWithRetry('shopping_lists', {
          id: targetId,
          user_id: userId,
          name: l.name,
          is_shared: false,
          family_id: null,
          client_mutation_id: mut,
        });
        if (ins.ok && ins.id) {
          listIdMap.set(l.id, ins.id);
          if (!ins.duplicate) recordExpected('shopping_lists', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  const itemIdMap = new Map<string, string>();
  if ((incoming.shoppingItems ?? []).length > 0) {
    const existingItems = await readTable('shopping_items');
    if (existingItems !== null) {
      const byId = new Set(existingItems.map((r) => String(r.id)));
      const byFp = new Map(
        existingItems.map((r) => [`${String(r.name ?? '').trim().toLowerCase()}|${String(r.unit ?? '')}|${Number(r.quantity ?? 1)}`, String(r.id)]),
      );
      for (const it of incoming.shoppingItems ?? []) {
        const fp = fpItem(it);
        const matchId = byId.has(it.id) ? it.id : byFp.get(fp);
        if (matchId) {
          itemIdMap.set(it.id, matchId);
          continue;
        }
        const mappedListId = listIdMap.get(it.listId) ?? Array.from(listIdMap.values())[0];
        if (!mappedListId || !isValidUuid(mappedListId)) continue;
        const mut = it.clientMutationId || stableMut('shopping_items', it.id, fp);
        const targetId = isValidUuid(it.id) ? it.id : deterministicRestoreUuid(userId, 'shopping_items', mut);
        const ins = await insertWithRetry('shopping_items', {
          id: targetId,
          list_id: mappedListId,
          user_id: userId,
          name: it.name,
          quantity: it.quantity,
          unit: it.unit,
          preferred_brand: it.preferredBrand ?? null,
          is_custom: Boolean(it.isCustom),
          purchased: Boolean(it.purchased),
          local_shop_price: it.localShopPrice ?? null,
          client_mutation_id: mut,
        });
        if (ins.ok && ins.id) {
          itemIdMap.set(it.id, ins.id);
          if (!ins.duplicate) recordExpected('shopping_items', { id: ins.id, mut, fpKey: fp });
        }
      }
    }
  }

  // 10b. Store configs (customized only, owner-scoped upsert)
  if ((incoming.storeConfigs ?? []).length > 0 && adapter.upsertRow) {
    const existingStores = await readTable('store_configs');
    if (existingStores !== null) {
      const existingNames = new Set(existingStores.map((r) => String(r.store_name ?? '').trim().toLowerCase()));
      for (const sc of incoming.storeConfigs ?? []) {
        const hasCustom =
          sc.deliveryFee > 0 ||
          sc.platformFee > 0 ||
          (sc.handlingFee ?? 0) > 0 ||
          sc.minOrderAmount > 0 ||
          sc.freeDeliveryAbove !== null ||
          sc.discountAmount > 0 ||
          Boolean(sc.couponCode) ||
          Boolean(sc.membershipFreeDelivery);
        if (!hasCustom || existingNames.has(sc.store.trim().toLowerCase())) continue;
        const base = {
          user_id: userId,
          store_name: sc.store,
          delivery_fee: sc.deliveryFee,
          platform_fee: sc.platformFee,
          min_order_amount: sc.minOrderAmount,
          free_delivery_above: sc.freeDeliveryAbove,
          discount_amount: sc.discountAmount,
        };
        let res = await adapter.upsertRow(
          'store_configs',
          {
            ...base,
            handling_fee: sc.handlingFee ?? 0,
            coupon_code: sc.couponCode ?? null,
            coupon_min_order: sc.couponMinOrder ?? null,
            coupon_percent: sc.couponPercent ?? null,
            coupon_max_discount: sc.couponMaxDiscount ?? null,
            membership_free_delivery: Boolean(sc.membershipFreeDelivery),
            membership_note: sc.membershipNote ?? null,
          },
          'user_id,store_name',
        );
        if (res.error && isMissingCol(res.error.message, res.error.code)) {
          res = await adapter.upsertRow('store_configs', base, 'user_id,store_name');
        }
        if (res.error) {
          if (isMissingTbl(res.error.message, res.error.code)) missingTablesSet.add('store_configs');
          else {
            errors.push(`store_configs: ${res.error.message}`);
            failedCount += 1;
          }
        } else {
          recordExpected('store_configs', { id: typeof res.data?.id === 'string' ? res.data.id : null, fpKey: sc.store.trim().toLowerCase() });
        }
      }
    }
  }

  // 10c. Price quotes (linked via itemIdMap)
  if ((incoming.priceQuotes ?? []).length > 0) {
    const existingQuotes = await readTable('price_quotes');
    if (existingQuotes !== null) {
      const byId = new Set(existingQuotes.map((r) => String(r.id)));
      const byKey = new Set(existingQuotes.map((r) => `${String(r.item_id ?? '')}|${String(r.store_name ?? '').trim().toLowerCase()}`));
      for (const q of incoming.priceQuotes ?? []) {
        const mappedItemId = itemIdMap.get(q.itemId);
        if (!mappedItemId || !isValidUuid(mappedItemId)) continue;
        const key = `${mappedItemId}|${q.store.trim().toLowerCase()}`;
        if (byId.has(q.id) || byKey.has(key)) continue;
        const targetId = isValidUuid(q.id) ? q.id : deterministicRestoreUuid(userId, 'price_quotes', key);
        const ins = await insertWithRetry('price_quotes', {
          id: targetId,
          user_id: userId,
          item_id: mappedItemId,
          store_name: q.store,
          price: q.price,
          pack_quantity: q.packQuantity,
          pack_unit: q.packUnit,
          pricing_mode: q.pricingMode ?? 'pack',
          discount_amount: q.discountAmount,
          in_stock: Boolean(q.inStock),
          pin_code: q.pinCode ?? null,
          data_source: q.dataSource || 'Manual entry',
          is_verified_live: false,
        });
        if (ins.ok && !ins.duplicate) {
          byKey.add(key);
          recordExpected('price_quotes', { id: ins.id, fpKey: key });
        }
      }
    }
  }

  // 11. Wishlist, Recharge Plans, Offers, Saved Comparisons
  if ((incoming.wishlist ?? []).length > 0) {
    const existing = await readTable('wishlist_items');
    if (existing !== null) {
      const byId = new Set(existing.map((r) => String(r.id)));
      const byFp = new Set(existing.map((r) => `${String(r.name ?? '').trim().toLowerCase()}|${String(r.store_name ?? '').trim().toLowerCase()}|${toPaise(Number(r.target_price) || 0)}`));
      for (const w of incoming.wishlist ?? []) {
        const fp = fpWishlist(w);
        if (byId.has(w.id) || byFp.has(fp)) continue;
        const mut = w.clientMutationId || stableMut('wishlist_items', w.id, fp);
        const targetId = isValidUuid(w.id) ? w.id : deterministicRestoreUuid(userId, 'wishlist_items', mut);
        const ins = await insertWithRetry('wishlist_items', {
          id: targetId,
          user_id: userId,
          name: w.name,
          store_name: w.storeName ?? null,
          product_url: w.productUrl ?? null,
          target_price: w.targetPrice,
          current_price: w.currentPrice,
          price_history: w.priceHistory ?? [],
          notify_channel: w.notifyChannel ?? 'in_app',
          is_paused: Boolean(w.isPaused),
          data_source: w.dataSource || 'Manual price check',
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) recordExpected('wishlist_items', { id: ins.id, mut, fpKey: fp });
      }
    }
  }

  if ((incoming.rechargePlans ?? []).length > 0) {
    const existing = await readTable('recharge_plans');
    if (existing !== null) {
      const byId = new Set(existing.map((r) => String(r.id)));
      const byFp = new Set(existing.map((r) => `${String(r.operator ?? '')}|${toPaise(Number(r.price) || 0)}|${Number(r.validity_days ?? 0)}`));
      for (const p of incoming.rechargePlans ?? []) {
        const fp = fpPlan(p);
        if (byId.has(p.id) || byFp.has(fp)) continue;
        const mut = p.clientMutationId || stableMut('recharge_plans', p.id, fp);
        const targetId = isValidUuid(p.id) ? p.id : deterministicRestoreUuid(userId, 'recharge_plans', mut);
        const ins = await insertWithRetry('recharge_plans', {
          id: targetId,
          user_id: userId,
          operator: p.operator,
          price: p.price,
          validity_days: p.validityDays,
          daily_data: p.dailyData,
          total_data: p.totalData,
          calling_benefits: p.callingBenefits,
          sms_benefits: p.smsBenefits,
          official_url: p.officialUrl ?? null,
          data_source: p.dataSource || 'User-entered',
          last_verified: p.lastVerified,
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) recordExpected('recharge_plans', { id: ins.id, mut, fpKey: fp });
      }
    }
  }

  if ((incoming.offers ?? []).length > 0) {
    const existing = await readTable('offers');
    if (existing !== null) {
      const byId = new Set(existing.map((r) => String(r.id)));
      const byFp = new Set(existing.map((r) => `${String(r.title ?? '').trim().toLowerCase()}|${String(r.merchant ?? '').trim().toLowerCase()}|${String(r.coupon_code ?? '')}`));
      for (const o of incoming.offers ?? []) {
        const fp = fpOffer(o);
        if (byId.has(o.id) || byFp.has(fp)) continue;
        const mut = o.clientMutationId || stableMut('offers', o.id, fp);
        const targetId = isValidUuid(o.id) ? o.id : deterministicRestoreUuid(userId, 'offers', mut);
        const ins = await insertWithRetry('offers', {
          id: targetId,
          user_id: userId,
          title: o.title,
          category: o.category,
          merchant: o.merchant,
          coupon_code: o.couponCode ?? null,
          description: o.description ?? null,
          terms: o.terms ?? null,
          source_url: o.sourceUrl ?? null,
          expiry_date: o.expiryDate ?? null,
          last_verified_date: o.lastVerifiedDate,
          is_sponsored: Boolean(o.isSponsored),
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) recordExpected('offers', { id: ins.id, mut, fpKey: fp });
      }
    }
  }

  if ((incoming.savedComparisons ?? []).length > 0) {
    const existing = await readTable('saved_basket_comparisons');
    if (existing !== null) {
      const byId = new Set(existing.map((r) => String(r.id)));
      const byFp = new Set(existing.map((r) => `${String(r.name ?? '').trim().toLowerCase()}|${toPaise(Number(r.total_payable) || 0)}|${Number(r.item_count ?? 0)}`));
      for (const c of incoming.savedComparisons ?? []) {
        const fp = fpComp(c);
        if (byId.has(c.id) || byFp.has(fp)) continue;
        const mut = c.clientMutationId || stableMut('saved_basket_comparisons', c.id, fp);
        const targetId = isValidUuid(c.id) ? c.id : deterministicRestoreUuid(userId, 'saved_basket_comparisons', mut);
        const ins = await insertWithRetry('saved_basket_comparisons', {
          id: targetId,
          user_id: userId,
          name: c.name,
          recommended_label: c.recommendedLabel,
          total_payable: c.totalPayable,
          best_single_store_label: c.bestSingleStoreLabel,
          best_single_store_total: c.bestSingleStoreTotal,
          estimated_savings_vs_best_single: c.estimatedSavingsVsBestSingle,
          item_count: c.itemCount,
          stores_summary: c.storesSummary ?? [],
          client_mutation_id: mut,
        });
        if (ins.ok && !ins.duplicate) recordExpected('saved_basket_comparisons', { id: ins.id, mut, fpKey: fp });
      }
    }
  }

  // 12. Strict read-back verification for every table that had inserts
  const countKeyMap: Partial<Record<CloudRestoreTable, keyof CloudRestoreCounts>> = {
    expense_categories: 'categories',
    finance_accounts: 'accounts',
    udhar_entries: 'udharEntries',
    recurring_rules: 'recurringRules',
    incomes: 'incomes',
    expenses: 'expenses',
    savings_goals: 'goals',
    bill_reminders: 'billReminders',
    bill_records: 'billHistory',
    shopping_lists: 'shoppingLists',
    shopping_items: 'shoppingItems',
    store_configs: 'storeConfigs',
    price_quotes: 'priceQuotes',
    wishlist_items: 'wishlist',
    recharge_plans: 'rechargePlans',
    offers: 'offers',
    saved_basket_comparisons: 'savedComparisons',
  };

  for (const [table, expectedList] of expectedByTable.entries()) {
    if (expectedList.length === 0) continue;
    const readBack = await readTable(table);
    if (!readBack) {
      failedCount += expectedList.length;
      continue;
    }
    const foundIds = new Set(readBack.map((r) => String(r.id)));
    const foundMuts = new Set(readBack.map((r) => String(r.client_mutation_id ?? '')).filter(Boolean));
    const foundStoreNames =
      table === 'store_configs'
        ? new Set(readBack.map((r) => String(r.store_name ?? '').trim().toLowerCase()))
        : null;
    let verified = 0;
    for (const exp of expectedList) {
      if (
        (exp.id && foundIds.has(exp.id)) ||
        (exp.mut && foundMuts.has(exp.mut)) ||
        (foundStoreNames && exp.fpKey && foundStoreNames.has(exp.fpKey))
      ) {
        verified += 1;
      } else {
        failedCount += 1;
        errors.push(`Read-back verification failed for ${table} record (${exp.id ?? exp.mut ?? exp.fpKey}).`);
      }
    }
    const key = countKeyMap[table];
    if (key) verifiedCounts[key] = verified;
  }

  const totalVerified = sumCounts(verifiedCounts);
  const missingTables = Array.from(missingTablesSet);

  let status: CloudRestoreOverallStatus = 'verified';
  if (failedCount > 0 || missingTables.length > 0) {
    status = totalVerified > 0 || udharConflicts.length > 0 ? 'partial_failure' : 'error';
  } else if (udharConflicts.length > 0) {
    status = 'needs_review';
  }

  const message =
    status === 'verified'
      ? `Verified & restored ${totalVerified} record(s) to your cloud account. Original backup kept untouched.`
      : status === 'needs_review'
        ? `Restored ${totalVerified} record(s). ${udharConflicts.length} Udhar conflict(s) need review — cloud rows were not overwritten.`
        : status === 'partial_failure'
          ? `Restore incomplete: verified ${totalVerified} record(s), ${failedCount} failed${missingTables.length > 0 ? `, unmigrated table(s): ${missingTables.join(', ')}` : ''}. Retry safely without duplicates; original backup kept intact.`
          : `Cloud restore failed (${errors[0] || 'unknown error'}). Original backup kept intact.`;

  return {
    status,
    verifiedCounts,
    totalVerified,
    failedCount,
    missingTables,
    udharConflicts,
    errors,
    message,
  };
}
