import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import { supabase } from '@/lib/supabase';
import {
  syncAddExpense,
  syncDeleteExpense,
  syncUpdateExpense,
  type ExpenseCloudAdapter,
  type MutationResult,
} from '@/lib/expenseSync';
import {
  createDefaultAppState,
  detectPendingV1Data,
  runSafeBrowserV1Migration,
  V1_BACKUP_KEY,
  V1_MIGRATED_FLAG,
  V1_STORAGE_KEY,
} from '@/lib/migrationV1';
import {
  loadGuestState,
  loadSupabaseState,
  resolveAccountAvatarUrl,
  resolveAccountDisplayName,
  saveGuestState,
} from '@/lib/storageRepository';
import {
  flushExpenseOutbox,
  isNetworkLikelyError,
  loadScopedUiPrefs,
  mergePendingExpensesIntoCloud,
  readOutbox,
  saveScopedUiPrefs,
  saveUserScopedCache,
} from '@/lib/offlineSync';
import {
  applyLocalBillPayment,
  canMarkBillPaid,
  getPendingPayBillIds,
} from '@/lib/billPaymentGuard';
import {
  buildPartialProfilePayload,
  buildV4LocalImportPreview,
  deriveEffectiveOfflineSyncState,
  enqueueV4Outbox,
  isMissingRpcError,
  isValidUuid,
  isV4LocalImportKey,
  mergePendingV4RecordsIntoCloud,
  readV4Outbox,
  remapQueuedUdharParentId,
  shouldRunPeriodicSyncPoll,
  writeV4Outbox,
  type V4LocalImportPreview,
} from '@/lib/cloudSyncHelpers';
import {
  executeCloudMergeRestore,
  parseBackupJsonToState,
  type CloudRestoreDbAdapter,
  type CloudRestoreResult,
  type CloudRestoreTable,
} from '@/lib/backupRestore';
import { buildSanitizedBackupPayload, mergeBackupIntoState } from '@/lib/backupService';
import { stripSecretsFromJson } from '@/lib/reportExports';
import { executeV4LocalImport } from '@/lib/v4LocalImport';
import {
  activeSessionGuard,
  buildCloudLoadFallbackState,
  createBlankAccountState,
  RequestScopeGuard,
} from '@/lib/accountIsolation';
import {
  buildGuestToAccountPreview,
  isGuestMigrationDismissedForUser,
  loadPendingGuestDataForPreview,
  markGuestMigrationHandledForUser,
  type GuestMigrationPreview,
} from '@/lib/guestMigration';
import { t } from '@/lib/i18n';
import { resolveNativeCaptureScope, setAndroidActiveProfileScope } from '@/lib/androidBridge';
import type {
  AppDataState,
  BackupHistoryRecord,
  BackupSettings,
  BillHistoryEntry,
  BillReminder,
  ExpenseCategory,
  ExpenseEntry,
  FamilyRole,
  FinanceAccount,
  IncomeEntry,
  OfferEntry,
  PaymentMethod,
  PriceQuoteItem,
  RechargePlan,
  RecurringRule,
  SavedBasketComparison,
  SavingsGoal,
  ShoppingItem,
  ShoppingList,
  StoreConfigItem,
  UdharEntry,
  UserProfile,
  WishlistItem,
} from '@/types/domain';
import {
  currentMonthPrefix,
  currentTimeHHmm,
  DEFAULT_TIMEZONE,
  downloadTextFile,
  normalizeTimeString,
  todayIso,
} from '@/lib/format';
import { addMoney, fromPaise, subtractMoney, toPaise } from '@/lib/finance';
import {
  applyUdharRepaymentAtomicLocal,
  buildUdharPrincipalExpense,
  isLinkedUdharExpense,
  LINKED_UDHAR_EDIT_DELETE_ERROR,
  reconcilePendingUdharStateIntoCloud,
  reverseUdharRepaymentAtomicLocal,
  rollbackCreatedUdharLocal,
  rollbackDeletedUdharLocal,
  rollbackReversedUdharRepaymentLocal,
  rollbackUdharRepaymentLocal,
  updateUdharEntryMetadataLocal,
  validateUdharPrincipalAmount,
  validateUdharRepayment,
} from '@/lib/udharAccounting';
import { exportTextFile } from '@/lib/fileExport';

export type { MutationResult } from '@/lib/expenseSync';

export type OfflineSyncState =
  | 'synced'
  | 'saved_device'
  | 'device_only'
  | 'waiting_internet'
  | 'sync_failed';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
  action?: ToastAction;
}

interface DataContextValue {
  data: AppDataState;
  loading: boolean;
  cloudLoadError: string | null;
  retryCloudLoad: () => Promise<void>;
  isOnline: boolean;
  pendingSyncCount: number;
  offlineSyncState: OfflineSyncState;
  retryOfflineSync: () => Promise<void>;
  refreshCloudData: () => Promise<void>;
  hasPendingV1Migration: boolean;
  guestMigrationPreview: GuestMigrationPreview | null;
  applyGuestToAccountMigration: () => Promise<void>;
  dismissGuestToAccountMigration: () => void;
  v4LocalImportPreview: V4LocalImportPreview | null;
  applyV4LocalImport: () => Promise<void>;
  dismissV4LocalImport: () => void;
  exportV4LocalBackup: () => void;
  toasts: ToastMessage[];
  pushToast: (text: string, type?: ToastMessage['type'], action?: ToastAction) => void;
  dismissToast: (id: string) => void;
  migrateV1Now: () => Promise<void>;
  dismissV1Migration: () => void;
  updateProfile: (patch: Partial<UserProfile>) => Promise<MutationResult>;
  addCategory: (name: string, monthlyLimit: number | null) => Promise<MutationResult>;
  updateCategoryLimit: (id: string, monthlyLimit: number | null) => Promise<MutationResult>;
  deleteCategory: (id: string) => Promise<MutationResult>;
  addIncome: (income: Omit<IncomeEntry, 'id'>) => Promise<MutationResult>;
  updateIncome: (id: string, patch: Partial<Omit<IncomeEntry, 'id'>>) => Promise<MutationResult>;
  deleteIncome: (id: string) => Promise<MutationResult>;
  restoreIncome: (entry: IncomeEntry) => Promise<MutationResult>;
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<MutationResult>;
  updateExpense: (id: string, patch: Partial<ExpenseEntry>) => Promise<MutationResult>;
  deleteExpense: (id: string) => Promise<MutationResult>;
  restoreExpense: (entry: ExpenseEntry) => Promise<MutationResult>;
  addGoal: (goal: Omit<SavingsGoal, 'id'>) => Promise<MutationResult>;
  updateGoalSaved: (id: string, savedAmount: number) => Promise<MutationResult>;
  contributeToGoal: (id: string, amount: number, note?: string) => Promise<MutationResult>;
  withdrawFromGoal: (id: string, amount: number, note?: string) => Promise<MutationResult>;
  deleteGoal: (id: string) => Promise<MutationResult>;
  addBillReminder: (reminder: Omit<BillReminder, 'id' | 'paymentHistory'>) => Promise<MutationResult>;
  markBillReminderPaid: (id: string, createExpense: boolean) => Promise<MutationResult>;
  payingBillIds: string[];
  pendingPayBillIds: string[];
  deleteBillReminder: (id: string) => Promise<MutationResult>;
  addBillHistoryRecord: (record: Omit<BillHistoryEntry, 'id' | 'createdAt'>) => Promise<MutationResult>;
  findDuplicateBill: (storeName: string, billDate: string, totalAmount: number) => BillHistoryEntry | null;
  createShoppingList: (
    name: string,
    isShared: boolean,
    cloneFromListId?: string,
  ) => Promise<MutationResult>;
  toggleShoppingListShare: (listId: string, isShared: boolean) => Promise<MutationResult>;
  deleteShoppingList: (listId: string) => Promise<MutationResult>;
  addShoppingItem: (item: Omit<ShoppingItem, 'id'>) => Promise<MutationResult>;
  toggleItemPurchased: (id: string) => Promise<MutationResult>;
  updateItemLocalPrice: (id: string, localShopPrice: number | null) => Promise<MutationResult>;
  deleteShoppingItem: (id: string) => Promise<MutationResult>;
  upsertStoreConfig: (config: StoreConfigItem) => Promise<MutationResult>;
  upsertPriceQuote: (quote: Omit<PriceQuoteItem, 'id' | 'checkedAt'>, itemNameForHistory?: string) => Promise<MutationResult>;
  deletePriceQuote: (id: string) => Promise<MutationResult>;
  saveBasketComparison: (comp: Omit<SavedBasketComparison, 'id' | 'createdAt'>) => Promise<MutationResult>;
  deleteSavedComparison: (id: string) => Promise<MutationResult>;
  addWishlistItem: (
    item: Omit<WishlistItem, 'id' | 'priceHistory' | 'lastCheckedAt'>,
  ) => Promise<MutationResult>;
  updateWishlistPrice: (id: string, newPrice: number, source?: string) => Promise<MutationResult>;
  toggleWishlistPause: (id: string) => Promise<MutationResult>;
  deleteWishlistItem: (id: string) => Promise<MutationResult>;
  addRechargePlan: (plan: Omit<RechargePlan, 'id' | 'lastVerified'>) => Promise<MutationResult>;
  deleteRechargePlan: (id: string) => Promise<MutationResult>;
  addOffer: (offer: Omit<OfferEntry, 'id' | 'lastVerifiedDate'>) => Promise<MutationResult>;
  deleteOffer: (id: string) => Promise<MutationResult>;
  addLocalFamilyMember: (name: string) => void;
  createFamilyGroup: (name: string, sharedMonthlyBudget: number) => Promise<void>;
  updateFamilyBudget: (sharedMonthlyBudget: number) => Promise<void>;
  createFamilyInvite: (invitedEmail?: string, role?: 'admin' | 'member' | 'restricted') => Promise<string>;
  acceptFamilyInvite: (inviteCode: string) => Promise<void>;
  updateFamilyMemberRole: (memberId: string, role: FamilyRole, allowanceLimit?: number | null) => Promise<void>;
  removeFamilyMember: (memberId: string) => Promise<void>;
  uploadBillImagePrivately: (file: File) => Promise<string | null>;
  exportAllPersonalData: () => Promise<void>;
  restoreFromBackupJson: (jsonText: string) => Promise<CloudRestoreResult>;
  restoreCloudMerge: (incoming: AppDataState) => Promise<CloudRestoreResult>;
  upsertAccount: (account: Omit<FinanceAccount, 'id'> & { id?: string }) => Promise<MutationResult>;
  deleteAccount: (id: string) => Promise<MutationResult>;
  addUdharEntry: (entry: Omit<UdharEntry, 'id' | 'repaidAmount' | 'status' | 'repayments'>) => Promise<MutationResult>;
  recordUdharRepayment: (
    id: string,
    amount: number,
    note?: string,
    date?: string,
    opts?: { accountId?: string | null; paymentMethod?: PaymentMethod; clientMutationId?: string },
  ) => Promise<MutationResult>;
  settleUdharEntry: (
    id: string,
    opts?: { accountId?: string | null; paymentMethod?: PaymentMethod },
  ) => Promise<MutationResult>;
  reverseUdharRepayment: (
    udharId: string,
    repaymentId: string,
    opts?: { repaymentMutationId?: string | null },
  ) => Promise<MutationResult>;
  updateUdharEntry: (
    udharId: string,
    patch: { personName?: string; dueDate?: string | null; notes?: string | null },
  ) => Promise<MutationResult>;
  deleteUdharEntry: (id: string) => Promise<MutationResult>;
  addRecurringRule: (rule: Omit<RecurringRule, 'id'>) => Promise<MutationResult>;
  toggleRecurringRule: (id: string, active: boolean) => Promise<MutationResult>;
  deleteRecurringRule: (id: string) => Promise<MutationResult>;
  learnMerchantCategory: (merchant: string, category: string) => void;
  updateBackupSettings: (patch: Partial<BackupSettings>) => void;
  appendBackupLog: (record: BackupHistoryRecord) => void;
  restoreAppDataSnapshot: (snapshot: AppDataState) => AppDataState;
}

const DataContext = createContext<DataContextValue | undefined>(undefined);

const uid = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `pb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const isMissingSchemaColumnError = (errMsg: string): boolean =>
  /column .* does not exist|could not find the .* column|PGRST204|42703/i.test(errMsg);

const isMissingTableError = (errMsg: string): boolean =>
  /relation .* does not exist|could not find the table|42P01|PGRST205/i.test(errMsg);

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest, loading: authLoading } = useAuth();
  const { applyRemoteTheme } = useTheme();
  const [data, setData] = useState<AppDataState>(() => createDefaultAppState());
  const dataRef = useRef<AppDataState>(data);
  dataRef.current = data;

  const [loading, setLoading] = useState<boolean>(true);
  const [cloudLoadError, setCloudLoadError] = useState<string | null>(null);
  const [hasPendingV1Migration, setHasPendingV1Migration] = useState<boolean>(false);
  const [guestMigrationPreview, setGuestMigrationPreview] = useState<GuestMigrationPreview | null>(null);
  const [v4LocalImportPreview, setV4LocalImportPreview] = useState<V4LocalImportPreview | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [offlineSyncState, setOfflineSyncState] = useState<OfflineSyncState>('synced');
  const [payingBillIds, setPayingBillIds] = useState<string[]>([]);
  const payingBillIdsRef = useRef<Set<string>>(new Set());
  const [pendingPayBillIds, setPendingPayBillIds] = useState<string[]>([]);
  const refreshingRef = useRef<boolean>(false);
  const lastRefreshAtRef = useRef<number>(0);
  const lastBroadcastAtRef = useRef<number>(0);
  const userSubscribedRef = useRef<boolean>(false);
  const familySubscribedRef = useRef<boolean>(false);
  const syncTeardownsRef = useRef<Set<() => void>>(new Set());
  const wasSigningOutRef = useRef<boolean>(activeSessionGuard.state.signingOut);
  const [syncRecoverySeq, setSyncRecoverySeq] = useState<number>(0);

  const scopeId = user?.id ?? 'guest';
  const scopeGuardRef = useRef<RequestScopeGuard>(new RequestScopeGuard(scopeId));
  const verifiedAccountIdRef = useRef<string | null>(null);
  const cloudLoadErrorRef = useRef<string | null>(null);

  if (scopeGuardRef.current.scopeId !== scopeId) {
    scopeGuardRef.current.reset(scopeId);
    verifiedAccountIdRef.current = null;
    cloudLoadErrorRef.current = null;
  }

  // Synchronously stop Realtime channels, debounce timers, polling, and invalidate
  // in-flight requests the instant AuthContext starts sign-out or switches sessions.
  useEffect(() => {
    const unsubscribe = activeSessionGuard.subscribe(() => {
      const snap = activeSessionGuard.state;
      if (snap.signingOut) {
        wasSigningOutRef.current = true;
        scopeGuardRef.current.invalidate();
        refreshingRef.current = false;
        userSubscribedRef.current = false;
        familySubscribedRef.current = false;
        for (const teardown of Array.from(syncTeardownsRef.current)) {
          syncTeardownsRef.current.delete(teardown);
          try {
            teardown();
          } catch {
            // ignore teardown errors
          }
        }
      } else if (wasSigningOutRef.current) {
        wasSigningOutRef.current = false;
        if (user && snap.scopeId === user.id) {
          // Sign-out failed and the original session remained active: re-establish sync.
          setSyncRecoverySeq((v) => v + 1);
        }
      }
    });
    return unsubscribe;
  }, [user]);

  // Expose blank loading state synchronously during scope transitions so zero frames leak across accounts
  const userMetaForView = user?.user_metadata as
    | { full_name?: string; name?: string; avatar_url?: string; picture?: string }
    | undefined;
  const scopeMismatch = Boolean(user ? data.profile.id !== user.id : data.profile.id !== 'guest');
  const exposedData = scopeMismatch
    ? user
      ? createBlankAccountState({
          userId: user.id,
          email: user.email ?? '',
          name: resolveAccountDisplayName({
            fullName: userMetaForView?.full_name,
            name: userMetaForView?.name,
            email: user.email ?? '',
          }),
          avatarUrl: resolveAccountAvatarUrl({
            metadataAvatarUrl: userMetaForView?.avatar_url,
            metadataPicture: userMetaForView?.picture,
          }),
        })
      : createDefaultAppState()
    : data;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((tItem) => tItem.id !== id));
  }, []);

  const pushToast = useCallback(
    (text: string, type: ToastMessage['type'] = 'info', action?: ToastAction) => {
      const id = uid();
      setToasts((prev) => [...prev, { id, type, text, action }]);
      const duration = action ? 10000 : 4500;
      setTimeout(() => {
        setToasts((prev) => prev.filter((tItem) => tItem.id !== id));
      }, duration);
    },
    [],
  );

  const persistLocalExtras = useCallback(
    (next: AppDataState) => {
      if (next.profile.id !== scopeGuardRef.current.scopeId) {
        return;
      }
      const sessionToken = activeSessionGuard.capture();
      if (user && !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
        return;
      }
      if (user && cloudLoadErrorRef.current && verifiedAccountIdRef.current !== user.id) {
        return;
      }
      saveScopedUiPrefs(scopeId, {
        largeTextMode: next.profile.largeTextMode,
        easyMode: next.profile.easyMode,
        highContrastMode: next.profile.highContrastMode,
        hideAmounts: next.profile.hideAmounts,
        voiceGuidance: next.profile.voiceGuidance,
        lastPaymentMethod: next.profile.lastPaymentMethod,
        monthlyBudgets: next.profile.monthlyBudgets,
        primaryGoals: next.profile.primaryGoals,
        dismissedInsights: next.profile.dismissedInsights,
        simpleMode: next.profile.simpleMode,
        quickVoiceSave: next.profile.quickVoiceSave,
        voiceSaveOnCommand: next.profile.voiceSaveOnCommand,
        voiceModeConsent: next.profile.voiceModeConsent,
        favoriteCategories: next.profile.favoriteCategories,
        dashboardSections: next.profile.dashboardSections,
        accounts: next.accounts,
        udharEntries: next.udharEntries,
        recurringRules: next.recurringRules,
        merchantCategoryRules: next.merchantCategoryRules,
        backupSettings: next.backupSettings,
        backupHistory: next.backupHistory,
        billReminders: next.billReminders,
        billHistory: next.billHistory,
        savedComparisons: next.savedComparisons,
        priceHistory: next.priceHistory,
      }, undefined, sessionToken);
      if (user) {
        saveUserScopedCache(user.id, next, undefined, sessionToken);
      } else {
        saveGuestState(next);
      }
    },
    [scopeId, user],
  );

  const commitState = useCallback(
    (updater: (prev: AppDataState) => AppDataState): AppDataState => {
      const next = updater(dataRef.current);
      if (next.profile.id !== scopeGuardRef.current.scopeId) {
        return dataRef.current;
      }
      dataRef.current = next;
      setData(next);
      persistLocalExtras(next);
      return next;
    },
    [persistLocalExtras],
  );

  const buildExpenseCloudAdapter = useCallback((): ExpenseCloudAdapter | null => {
    if (!user || !supabase) return null;
    const sb = supabase;
    return {
      insertExpense: async (payload) => {
        let res = await sb.from('expenses').insert(payload).select('id').single();
        if (
          res.error &&
          isMissingSchemaColumnError(res.error.message) &&
          'entry_time' in payload &&
          /entry_time/i.test(res.error.message)
        ) {
          const { entry_time: _omitTime, ...withoutTime } = payload;
          void _omitTime;
          res = await sb.from('expenses').insert(withoutTime).select('id').single();
        }
        if (
          res.error &&
          payload.client_mutation_id &&
          (res.error.code === '23505' || /duplicate key|unique constraint/i.test(res.error.message))
        ) {
          const existing = await sb
            .from('expenses')
            .select('id')
            .eq('user_id', payload.user_id)
            .eq('client_mutation_id', payload.client_mutation_id)
            .maybeSingle();
          if (existing.data?.id) {
            return { id: existing.data.id as string, error: null };
          }
        }
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          // Backward-compatible V2 fallback if 0005 migration hasn't run yet
          const fallbackRes = await sb
            .from('expenses')
            .insert({
              user_id: payload.user_id,
              family_id: payload.family_id,
              visibility: payload.visibility,
              description: payload.description,
              amount: payload.amount,
              category: payload.category,
              member_label: payload.member_label,
              expense_date: payload.expense_date,
              is_recurring: payload.is_recurring,
              recurrence_interval: payload.recurrence_interval,
              next_due_date: payload.next_due_date,
              bill_storage_path: payload.bill_storage_path,
              notes: payload.notes,
            })
            .select('id')
            .single();
          return { id: fallbackRes.data?.id ?? null, error: fallbackRes.error?.message ?? null };
        }
        return { id: res.data?.id ?? null, error: res.error?.message ?? null };
      },
      updateExpense: async (id, payload) => {
        let res = await sb.from('expenses').update(payload).eq('id', id).select('id');
        if (
          res.error &&
          isMissingSchemaColumnError(res.error.message) &&
          'entry_time' in payload &&
          /entry_time/i.test(res.error.message)
        ) {
          const { entry_time: _omitTime, ...withoutTime } = payload;
          void _omitTime;
          res = await sb.from('expenses').update(withoutTime).eq('id', id).select('id');
        }
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          const fallbackRes = await sb
            .from('expenses')
            .update({
              description: payload.description,
              amount: payload.amount,
              category: payload.category,
              member_label: payload.member_label,
              expense_date: payload.expense_date,
              visibility: payload.visibility,
              family_id: payload.family_id,
              is_recurring: payload.is_recurring,
              recurrence_interval: payload.recurrence_interval,
              next_due_date: payload.next_due_date,
              updated_at: payload.updated_at,
            })
            .eq('id', id)
            .select('id');
          return {
            updated: Boolean(!fallbackRes.error && fallbackRes.data && fallbackRes.data.length > 0),
            error: fallbackRes.error?.message ?? null,
          };
        }
        return {
          updated: Boolean(!res.error && res.data && res.data.length > 0),
          error: res.error?.message ?? null,
        };
      },
      deleteExpense: async (id) => {
        const { data: rows, error } = await sb.from('expenses').delete().eq('id', id).select('id');
        return { deleted: Boolean(!error && rows && rows.length > 0), error: error?.message ?? null };
      },
    };
  }, [user]);

  const hasUnsyncedLocalRecords = useCallback((state: AppDataState): boolean => {
    const check = (items?: Array<{ syncStatus?: string }>) =>
      Array.isArray(items) &&
      items.some(
        (it) =>
          it.syncStatus === 'saved_device' ||
          it.syncStatus === 'pending' ||
          it.syncStatus === 'failed',
      );
    return (
      check(state.expenses) ||
      check(state.udharEntries) ||
      check(state.accounts) ||
      check(state.billReminders) ||
      check(state.recurringRules)
    );
  }, []);

  const flushV4Outbox = useCallback(
    async (userId: string, opts?: { includeConflicts?: boolean }) => {
      if (!supabase) return { synced: 0, failed: 0, remaining: 0, missingTable: false, remainingQueue: [] as ReturnType<typeof readV4Outbox> };
      const sessionToken = activeSessionGuard.capture();
      if (!activeSessionGuard.canWriteCacheForUser(userId, sessionToken)) {
        return { synced: 0, failed: 0, remaining: 0, missingTable: false, remainingQueue: [] as ReturnType<typeof readV4Outbox> };
      }
      const includeConflicts = opts?.includeConflicts ?? false;
      let queue = readV4Outbox(userId);
      if (queue.length === 0) return { synced: 0, failed: 0, remaining: 0, missingTable: false, remainingQueue: queue };
      const remaining: typeof queue = [];
      const blockedUdharIds = new Set<string>();
      let synced = 0;
      let failed = 0;
      let missingTable = false;

      for (let i = 0; i < queue.length; i += 1) {
        if (!activeSessionGuard.canWriteCacheForUser(userId, sessionToken)) {
          return { synced, failed, remaining: 0, missingTable, remainingQueue: [] as ReturnType<typeof readV4Outbox> };
        }
        const item = queue[i]!;

        // Preserve strict parent-child FIFO ordering for Udhar entries: never send a dependent op
        // when an earlier mutation on the same Udhar entry is pending, missing RPC, or in conflict.
        if (item.table === 'udhar_entries' && blockedUdharIds.has(item.targetId)) {
          remaining.push({
            ...item,
            reason: item.conflict ? 'conflict' : (item.reason === 'missing_rpc' ? 'missing_rpc' : 'dependency_pending'),
          });
          continue;
        }

        // Do not auto-spin on genuine domain conflicts during background polls; allow explicit retry.
        if (item.conflict && !includeConflicts) {
          if (item.table === 'udhar_entries') blockedUdharIds.add(item.targetId);
          remaining.push(item);
          continue;
        }

        try {
          if (item.op === 'delete') {
            if (!isValidUuid(item.targetId)) {
              synced += 1;
              continue;
            }
            const { error } = await supabase
              .from(item.table)
              .delete()
              .eq('id', item.targetId)
              .eq('user_id', userId);
            if (error) {
              if (isMissingTableError(error.message)) {
                missingTable = true;
                remaining.push({ ...item, lastError: 'Table not migrated yet', reason: 'missing_table' });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: error.message,
                  reason: isNetworkLikelyError(error.message) ? 'network' : 'error',
                });
              }
            } else {
              synced += 1;
            }
          } else if (item.op === 'pay_bill_atomic' && item.table === 'bill_reminders' && item.payload) {
            const rpcRes = await supabase.rpc('mark_bill_reminder_paid_atomic', item.payload);
            if (rpcRes.error) {
              if (isMissingRpcError(rpcRes.error.message)) {
                missingTable = true;
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Migration 0009 required for safe atomic bill payment.',
                  reason: 'missing_rpc',
                });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: rpcRes.error.message,
                  reason: isNetworkLikelyError(rpcRes.error.message) ? 'network' : 'error',
                });
              }
            } else {
              const payload =
                rpcRes.data && typeof rpcRes.data === 'object'
                  ? (rpcRes.data as Record<string, unknown>)
                  : {};
              if (payload.status === 'paid' || payload.status === 'already_paid') {
                synced += 1;
              } else {
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: String(payload.message ?? payload.status ?? 'Bill payment pending'),
                  reason: 'error',
                });
                failed += 1;
              }
            }
          } else if (item.op === 'create_udhar_atomic' && item.table === 'udhar_entries' && item.payload) {
            const rpcRes = await supabase.rpc('create_udhar_entry_atomic', item.payload);
            if (rpcRes.error) {
              blockedUdharIds.add(item.targetId);
              if (isMissingRpcError(rpcRes.error.message)) {
                missingTable = true;
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Migration 0012 required for atomic Udhar sync.',
                  reason: 'missing_rpc',
                });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: rpcRes.error.message,
                  reason: isNetworkLikelyError(rpcRes.error.message) ? 'network' : 'error',
                });
              }
            } else {
              const payload =
                rpcRes.data && typeof rpcRes.data === 'object'
                  ? (rpcRes.data as Record<string, unknown>)
                  : {};
              if (payload.status === 'created' || payload.status === 'already_exists') {
                synced += 1;
                const serverUdharId =
                  typeof payload.udhar_id === 'string' && payload.udhar_id.trim()
                    ? payload.udhar_id.trim()
                    : item.targetId;
                if (serverUdharId !== item.targetId) {
                  queue = remapQueuedUdharParentId(queue, item.targetId, serverUdharId);
                }
              } else {
                blockedUdharIds.add(item.targetId);
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: String(payload.message ?? payload.status ?? 'Unexpected Udhar response'),
                  reason: 'error',
                });
              }
            }
          } else if (item.op === 'repay_udhar_atomic' && item.table === 'udhar_entries' && item.payload) {
            const rpcRes = await supabase.rpc('record_udhar_repayment_atomic', item.payload);
            if (rpcRes.error) {
              blockedUdharIds.add(item.targetId);
              if (isMissingRpcError(rpcRes.error.message)) {
                missingTable = true;
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Migration 0012 required for atomic Udhar repayment sync.',
                  reason: 'missing_rpc',
                });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: rpcRes.error.message,
                  reason: isNetworkLikelyError(rpcRes.error.message) ? 'network' : 'error',
                });
              }
            } else {
              const payload =
                rpcRes.data && typeof rpcRes.data === 'object'
                  ? (rpcRes.data as Record<string, unknown>)
                  : {};
              if (payload.status === 'recorded' || payload.status === 'already_recorded') {
                synced += 1;
              } else if (payload.status === 'not_found') {
                // Never discard a child repayment just because its parent is not yet on the server!
                blockedUdharIds.add(item.targetId);
                failed += 1;
                if (item.attempts === 0) {
                  pushToast(
                    'Pending Udhar repayment kept safely on this device until its parent entry syncs.',
                    'info',
                  );
                }
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Waiting for parent Udhar entry on server before replaying repayment.',
                  reason: 'dependency_pending',
                });
              } else if (
                payload.status === 'exceeds_outstanding' ||
                payload.status === 'already_settled' ||
                payload.status === 'invalid_amount' ||
                payload.status === 'invalid_mutation_id'
              ) {
                // Keep genuine conflict in durable outbox (never silently drop financial mutations)
                // and pause auto-retry until the user reviews or taps Retry.
                blockedUdharIds.add(item.targetId);
                failed += 1;
                const msg = String(
                  payload.message ?? 'Offline Udhar repayment conflicts with server balance. Kept for review/retry.',
                );
                if (!item.conflict) {
                  pushToast(msg, 'error');
                }
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: msg,
                  reason: 'conflict',
                  conflict: true,
                });
              } else {
                blockedUdharIds.add(item.targetId);
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: String(payload.message ?? payload.status ?? 'Unexpected repayment response'),
                  reason: 'error',
                });
              }
            }
          } else if (item.op === 'reverse_repayment_udhar_atomic' && item.table === 'udhar_entries' && item.payload) {
            const rpcRes = await supabase.rpc('reverse_udhar_repayment_atomic', item.payload);
            if (rpcRes.error) {
              blockedUdharIds.add(item.targetId);
              if (isMissingRpcError(rpcRes.error.message)) {
                missingTable = true;
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Migration 0014 required for atomic Udhar repayment reversal.',
                  reason: 'missing_rpc',
                });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: rpcRes.error.message,
                  reason: isNetworkLikelyError(rpcRes.error.message) ? 'network' : 'error',
                });
              }
            } else {
              const payload =
                rpcRes.data && typeof rpcRes.data === 'object'
                  ? (rpcRes.data as Record<string, unknown>)
                  : {};
              if (payload.status === 'reversed' || payload.status === 'already_reversed') {
                synced += 1;
              } else if (payload.status === 'not_found') {
                blockedUdharIds.add(item.targetId);
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Waiting for parent Udhar entry on server before replaying reversal.',
                  reason: 'dependency_pending',
                });
              } else {
                blockedUdharIds.add(item.targetId);
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: String(payload.message ?? payload.status ?? 'Unexpected reversal response'),
                  reason: 'error',
                });
              }
            }
          } else if (item.op === 'update_udhar_atomic' && item.table === 'udhar_entries' && item.payload) {
            const rpcRes = await supabase.rpc('update_udhar_entry_atomic', item.payload);
            if (rpcRes.error) {
              blockedUdharIds.add(item.targetId);
              if (isMissingRpcError(rpcRes.error.message)) {
                missingTable = true;
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Migration 0014 required for atomic Udhar update.',
                  reason: 'missing_rpc',
                });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: rpcRes.error.message,
                  reason: isNetworkLikelyError(rpcRes.error.message) ? 'network' : 'error',
                });
              }
            } else {
              const payload =
                rpcRes.data && typeof rpcRes.data === 'object'
                  ? (rpcRes.data as Record<string, unknown>)
                  : {};
              if (payload.status === 'updated') {
                synced += 1;
              } else if (payload.status === 'not_found') {
                blockedUdharIds.add(item.targetId);
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Waiting for parent Udhar entry on server before applying update.',
                  reason: 'dependency_pending',
                });
              } else {
                blockedUdharIds.add(item.targetId);
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: String(payload.message ?? payload.status ?? 'Unexpected update response'),
                  reason: 'conflict',
                  conflict: true,
                });
              }
            }
          } else if (item.op === 'delete_udhar_atomic' && item.table === 'udhar_entries' && item.payload) {
            const rpcRes = await supabase.rpc('delete_udhar_entry_atomic', item.payload);
            if (rpcRes.error) {
              blockedUdharIds.add(item.targetId);
              if (isMissingRpcError(rpcRes.error.message)) {
                missingTable = true;
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: 'Migration 0012 required for atomic Udhar deletion.',
                  reason: 'missing_rpc',
                });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: rpcRes.error.message,
                  reason: isNetworkLikelyError(rpcRes.error.message) ? 'network' : 'error',
                });
              }
            } else {
              synced += 1;
            }
          } else if (item.payload) {
            const payload = { ...item.payload, user_id: userId };
            const { error } = await supabase
              .from(item.table)
              .upsert(payload, { onConflict: 'id' });
            if (error) {
              if (isMissingTableError(error.message)) {
                missingTable = true;
                remaining.push({ ...item, lastError: 'Table not migrated yet', reason: 'missing_table' });
              } else {
                failed += 1;
                remaining.push({
                  ...item,
                  attempts: item.attempts + 1,
                  lastError: error.message,
                  reason: isNetworkLikelyError(error.message) ? 'network' : 'error',
                });
              }
            } else {
              synced += 1;
            }
          }
        } catch (err) {
          if (item.table === 'udhar_entries') blockedUdharIds.add(item.targetId);
          failed += 1;
          const msg = err instanceof Error ? err.message : 'Network error';
          remaining.push({
            ...item,
            attempts: item.attempts + 1,
            lastError: msg,
            reason: isNetworkLikelyError(msg) ? 'network' : 'error',
          });
        }
      }
      if (!activeSessionGuard.canWriteCacheForUser(userId, sessionToken)) {
        return { synced, failed, remaining: 0, missingTable, remainingQueue: [] as ReturnType<typeof readV4Outbox> };
      }
      writeV4Outbox(userId, remaining);
      setPendingPayBillIds(getPendingPayBillIds(remaining));
      return { synced, failed, remaining: remaining.length, missingTable, remainingQueue: remaining };
    },
    [pushToast],
  );

  const retryOfflineSync = useCallback(
    async (opts?: { includeConflicts?: boolean }) => {
      if (!user || !supabase) {
        setPendingSyncCount(0);
        setOfflineSyncState('synced');
        return;
      }
      const sessionToken = activeSessionGuard.capture();
      if (!activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
        return;
      }
      const cloud = buildExpenseCloudAdapter();
      if (!cloud) return;
      const expQueue = readOutbox(user.id);
      const v4Queue = readV4Outbox(user.id);
      const totalPending = expQueue.length + v4Queue.length;
      if (totalPending === 0) {
        setPendingSyncCount(0);
        setOfflineSyncState(
          deriveEffectiveOfflineSyncState({
            expenseOutboxCount: 0,
            v4Outbox: [],
            hasDeviceOnlyRecords: hasUnsyncedLocalRecords(dataRef.current),
            isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
          }),
        );
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setPendingSyncCount(totalPending);
        setOfflineSyncState('waiting_internet');
        return;
      }

      const token = scopeGuardRef.current.capture();
      const canPersistOutbox = () =>
        scopeGuardRef.current.isCurrent(token) &&
        activeSessionGuard.canWriteCacheForUser(user.id, sessionToken);
      const res = await flushExpenseOutbox({
        userId: user.id,
        cloud,
        existingExpenses: dataRef.current.expenses,
        canPersist: canPersistOutbox,
      });
      if (!canPersistOutbox()) {
        return;
      }
      const v4Res = await flushV4Outbox(user.id, { includeConflicts: opts?.includeConflicts ?? true });
      if (!canPersistOutbox()) {
        return;
      }
      const remainingTotal = res.remainingQueue.length + v4Res.remaining;
      setPendingSyncCount(remainingTotal);

      if (res.syncedCount > 0) {
        commitState((prev) => ({
          ...prev,
          expenses: prev.expenses.map((exp) => {
            const mapping = res.idMappings.find((m) => m.tempId === exp.id);
            if (mapping) return { ...exp, id: mapping.realId, syncStatus: 'synced' as const };
            if (exp.syncStatus === 'pending' && res.remainingQueue.length === 0) {
              return { ...exp, syncStatus: 'synced' as const };
            }
            return exp;
          }),
        }));
      }

      if (v4Res.missingTable) {
        setOfflineSyncState('device_only');
      } else if (res.failedCount > 0 || v4Res.failed > 0) {
        setOfflineSyncState('sync_failed');
      } else {
        setOfflineSyncState(
          deriveEffectiveOfflineSyncState({
            expenseOutboxCount: res.remainingQueue.length,
            v4Outbox: v4Res.remainingQueue,
            hasDeviceOnlyRecords: hasUnsyncedLocalRecords(dataRef.current),
            isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
          }),
        );
        if (res.syncedCount > 0 || v4Res.synced > 0) {
          pushToast(
            t(dataRef.current.profile.preferredLanguage, 'syncedSuccess'),
            'success',
          );
        }
      }
    },
    [buildExpenseCloudAdapter, commitState, flushV4Outbox, hasUnsyncedLocalRecords, pushToast, user],
  );

  const refreshCloudData = useCallback(async () => {
    if (!user || !supabase || refreshingRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const sessionToken = activeSessionGuard.capture();
    if (!activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) return;
    refreshingRef.current = true;
    const token = scopeGuardRef.current.capture();
    try {
      await retryOfflineSync({ includeConflicts: false });
      if (!scopeGuardRef.current.isCurrent(token) || !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) return;
      const userMeta = user.user_metadata as
        | { full_name?: string; name?: string; avatar_url?: string; picture?: string }
        | undefined;
      const cloudState = await loadSupabaseState(
        user.id,
        user.email ?? '',
        {
          fullName: userMeta?.full_name,
          name: userMeta?.name,
          avatarUrl: userMeta?.avatar_url,
          picture: userMeta?.picture,
        },
        { skipCacheSave: true },
      );
      if (!scopeGuardRef.current.isCurrent(token) || !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) return;

      // Preserve ALL pending offline mutations (adds, updates, deletes) across expenses & V4 tables
      const pendingExp = readOutbox(user.id);
      const pendingV4 = readV4Outbox(user.id);
      setPendingPayBillIds(getPendingPayBillIds(pendingV4));
      const baseMergedExpenses = mergePendingExpensesIntoCloud(cloudState.expenses, pendingExp);
      const reconciledUdhar = reconcilePendingUdharStateIntoCloud({
        cloudUdharEntries: cloudState.udharEntries ?? [],
        cloudExpenses: baseMergedExpenses,
        v4Outbox: pendingV4,
        localFallbackUdharEntries: dataRef.current.udharEntries ?? [],
        timeZone: cloudState.profile.timezone || DEFAULT_TIMEZONE,
        currency: cloudState.profile.currency,
      });
      const merged: AppDataState = {
        ...cloudState,
        expenses: reconciledUdhar.expenses,
        accounts: mergePendingV4RecordsIntoCloud(
          'finance_accounts',
          cloudState.accounts ?? [],
          pendingV4,
          dataRef.current.accounts ?? [],
        ),
        udharEntries: reconciledUdhar.udharEntries,
        recurringRules: mergePendingV4RecordsIntoCloud(
          'recurring_rules',
          cloudState.recurringRules ?? [],
          pendingV4,
          dataRef.current.recurringRules ?? [],
        ),
        billReminders: mergePendingV4RecordsIntoCloud(
          'bill_reminders',
          cloudState.billReminders,
          pendingV4,
          dataRef.current.billReminders,
        ),
      };

      if (!scopeGuardRef.current.isCurrent(token) || !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) return;
      dataRef.current = merged;
      setData(merged);
      saveUserScopedCache(user.id, merged, undefined, sessionToken);
      if (merged.profile.themeMode) {
        applyRemoteTheme(merged.profile.themeMode);
      }
      const pendingTotal = pendingExp.length + pendingV4.length;
      setPendingSyncCount(pendingTotal);
      setOfflineSyncState(
        deriveEffectiveOfflineSyncState({
          expenseOutboxCount: pendingExp.length,
          v4Outbox: pendingV4,
          hasDeviceOnlyRecords: hasUnsyncedLocalRecords(merged),
          isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        }),
      );
      lastRefreshAtRef.current = Date.now();
    } catch {
      // Keep current verified view intact during transient silent background refreshes
    } finally {
      if (scopeGuardRef.current.isCurrent(token)) {
        refreshingRef.current = false;
      }
    }
  }, [applyRemoteTheme, hasUnsyncedLocalRecords, retryOfflineSync, user]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (user && !activeSessionGuard.state.signingOut) {
        void refreshCloudData();
      }
    };
    const onOffline = () => {
      setIsOnline(false);
      if (user && !activeSessionGuard.state.signingOut && (readOutbox(user.id).length > 0 || readV4Outbox(user.id).length > 0)) {
        setOfflineSyncState('waiting_internet');
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && user && !activeSessionGuard.state.signingOut) {
        void refreshCloudData();
      }
    };
    const onAndroidResume = () => {
      if (user && !activeSessionGuard.state.signingOut) {
        void refreshCloudData();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('paisabachao-android-resume', onAndroidResume);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('paisabachao-android-resume', onAndroidResume);
    };
  }, [refreshCloudData, user]);

  // Live server-enforced PRIVATE Realtime Broadcast sync for owner-scoped data
  // (replaces unfiltered postgres_changes to prevent cross-user DELETE UUID metadata leaks)
  const activeFamilyGroupId = data.familyGroup?.id ?? null;
  useEffect(() => {
    if (!user || !supabase || activeSessionGuard.state.signingOut) {
      userSubscribedRef.current = false;
      familySubscribedRef.current = false;
      return;
    }
    const sb = supabase;
    const effectToken = activeSessionGuard.capture();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let channel: ReturnType<typeof sb.channel> | null = null;
    userSubscribedRef.current = false;
    const teardown = () => {
      if (cancelled) return;
      cancelled = true;
      userSubscribedRef.current = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (channel) {
        const ch = channel;
        channel = null;
        void sb.removeChannel(ch);
      }
    };
    syncTeardownsRef.current.add(teardown);
    const schedulePull = () => {
      if (cancelled || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
      lastBroadcastAtRef.current = Date.now();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (cancelled || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
        void refreshCloudData();
      }, 450);
    };
    const topic = `pb-user:${user.id.toLowerCase()}`;
    void (async () => {
      try {
        await sb.realtime.setAuth();
      } catch {
        // Proceed; server-side RLS on realtime.messages strictly enforces JWT ownership
      }
      if (cancelled || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
      channel = sb
        .channel(topic, { config: { private: true } })
        .on('broadcast', { event: 'pb_sync' }, schedulePull)
        .subscribe((status) => {
          if (!cancelled && activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) {
            userSubscribedRef.current = status === 'SUBSCRIBED';
          }
        });
    })();
    return () => {
      syncTeardownsRef.current.delete(teardown);
      teardown();
    };
  }, [refreshCloudData, user, syncRecoverySeq]);

  // Separate private Realtime Broadcast subscription for shared family events (authorized server-side)
  useEffect(() => {
    if (!user || !supabase || !activeFamilyGroupId || activeSessionGuard.state.signingOut) {
      familySubscribedRef.current = false;
      return;
    }
    const sb = supabase;
    const effectToken = activeSessionGuard.capture();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let channel: ReturnType<typeof sb.channel> | null = null;
    familySubscribedRef.current = false;
    const teardown = () => {
      if (cancelled) return;
      cancelled = true;
      familySubscribedRef.current = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (channel) {
        const ch = channel;
        channel = null;
        void sb.removeChannel(ch);
      }
    };
    syncTeardownsRef.current.add(teardown);
    const schedulePull = () => {
      if (cancelled || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
      lastBroadcastAtRef.current = Date.now();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (cancelled || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
        void refreshCloudData();
      }, 450);
    };
    const topic = `pb-family:${activeFamilyGroupId.toLowerCase()}`;
    void (async () => {
      try {
        await sb.realtime.setAuth();
      } catch {
        // Server RLS on realtime.messages strictly enforces family ownership/membership
      }
      if (cancelled || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
      channel = sb
        .channel(topic, { config: { private: true } })
        .on('broadcast', { event: 'pb_sync' }, schedulePull)
        .subscribe((status) => {
          if (!cancelled && activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) {
            familySubscribedRef.current = status === 'SUBSCRIBED';
          }
        });
    })();
    return () => {
      syncTeardownsRef.current.delete(teardown);
      teardown();
    };
  }, [refreshCloudData, user, activeFamilyGroupId, syncRecoverySeq]);

  // Single bounded, visibility/online-aware periodic refresh coordinator covering both personal
  // and family channels — runs even if Broadcast reports SUBSCRIBED but delivers zero events.
  useEffect(() => {
    if (!user || !supabase || activeSessionGuard.state.signingOut) return;
    const effectToken = activeSessionGuard.capture();
    let stopped = false;
    const pollTimer = setInterval(() => {
      if (stopped || !activeSessionGuard.canWriteCacheForUser(user.id, effectToken)) return;
      const shouldPoll = shouldRunPeriodicSyncPoll({
        nowMs: Date.now(),
        lastRefreshAtMs: lastRefreshAtRef.current,
        lastBroadcastAtMs: lastBroadcastAtRef.current,
        isVisible: typeof document === 'undefined' ? true : document.visibilityState === 'visible',
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        isRefreshing: refreshingRef.current,
        userSubscribed: userSubscribedRef.current,
        hasActiveFamily: Boolean(activeFamilyGroupId),
        familySubscribed: familySubscribedRef.current,
      });
      if (shouldPoll) {
        void refreshCloudData();
      }
    }, 30_000);
    const teardown = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(pollTimer);
    };
    syncTeardownsRef.current.add(teardown);
    return () => {
      syncTeardownsRef.current.delete(teardown);
      teardown();
    };
  }, [refreshCloudData, user, activeFamilyGroupId, syncRecoverySeq]);

  const hydrate = useCallback(async () => {
    const token = scopeGuardRef.current.invalidate();
    const sessionToken = activeSessionGuard.capture();
    if (user && !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
      return;
    }
    setLoading(true);
    cloudLoadErrorRef.current = null;
    setCloudLoadError(null);
    try {
      setHasPendingV1Migration(Boolean(detectPendingV1Data(localStorage)));
    } catch {
      setHasPendingV1Migration(false);
    }

    if (user && supabase) {
      const userMeta = user.user_metadata as
        | { full_name?: string; name?: string; avatar_url?: string; picture?: string }
        | undefined;
      const isVerifiedSameUser =
        verifiedAccountIdRef.current === user.id && dataRef.current.profile.id === user.id;
      const existingSameUserName = isVerifiedSameUser ? dataRef.current.profile.name : null;
      const existingSameUserAvatar = isVerifiedSameUser ? dataRef.current.profile.avatarUrl : null;
      const resolvedFallbackName = resolveAccountDisplayName({
        profileName: existingSameUserName,
        fullName: userMeta?.full_name,
        name: userMeta?.name,
        email: user.email ?? '',
      });
      const resolvedFallbackAvatar = resolveAccountAvatarUrl({
        profileAvatarUrl: existingSameUserAvatar,
        metadataAvatarUrl: userMeta?.avatar_url,
        metadataPicture: userMeta?.picture,
      });

      // Immediately clear previous account / guest data before the cloud request resolves
      if (!isVerifiedSameUser) {
        const blank = createBlankAccountState({
          userId: user.id,
          email: user.email ?? '',
          name: resolvedFallbackName,
          avatarUrl: resolvedFallbackAvatar,
        });
        dataRef.current = blank;
        setData(blank);
        setGuestMigrationPreview(null);
        setPendingSyncCount(0);
        setOfflineSyncState('synced');
      }

      try {
        const cloudState = await loadSupabaseState(
          user.id,
          user.email ?? '',
          {
            fullName: userMeta?.full_name,
            name: userMeta?.name,
            avatarUrl: userMeta?.avatar_url,
            picture: userMeta?.picture,
          },
          { skipCacheSave: true },
        );
        if (!scopeGuardRef.current.isCurrent(token) || !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
          return;
        }
        const pendingQ = readOutbox(user.id);
        const pendingV4 = readV4Outbox(user.id);
        setPendingSyncCount(pendingQ.length + pendingV4.length);

        // Preserve any legacy device-local V4 records in a safe snapshot key before overwriting UI prefs
        const legacySnapshotKey = `paisabachao-v4-legacy-local:${user.id}`;
        try {
          if (!localStorage.getItem(legacySnapshotKey) && !localStorage.getItem(isV4LocalImportKey(user.id))) {
            const scopedLocal = loadScopedUiPrefs(user.id);
            const hasLocalV4 =
              Boolean(scopedLocal.accounts?.length) ||
              Boolean(scopedLocal.udharEntries?.length) ||
              Boolean(scopedLocal.recurringRules?.length) ||
              Boolean(scopedLocal.billReminders?.length);
            if (hasLocalV4) {
              localStorage.setItem(
                legacySnapshotKey,
                JSON.stringify({
                  accounts: scopedLocal.accounts ?? [],
                  udharEntries: scopedLocal.udharEntries ?? [],
                  recurringRules: scopedLocal.recurringRules ?? [],
                  billReminders: scopedLocal.billReminders ?? [],
                }),
              );
            }
          }
          const rawLegacy = localStorage.getItem(legacySnapshotKey);
          if (rawLegacy && !localStorage.getItem(isV4LocalImportKey(user.id))) {
            const parsedLegacy = JSON.parse(rawLegacy);
            const v4Preview = buildV4LocalImportPreview({
              localAccounts: parsedLegacy.accounts,
              localUdhar: parsedLegacy.udharEntries,
              localRecurring: parsedLegacy.recurringRules,
              localBills: parsedLegacy.billReminders,
              cloudState,
            });
            setV4LocalImportPreview(v4Preview.hasData ? v4Preview : null);
          } else {
            setV4LocalImportPreview(null);
          }
        } catch {
          setV4LocalImportPreview(null);
        }

        // Merge any unsynced offline items into visible state without duplicating, drifting, or resurrecting deletes
        const baseHydrateExpenses = mergePendingExpensesIntoCloud(cloudState.expenses, pendingQ);
        const reconciledHydrateUdhar = reconcilePendingUdharStateIntoCloud({
          cloudUdharEntries: cloudState.udharEntries ?? [],
          cloudExpenses: baseHydrateExpenses,
          v4Outbox: pendingV4,
          localFallbackUdharEntries: dataRef.current.udharEntries ?? [],
          timeZone: cloudState.profile.timezone || DEFAULT_TIMEZONE,
          currency: cloudState.profile.currency,
        });
        const mergedState: AppDataState = {
          ...cloudState,
          expenses: reconciledHydrateUdhar.expenses,
          accounts: mergePendingV4RecordsIntoCloud(
            'finance_accounts',
            cloudState.accounts ?? [],
            pendingV4,
            dataRef.current.accounts ?? [],
          ),
          udharEntries: reconciledHydrateUdhar.udharEntries,
          recurringRules: mergePendingV4RecordsIntoCloud(
            'recurring_rules',
            cloudState.recurringRules ?? [],
            pendingV4,
            dataRef.current.recurringRules ?? [],
          ),
          billReminders: mergePendingV4RecordsIntoCloud(
            'bill_reminders',
            cloudState.billReminders,
            pendingV4,
            dataRef.current.billReminders,
          ),
        };

        if (!scopeGuardRef.current.isCurrent(token) || !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
          return;
        }
        verifiedAccountIdRef.current = user.id;
        cloudLoadErrorRef.current = null;
        dataRef.current = mergedState;
        setData(mergedState);
        saveUserScopedCache(user.id, mergedState, undefined, sessionToken);
        lastRefreshAtRef.current = Date.now();
        if (mergedState.profile.themeMode) {
          applyRemoteTheme(mergedState.profile.themeMode);
        }
        setPendingPayBillIds(getPendingPayBillIds(pendingV4));
        setOfflineSyncState(
          deriveEffectiveOfflineSyncState({
            expenseOutboxCount: pendingQ.length,
            v4Outbox: pendingV4,
            hasDeviceOnlyRecords: hasUnsyncedLocalRecords(mergedState),
            isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
          }),
        );

        // Detect safe Guest-to-Account migration preview
        if (!isGuestMigrationDismissedForUser(user.id)) {
          const guestRaw = loadPendingGuestDataForPreview();
          if (guestRaw) {
            const preview = buildGuestToAccountPreview(guestRaw, mergedState);
            setGuestMigrationPreview(preview.hasData ? preview : null);
          } else {
            setGuestMigrationPreview(null);
          }
        } else {
          setGuestMigrationPreview(null);
        }

        if (pendingQ.length + pendingV4.length > 0 && navigator.onLine && activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
          void retryOfflineSync({ includeConflicts: false });
        }
      } catch (err) {
        if (!scopeGuardRef.current.isCurrent(token) || !activeSessionGuard.canWriteCacheForUser(user.id, sessionToken)) {
          return;
        }
        const fallbackState = buildCloudLoadFallbackState({
          currentState: dataRef.current,
          isVerifiedSameAccount: verifiedAccountIdRef.current === user.id,
          userId: user.id,
          email: user.email ?? '',
          fallbackName: resolvedFallbackName,
          fallbackAvatar: resolvedFallbackAvatar,
        });
        dataRef.current = fallbackState;
        setData(fallbackState);
        setGuestMigrationPreview(null);

        const msg = err instanceof Error ? err.message : 'Failed to load account data';
        cloudLoadErrorRef.current = msg;
        setCloudLoadError(msg);
        pushToast(msg, 'error', {
          label: t(fallbackState.profile.preferredLanguage, 'retry'),
          onClick: () => {
            void hydrate();
          },
        });
      }
    } else {
      verifiedAccountIdRef.current = null;
      cloudLoadErrorRef.current = null;
      const guestState = loadGuestState();
      if (!scopeGuardRef.current.isCurrent(token)) {
        return;
      }
      dataRef.current = guestState;
      setData(guestState);
      setGuestMigrationPreview(null);
      setPendingSyncCount(0);
      setOfflineSyncState('synced');
    }
    if (scopeGuardRef.current.isCurrent(token)) {
      setLoading(false);
    }
  }, [applyRemoteTheme, hasUnsyncedLocalRecords, user, isGuest, pushToast, retryOfflineSync]);

  useEffect(() => {
    if (authLoading) return;
    // Pause native capture ('') when logged out with Guest Mode OFF
    setAndroidActiveProfileScope(resolveNativeCaptureScope(user?.id ?? null, isGuest));
  }, [authLoading, user?.id, isGuest]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!cancelled) {
        await hydrate();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrate]);

  const applyGuestToAccountMigration = async () => {
    if (!user || !supabase || !guestMigrationPreview || !guestMigrationPreview.hasData) return;
    const token = scopeGuardRef.current.capture();
    try {
      if (guestMigrationPreview.newExpenses.length > 0) {
        const cloud = buildExpenseCloudAdapter();
        for (const e of guestMigrationPreview.newExpenses) {
          if (!scopeGuardRef.current.isCurrent(token)) return;
          await cloud?.insertExpense({
            user_id: user.id,
            family_id: null,
            visibility: 'private',
            description: e.description,
            amount: e.amount,
            category: e.category,
            member_label: e.memberLabel,
            expense_date: e.date,
            is_recurring: e.isRecurring,
            recurrence_interval: e.recurrenceInterval ?? null,
            next_due_date: e.nextDueDate ?? null,
            bill_storage_path: null,
            notes: e.notes ?? null,
            payment_method: e.paymentMethod ?? 'other',
            transaction_type: e.transactionType ?? 'expense',
            deal_saved_amount: e.dealSavedAmount ?? 0,
            client_mutation_id: `guest-mig-${e.id}`,
            entry_time: e.time ?? null,
          });
        }
      }

      if (!scopeGuardRef.current.isCurrent(token)) return;
      if (guestMigrationPreview.newIncomes.length > 0) {
        await supabase.from('incomes').insert(
          guestMigrationPreview.newIncomes.map((i) => ({
            user_id: user.id,
            source: i.source,
            amount: i.amount,
            frequency: i.frequency,
            received_date: i.receivedDate,
            notes: i.notes ?? null,
          })),
        );
      }

      if (!scopeGuardRef.current.isCurrent(token)) return;
      if (guestMigrationPreview.newGoals.length > 0) {
        await supabase.from('savings_goals').insert(
          guestMigrationPreview.newGoals.map((g) => ({
            user_id: user.id,
            title: g.title,
            target_amount: g.targetAmount,
            saved_amount: g.savedAmount,
            target_date: g.targetDate ?? null,
            status: g.status,
          })),
        );
      }

      if (!scopeGuardRef.current.isCurrent(token)) return;
      const defaultListId = dataRef.current.shoppingLists[0]?.id;
      if (defaultListId && guestMigrationPreview.newShoppingItems.length > 0) {
        await supabase.from('shopping_items').insert(
          guestMigrationPreview.newShoppingItems.map((it) => ({
            list_id: defaultListId,
            user_id: user.id,
            name: it.name,
            quantity: it.quantity,
            unit: it.unit,
            preferred_brand: it.preferredBrand ?? null,
            is_custom: true,
          })),
        );
      }

      if (!scopeGuardRef.current.isCurrent(token)) return;
      markGuestMigrationHandledForUser(user.id);
      setGuestMigrationPreview(null);
      await hydrate();
      if (scopeGuardRef.current.isCurrent(token)) {
        pushToast('Guest data safely imported without duplicates.', 'success');
      }
    } catch (err) {
      if (scopeGuardRef.current.isCurrent(token)) {
        pushToast(err instanceof Error ? err.message : 'Guest migration failed', 'error');
      }
    }
  };

  const dismissGuestToAccountMigration = () => {
    if (user) {
      markGuestMigrationHandledForUser(user.id);
    }
    setGuestMigrationPreview(null);
  };

  const runCloudOp = useCallback(
    async (params: {
      optimistic: (prev: AppDataState) => AppDataState;
      rollback: (prev: AppDataState, snapshot: AppDataState) => AppDataState;
      cloudWork: (nextState: AppDataState) => Promise<string | void>;
      localCreatedId?: string;
      retryFn?: () => Promise<MutationResult>;
      failMessage?: string;
    }): Promise<MutationResult> => {
      const token = scopeGuardRef.current.capture();
      const snapshot = dataRef.current;
      const next = commitState(params.optimistic);

      if (!user || !supabase) {
        return { ok: true, createdId: params.localCreatedId };
      }

      try {
        const cloudCreatedId = await params.cloudWork(next);
        if (!scopeGuardRef.current.isCurrent(token)) {
          return { ok: false, error: 'Account changed' };
        }
        return { ok: true, createdId: cloudCreatedId ?? params.localCreatedId };
      } catch (err) {
        if (!scopeGuardRef.current.isCurrent(token)) {
          return { ok: false, error: 'Account changed' };
        }
        const msg = err instanceof Error ? err.message : 'Cloud sync failed';
        commitState((prev) => params.rollback(prev, snapshot));
        const lang = dataRef.current.profile.preferredLanguage;
        pushToast(
          `${params.failMessage || t(lang, 'saveFailedRestored')} (${msg})`,
          'error',
          params.retryFn
            ? {
                label: t(lang, 'retry'),
                onClick: () => {
                  void params.retryFn?.();
                },
              }
            : undefined,
        );
        return { ok: false, error: msg };
      }
    },
    [commitState, pushToast, user],
  );

  const migrateV1Now = async () => {
    const migrated = runSafeBrowserV1Migration(localStorage);
    if (!migrated) {
      pushToast('No valid V1 data found to migrate.', 'info');
      setHasPendingV1Migration(false);
      return;
    }

    if (!user || !supabase) {
      const merged = commitState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          monthlyBudget: migrated.profile.monthlyBudget,
          preferredLanguage: migrated.profile.preferredLanguage,
          familySize: migrated.profile.familySize,
        },
        expenses: [...migrated.expenses, ...prev.expenses],
        shoppingItems: [...prev.shoppingItems, ...migrated.shoppingItems],
        priceQuotes: [...prev.priceQuotes, ...migrated.priceQuotes],
        storeConfigs: migrated.storeConfigs,
        wishlist: [...prev.wishlist, ...migrated.wishlist],
        rechargePlans: [...prev.rechargePlans, ...migrated.rechargePlans],
        offers: [...prev.offers, ...migrated.offers],
        localFamilyLabels: Array.from(
          new Set([...prev.localFamilyLabels, ...migrated.localFamilyLabels]),
        ),
      }));
      saveGuestState(merged);
      setHasPendingV1Migration(false);
      pushToast('Safely migrated PaisaBachao V1 data (backup kept in browser).', 'success');
      return;
    }

    const token = scopeGuardRef.current.capture();
    try {
      const defaultListId = dataRef.current.shoppingLists[0]?.id;
      const { error: profErr } = await supabase
        .from('profiles')
        .update({
          monthly_budget: migrated.profile.monthlyBudget,
          preferred_language: migrated.profile.preferredLanguage,
          family_size: migrated.profile.familySize,
        })
        .eq('id', user.id);
      if (profErr) throw new Error(profErr.message);

      if (migrated.expenses.length > 0) {
        const { error: expErr } = await supabase.from('expenses').insert(
          migrated.expenses.map((e) => ({
            user_id: user.id,
            description: e.description,
            amount: e.amount,
            category: e.category,
            member_label: e.memberLabel,
            expense_date: e.date,
            visibility: 'private',
          })),
        );
        if (expErr) throw new Error(expErr.message);
      }

      if (defaultListId && migrated.shoppingItems.length > 0) {
        const oldToNewItemId = new Map<string, string>();
        for (const item of migrated.shoppingItems) {
          const { data: insertedItem, error: itemErr } = await supabase
            .from('shopping_items')
            .insert({
              list_id: defaultListId,
              user_id: user.id,
              name: item.name,
              quantity: item.quantity,
              unit: item.unit,
              is_custom: true,
            })
            .select('id')
            .single();
          if (itemErr) throw new Error(itemErr.message);
          if (insertedItem) {
            oldToNewItemId.set(item.id, insertedItem.id);
          }
        }

        const quotesToInsert = migrated.priceQuotes
          .map((q) => {
            const mappedId = oldToNewItemId.get(q.itemId);
            if (!mappedId) return null;
            return {
              user_id: user.id,
              item_id: mappedId,
              store_name: q.store,
              price: q.price,
              data_source: q.dataSource,
              is_verified_live: false,
            };
          })
          .filter((q): q is NonNullable<typeof q> => q !== null);

        if (quotesToInsert.length > 0) {
          const { error: quoteErr } = await supabase.from('price_quotes').insert(quotesToInsert);
          if (quoteErr) throw new Error(quoteErr.message);
        }
      }

      const fresh = await loadSupabaseState(user.id, user.email ?? '');
      if (!scopeGuardRef.current.isCurrent(token)) return;
      verifiedAccountIdRef.current = user.id;
      dataRef.current = fresh;
      setData(fresh);
      setHasPendingV1Migration(false);
      pushToast('Migrated PaisaBachao V1 data into your Supabase account.', 'success');
    } catch (err) {
      if (scopeGuardRef.current.isCurrent(token)) {
        pushToast(err instanceof Error ? err.message : 'V1 migration failed', 'error');
      }
    }
  };

  const dismissV1Migration = () => {
    try {
      const raw = localStorage.getItem(V1_STORAGE_KEY);
      if (raw && !localStorage.getItem(V1_BACKUP_KEY)) {
        localStorage.setItem(V1_BACKUP_KEY, raw);
      }
      localStorage.setItem(V1_MIGRATED_FLAG, 'dismissed');
    } catch {
      // ignore
    }
    setHasPendingV1Migration(false);
  };

  const updateProfile = async (patch: Partial<UserProfile>): Promise<MutationResult> => {
    const curMonth = currentMonthPrefix(patch.timezone || dataRef.current.profile.timezone || DEFAULT_TIMEZONE);
    const shouldUpdateBudgets = patch.monthlyBudget !== undefined || patch.monthlyBudgets !== undefined;
    const mergedBudgets =
      patch.monthlyBudget !== undefined
        ? {
            ...dataRef.current.profile.monthlyBudgets,
            ...(patch.monthlyBudgets ?? {}),
            [curMonth]: patch.monthlyBudget,
          }
        : (patch.monthlyBudgets ?? dataRef.current.profile.monthlyBudgets);

    const enrichedPatch: Partial<UserProfile> = {
      ...patch,
      ...(shouldUpdateBudgets ? { monthlyBudgets: mergedBudgets } : {}),
    };

    const nowIso = new Date().toISOString();
    let savedLocalOnly = false;
    const result = await runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        profile: { ...prev.profile, ...enrichedPatch, updatedAt: nowIso },
      }),
      rollback: (prev, snap) => ({ ...prev, profile: snap.profile }),
      cloudWork: async () => {
        const payloads = buildPartialProfilePayload(enrichedPatch, nowIso);
        if (Object.keys(payloads.all).length <= 1) return;

        const { error } = await supabase!.from('profiles').update(payloads.all).eq('id', user!.id);
        if (error) {
          if (isMissingSchemaColumnError(error.message)) {
            const v42Only = { ...payloads.base, ...payloads.v3, ...payloads.v4, ...payloads.v42 };
            const { error: v42Err } = await supabase!.from('profiles').update(v42Only).eq('id', user!.id);
            if (!v42Err) {
              if (Object.keys(payloads.v43).length > 0) {
                savedLocalOnly = true;
                setOfflineSyncState('device_only');
              }
              return;
            }
            const v4Only = { ...payloads.base, ...payloads.v3, ...payloads.v4 };
            const { error: v4Err } = await supabase!.from('profiles').update(v4Only).eq('id', user!.id);
            if (!v4Err) {
              if (Object.keys(payloads.v42).length > 0 || Object.keys(payloads.v43).length > 0) {
                savedLocalOnly = true;
                setOfflineSyncState('device_only');
              }
              return;
            }
            const v3Only = { ...payloads.base, ...payloads.v3 };
            const { error: v3Err } = await supabase!.from('profiles').update(v3Only).eq('id', user!.id);
            if (!v3Err) {
              savedLocalOnly = true;
              setOfflineSyncState('device_only');
              return;
            }
            if (Object.keys(payloads.base).length > 1) {
              const { error: fallbackErr } = await supabase!
                .from('profiles')
                .update(payloads.base)
                .eq('id', user!.id);
              if (fallbackErr) throw new Error(fallbackErr.message);
            }
            savedLocalOnly = true;
            setOfflineSyncState('device_only');
            return;
          }
          throw new Error(error.message);
        }
      },
      retryFn: () => updateProfile(patch),
    });
    return savedLocalOnly && result.ok ? { ...result, savedLocalOnly: true } : result;
  };

  const addCategory = async (name: string, monthlyLimit: number | null): Promise<MutationResult> => {
    const clean = name.trim();
    if (!clean) return { ok: false, error: 'Category name is required.' };
    const optimistic: ExpenseCategory = {
      id: uid(),
      name: clean,
      monthlyLimit,
      isDefault: false,
    };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, categories: [...prev.categories, optimistic] }),
      rollback: (prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== optimistic.id),
      }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('expense_categories')
          .insert({
            user_id: user!.id,
            name: clean,
            monthly_limit: monthlyLimit,
            is_default: false,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to add category');
        commitState((prev) => ({
          ...prev,
          categories: prev.categories.map((c) =>
            c.id === optimistic.id ? { ...c, id: row.id } : c,
          ),
        }));
      },
      retryFn: () => addCategory(name, monthlyLimit),
    });
  };

  const updateCategoryLimit = async (
    id: string,
    monthlyLimit: number | null,
  ): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === id ? { ...c, monthlyLimit } : c)),
      }),
      rollback: (prev, snap) => ({ ...prev, categories: snap.categories }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('expense_categories')
          .update({ monthly_limit: monthlyLimit })
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to update category limit');
      },
      retryFn: () => updateCategoryLimit(id, monthlyLimit),
    });

  const deleteCategory = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== id),
      }),
      rollback: (prev, snap) => ({ ...prev, categories: snap.categories }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('expense_categories')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete category');
      },
      retryFn: () => deleteCategory(id),
    });

  const addIncome = async (income: Omit<IncomeEntry, 'id'>): Promise<MutationResult> => {
    const cleanAmount = fromPaise(Math.max(0, toPaise(income.amount)));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      return { ok: false, error: 'Income amount must be greater than zero.' };
    }
    const mutId = income.clientMutationId || `inc-${uid()}`;
    const existingLocal = dataRef.current.incomes.find((i) => i.clientMutationId === mutId);
    if (existingLocal) {
      return { ok: true, createdId: existingLocal.id, deduplicated: true };
    }
    const entry: IncomeEntry = { ...income, amount: cleanAmount, id: uid(), clientMutationId: mutId };
    return runCloudOp({
      localCreatedId: entry.id,
      optimistic: (prev) => ({
        ...prev,
        incomes: prev.incomes.some((i) => i.clientMutationId === mutId)
          ? prev.incomes
          : [entry, ...prev.incomes],
      }),
      rollback: (prev) => ({ ...prev, incomes: prev.incomes.filter((i) => i.id !== entry.id) }),
      cloudWork: async () => {
        const base = {
          user_id: user!.id,
          source: entry.source,
          amount: entry.amount,
          frequency: entry.frequency,
          received_date: entry.receivedDate,
          notes: entry.notes ?? null,
        };
        let res = await supabase!
          .from('incomes')
          .insert({
            ...base,
            payment_method: entry.paymentMethod ?? 'other',
            client_mutation_id: mutId,
          })
          .select()
          .single();
        if (
          res.error &&
          (res.error.code === '23505' || /duplicate key|unique constraint/i.test(res.error.message))
        ) {
          const existing = await supabase!
            .from('incomes')
            .select('*')
            .eq('user_id', user!.id)
            .eq('client_mutation_id', mutId)
            .maybeSingle();
          if (existing.data) {
            commitState((prev) => ({
              ...prev,
              incomes: prev.incomes.map((i) =>
                i.id === entry.id
                  ? { ...i, id: existing.data.id, updatedAt: existing.data.updated_at ?? undefined }
                  : i,
              ),
            }));
            return existing.data.id as string;
          }
        }
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!.from('incomes').insert(base).select().single();
        }
        if (res.error || !res.data) throw new Error(res.error?.message || 'Failed to save income');
        commitState((prev) => ({
          ...prev,
          incomes: prev.incomes.map((i) =>
            i.id === entry.id
              ? { ...i, id: res.data.id, updatedAt: res.data.updated_at ?? undefined }
              : i,
          ),
        }));
        return res.data.id as string;
      },
      retryFn: () => addIncome({ ...income, clientMutationId: mutId }),
    });
  };

  const updateIncome = async (
    id: string,
    patch: Partial<Omit<IncomeEntry, 'id'>>,
  ): Promise<MutationResult> => {
    const existing = dataRef.current.incomes.find((i) => i.id === id);
    if (!existing) return { ok: false, error: 'Income entry not found.' };
    if (patch.amount !== undefined && (!Number.isFinite(patch.amount) || patch.amount <= 0)) {
      return { ok: false, error: 'Income amount must be greater than zero.' };
    }
    const nowIso = new Date().toISOString();
    const cleanPatch = {
      ...patch,
      ...(patch.amount !== undefined ? { amount: fromPaise(toPaise(patch.amount)) } : {}),
      updatedAt: nowIso,
    };
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        incomes: prev.incomes.map((i) => (i.id === id ? { ...i, ...cleanPatch } : i)),
      }),
      rollback: (prev, snap) => ({ ...prev, incomes: snap.incomes }),
      cloudWork: async () => {
        const base: Record<string, unknown> = {};
        if (cleanPatch.source !== undefined) base.source = cleanPatch.source;
        if (cleanPatch.amount !== undefined) base.amount = cleanPatch.amount;
        if (cleanPatch.frequency !== undefined) base.frequency = cleanPatch.frequency;
        if (cleanPatch.receivedDate !== undefined) base.received_date = cleanPatch.receivedDate;
        if (cleanPatch.notes !== undefined) base.notes = cleanPatch.notes ?? null;
        const full: Record<string, unknown> = {
          ...base,
          ...(cleanPatch.paymentMethod !== undefined ? { payment_method: cleanPatch.paymentMethod } : {}),
          updated_at: nowIso,
        };
        let res = await supabase!
          .from('incomes')
          .update(full)
          .eq('id', id)
          .eq('user_id', user!.id)
          .select('id');
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!
            .from('incomes')
            .update(base)
            .eq('id', id)
            .eq('user_id', user!.id)
            .select('id');
        }
        if (res.error || !res.data?.length) throw new Error(res.error?.message || 'Failed to update income');
      },
      retryFn: () => updateIncome(id, patch),
    });
  };

  const deleteIncome = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({ ...prev, incomes: prev.incomes.filter((i) => i.id !== id) }),
      rollback: (prev, snap) => ({ ...prev, incomes: snap.incomes }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('incomes')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete income');
      },
      retryFn: () => deleteIncome(id),
    });

  const restoreIncome = async (entry: IncomeEntry): Promise<MutationResult> => {
    const { id: _oldId, ...rest } = entry;
    void _oldId;
    return addIncome({ ...rest, clientMutationId: `undo-inc-${uid()}` });
  };

  const applyExpensesState = useCallback(
    (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => {
      if (dataRef.current.profile.id !== scopeGuardRef.current.scopeId) {
        return;
      }
      const next = {
        ...dataRef.current,
        expenses: updater(dataRef.current.expenses),
      };
      dataRef.current = next;
      setData(next);
      if (user && verifiedAccountIdRef.current === user.id) {
        saveUserScopedCache(user.id, next, undefined, activeSessionGuard.capture());
      }
    },
    [user],
  );

  const persistGuestExpenses = useCallback(
    (expenses: ExpenseEntry[]) => {
      if (!user && scopeGuardRef.current.scopeId === 'guest') {
        saveGuestState({ ...dataRef.current, expenses });
      }
    },
    [user],
  );

  const addExpense = async (expense: Omit<ExpenseEntry, 'id'>): Promise<MutationResult> => {
    const token = scopeGuardRef.current.capture();
    const tz = dataRef.current.profile.timezone || DEFAULT_TIMEZONE;
    const today = todayIso(tz);
    const explicitTime = normalizeTimeString(expense.time)?.canonical;
    const resolvedTime =
      explicitTime ?? (expense.date === today ? currentTimeHHmm(tz) : undefined);
    const entry: ExpenseEntry = {
      ...expense,
      id: `offline-${uid()}`,
      clientMutationId: expense.clientMutationId || uid(),
      paymentMethod: expense.paymentMethod ?? dataRef.current.profile.lastPaymentMethod ?? 'upi',
      transactionType: expense.transactionType ?? 'expense',
      time: resolvedTime,
      createdAt: expense.createdAt || new Date().toISOString(),
    };

    if (entry.paymentMethod && entry.paymentMethod !== dataRef.current.profile.lastPaymentMethod) {
      if (user && supabase && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void updateProfile({ lastPaymentMethod: entry.paymentMethod! });
      } else {
        commitState((prev) => ({
          ...prev,
          profile: { ...prev.profile, lastPaymentMethod: entry.paymentMethod! },
        }));
      }
    }

    const result = await syncAddExpense({
      entry,
      userId: user?.id ?? null,
      familyGroupId: dataRef.current.familyGroup?.id ?? null,
      timeZone: tz,
      cloud: buildExpenseCloudAdapter(),
      applyState: (updater) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        applyExpensesState(updater);
      },
      persistGuest: (expenses) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        persistGuestExpenses(expenses);
      },
      onOfflineQueued: (q) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        setPendingSyncCount(q.length);
        setOfflineSyncState(navigator.onLine ? 'saved_device' : 'waiting_internet');
      },
    });

    if (!scopeGuardRef.current.isCurrent(token)) {
      return { ok: false, error: 'Account changed' };
    }
    if (!result.ok) {
      const lang = dataRef.current.profile.preferredLanguage;
      pushToast(`${t(lang, 'saveFailedRestored')} (${result.error ?? ''})`, 'error', {
        label: t(lang, 'retry'),
        onClick: () => {
          void addExpense(expense);
        },
      });
    }
    return result;
  };

  const updateExpense = async (
    id: string,
    patch: Partial<ExpenseEntry>,
  ): Promise<MutationResult> => {
    const token = scopeGuardRef.current.capture();
    const result = await syncUpdateExpense({
      id,
      patch,
      previousExpenses: dataRef.current.expenses,
      userId: user?.id ?? null,
      familyGroupId: dataRef.current.familyGroup?.id ?? null,
      timeZone: dataRef.current.profile.timezone || DEFAULT_TIMEZONE,
      cloud: buildExpenseCloudAdapter(),
      applyState: (updater) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        applyExpensesState(updater);
      },
      persistGuest: (expenses) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        persistGuestExpenses(expenses);
      },
      onOfflineQueued: (q) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        setPendingSyncCount(q.length);
        setOfflineSyncState(navigator.onLine ? 'saved_device' : 'waiting_internet');
      },
    });

    if (!scopeGuardRef.current.isCurrent(token)) {
      return { ok: false, error: 'Account changed' };
    }
    if (!result.ok) {
      const lang = dataRef.current.profile.preferredLanguage;
      pushToast(`${t(lang, 'saveFailedRestored')} (${result.error ?? ''})`, 'error', {
        label: t(lang, 'retry'),
        onClick: () => {
          void updateExpense(id, patch);
        },
      });
    }
    return result;
  };

  const deleteExpense = async (id: string): Promise<MutationResult> => {
    const token = scopeGuardRef.current.capture();
    const result = await syncDeleteExpense({
      id,
      previousExpenses: dataRef.current.expenses,
      userId: user?.id ?? null,
      cloud: buildExpenseCloudAdapter(),
      applyState: (updater) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        applyExpensesState(updater);
      },
      persistGuest: (expenses) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        persistGuestExpenses(expenses);
      },
      onOfflineQueued: (q) => {
        if (!scopeGuardRef.current.isCurrent(token)) return;
        setPendingSyncCount(q.length);
        setOfflineSyncState(navigator.onLine ? 'saved_device' : 'waiting_internet');
      },
    });

    if (!scopeGuardRef.current.isCurrent(token)) {
      return { ok: false, error: 'Account changed' };
    }
    if (!result.ok) {
      const lang = dataRef.current.profile.preferredLanguage;
      pushToast(`${t(lang, 'deleteFailedRestored')} (${result.error ?? ''})`, 'error', {
        label: t(lang, 'retry'),
        onClick: () => {
          void deleteExpense(id);
        },
      });
    }
    return result;
  };

  const restoreExpense = async (entry: ExpenseEntry): Promise<MutationResult> => {
    if (isLinkedUdharExpense(entry)) {
      pushToast(LINKED_UDHAR_EDIT_DELETE_ERROR, 'error');
      return { ok: false, error: LINKED_UDHAR_EDIT_DELETE_ERROR };
    }
    const { id: _oldId, syncStatus: _syncStatus, ...rest } = entry;
    void _oldId;
    void _syncStatus;
    return addExpense({
      ...rest,
      clientMutationId: `undo-exp-${uid()}`,
    });
  };

  const addGoal = async (goal: Omit<SavingsGoal, 'id'>): Promise<MutationResult> => {
    const entry: SavingsGoal = {
      ...goal,
      id: uid(),
      transactions: goal.transactions ?? (goal.savedAmount > 0 ? [{ id: uid(), type: 'contribution', amount: goal.savedAmount, date: todayIso(), note: 'Initial deposit' }] : []),
    };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, goals: [entry, ...prev.goals] }),
      rollback: (prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== entry.id) }),
      cloudWork: async () => {
        const base = {
          user_id: user!.id,
          title: entry.title,
          target_amount: entry.targetAmount,
          saved_amount: entry.savedAmount,
          target_date: entry.targetDate ?? null,
          status: entry.status,
        };
        let res = await supabase!
          .from('savings_goals')
          .insert({ ...base, icon: entry.icon ?? 'piggy-bank', transactions: entry.transactions })
          .select()
          .single();
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!.from('savings_goals').insert(base).select().single();
        }
        if (res.error || !res.data) throw new Error(res.error?.message || 'Failed to add savings goal');
        commitState((prev) => ({
          ...prev,
          goals: prev.goals.map((g) => (g.id === entry.id ? { ...g, id: res.data.id } : g)),
        }));
      },
      retryFn: () => addGoal(goal),
    });
  };

  const updateGoalSaved = async (id: string, savedAmount: number): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === id
            ? {
                ...g,
                savedAmount,
                status:
                  savedAmount >= g.targetAmount ? ('completed' as const) : ('active' as const),
              }
            : g,
        ),
      }),
      rollback: (prev, snap) => ({ ...prev, goals: snap.goals }),
      cloudWork: async (next) => {
        const target = next.goals.find((g) => g.id === id);
        const { data: rows, error } = await supabase!
          .from('savings_goals')
          .update({ saved_amount: savedAmount, status: target?.status ?? 'active' })
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to update savings goal');
      },
      retryFn: () => updateGoalSaved(id, savedAmount),
    });

  const contributeToGoal = async (id: string, amount: number, note?: string): Promise<MutationResult> => {
    const cleanAmt = fromPaise(Math.max(0, toPaise(amount)));
    if (cleanAmt <= 0) return { ok: false, error: 'Contribution must be greater than 0.' };
    const tx = { id: uid(), type: 'contribution' as const, amount: cleanAmt, date: todayIso(), note };

    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== id) return g;
          const nextSaved = addMoney(g.savedAmount, cleanAmt);
          return {
            ...g,
            savedAmount: nextSaved,
            status: nextSaved >= g.targetAmount ? ('completed' as const) : ('active' as const),
            transactions: [tx, ...(g.transactions ?? [])],
          };
        }),
      }),
      rollback: (prev, snap) => ({ ...prev, goals: snap.goals }),
      cloudWork: async (next) => {
        const target = next.goals.find((g) => g.id === id);
        if (!target) return;
        let res = await supabase!
          .from('savings_goals')
          .update({
            saved_amount: target.savedAmount,
            status: target.status,
            transactions: target.transactions ?? [],
          })
          .eq('id', id)
          .select('id');
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!
            .from('savings_goals')
            .update({ saved_amount: target.savedAmount, status: target.status })
            .eq('id', id)
            .select('id');
        }
        if (res.error || !res.data?.length) throw new Error(res.error?.message || 'Failed to update goal');
      },
      retryFn: () => contributeToGoal(id, amount, note),
    });
  };

  const withdrawFromGoal = async (id: string, amount: number, note?: string): Promise<MutationResult> => {
    const cleanAmt = fromPaise(Math.max(0, toPaise(amount)));
    if (cleanAmt <= 0) return { ok: false, error: 'Withdrawal must be greater than 0.' };
    const existing = dataRef.current.goals.find((g) => g.id === id);
    if (!existing) return { ok: false, error: 'Goal not found.' };
    const actualWithdraw = Math.min(existing.savedAmount, cleanAmt);
    const tx = { id: uid(), type: 'withdrawal' as const, amount: actualWithdraw, date: todayIso(), note };

    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== id) return g;
          const nextSaved = Math.max(0, subtractMoney(g.savedAmount, actualWithdraw));
          return {
            ...g,
            savedAmount: nextSaved,
            status: nextSaved >= g.targetAmount ? ('completed' as const) : ('active' as const),
            transactions: [tx, ...(g.transactions ?? [])],
          };
        }),
      }),
      rollback: (prev, snap) => ({ ...prev, goals: snap.goals }),
      cloudWork: async (next) => {
        const target = next.goals.find((g) => g.id === id);
        if (!target) return;
        let res = await supabase!
          .from('savings_goals')
          .update({
            saved_amount: target.savedAmount,
            status: target.status,
            transactions: target.transactions ?? [],
          })
          .eq('id', id)
          .select('id');
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!
            .from('savings_goals')
            .update({ saved_amount: target.savedAmount, status: target.status })
            .eq('id', id)
            .select('id');
        }
        if (res.error || !res.data?.length) throw new Error(res.error?.message || 'Failed to withdraw');
      },
      retryFn: () => withdrawFromGoal(id, amount, note),
    });
  };

  const deleteGoal = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== id) }),
      rollback: (prev, snap) => ({ ...prev, goals: snap.goals }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('savings_goals')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete goal');
      },
      retryFn: () => deleteGoal(id),
    });

  // Bills, EMI & Subscription Reminders (honest cloud/local-only states + safe 29/30/31 dates)
  const addBillReminder = async (
    reminder: Omit<BillReminder, 'id' | 'paymentHistory'>,
  ): Promise<MutationResult> => {
    const mutationId = reminder.clientMutationId || uid();
    const id = uid();
    const entry: BillReminder = {
      ...reminder,
      id,
      clientMutationId: mutationId,
      paymentHistory: [],
      syncStatus: user && supabase ? 'pending' : 'saved_device',
    };
    commitState((prev) => ({ ...prev, billReminders: [entry, ...prev.billReminders] }));

    if (!user || !supabase) {
      return { ok: true, createdId: id, savedLocalOnly: true };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueV4Outbox(user.id, {
        id: uid(),
        table: 'bill_reminders',
        op: 'upsert',
        targetId: id,
        clientMutationId: mutationId,
        payload: {
          id,
          title: entry.title,
          category: entry.category,
          amount: entry.amount,
          due_date: entry.dueDate,
          frequency: entry.frequency,
          reminder_days_before: entry.reminderDaysBefore,
          is_paid: entry.isPaid,
          notes: entry.notes ?? null,
          payment_history: [],
          client_mutation_id: mutationId,
        },
        createdAt: new Date().toISOString(),
        attempts: 0,
      });
      setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
      setOfflineSyncState('waiting_internet');
      return { ok: true, createdId: id, savedOffline: true };
    }

    const baseInsert = {
      id,
      user_id: user.id,
      title: entry.title,
      category: entry.category,
      amount: entry.amount,
      due_date: entry.dueDate,
      frequency: entry.frequency,
      reminder_days_before: entry.reminderDaysBefore,
      is_paid: entry.isPaid,
      notes: entry.notes ?? null,
      payment_history: [],
    };
    let { data: row, error } = await supabase
      .from('bill_reminders')
      .insert({ ...baseInsert, client_mutation_id: mutationId })
      .select()
      .single();
    if (error && isMissingSchemaColumnError(error.message)) {
      ({ data: row, error } = await supabase.from('bill_reminders').insert(baseInsert).select().single());
    }
    if (error) {
      if (isMissingTableError(error.message)) {
        commitState((prev) => ({
          ...prev,
          billReminders: prev.billReminders.map((b) =>
            b.id === id ? { ...b, syncStatus: 'saved_device' } : b,
          ),
        }));
        setOfflineSyncState('device_only');
        pushToast('Bill reminder saved on this device only (run migration 0005 for cloud sync).', 'info');
        return {
          ok: true,
          createdId: id,
          savedLocalOnly: true,
          error: 'Cloud table bill_reminders is not migrated yet.',
        };
      }
      if (isNetworkLikelyError(error.message)) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'bill_reminders',
          op: 'upsert',
          targetId: id,
          clientMutationId: mutationId,
          payload: { ...baseInsert, client_mutation_id: mutationId },
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: error.message,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: id, savedOffline: true };
      }
      // Roll back optimistic insert on real permission/validation failure
      commitState((prev) => ({
        ...prev,
        billReminders: prev.billReminders.filter((b) => b.id !== id),
      }));
      setOfflineSyncState('sync_failed');
      pushToast(`Bill reminder save failed: ${error.message}`, 'error');
      return { ok: false, error: error.message };
    }
    commitState((prev) => ({
      ...prev,
      billReminders: prev.billReminders.map((b) =>
        b.id === id ? { ...b, id: row?.id ?? id, updatedAt: row?.updated_at, syncStatus: 'synced' } : b,
      ),
    }));
    return { ok: true, createdId: row?.id ?? id };
  };

  const markBillReminderPaid = async (
    id: string,
    createExpense: boolean,
  ): Promise<MutationResult> => {
    const target = dataRef.current.billReminders.find((b) => b.id === id);
    if (!target) return { ok: false, error: 'Reminder not found' };

    const today = todayIso(dataRef.current.profile.timezone);
    const queuedPendingIds =
      user && supabase ? getPendingPayBillIds(readV4Outbox(user.id)) : [];
    const eligibility = canMarkBillPaid(
      target,
      today,
      payingBillIdsRef.current,
      queuedPendingIds,
    );
    if (!eligibility.allowed) {
      const error =
        eligibility.reason === 'in_progress'
          ? 'Payment is already being saved for this installment.'
          : eligibility.reason === 'payment_pending'
            ? 'Payment is pending sync — waiting for internet to verify safely without duplicates.'
            : eligibility.reason === 'already_paid_today'
              ? 'Already paid today. Next installment can be marked paid on a later day.'
              : 'This installment is already marked as paid.';
      return { ok: false, conflict: true, error };
    }

    payingBillIdsRef.current.add(id);
    setPayingBillIds(Array.from(payingBillIdsRef.current));

    try {
      const installmentKey = eligibility.installmentKey;
      const expenseMutationId = `bill-pay-${target.id}-${target.dueDate}`;
      const mappedCat =
        target.category === 'Electricity' || target.category === 'Rent'
          ? target.category
          : target.category === 'Mobile Recharge'
            ? 'Mobile'
            : target.category === 'School Fees'
              ? 'Education'
              : target.category === 'Loan EMI'
                ? 'EMI'
                : 'Other';
      const memberLabel = dataRef.current.localFamilyLabels[0] || 'Me';
      const pm = dataRef.current.profile.lastPaymentMethod ?? 'upi';
      const paymentRecId = `bp-${installmentKey}`;

      // 1. Signed-in accounts: require atomic PostgreSQL RPC (migration 0009) so expense creation,
      //    history append, due-date advance, and account-timezone same-day lock succeed or roll back
      //    together. Never fall back to a non-atomic two-step write that could duplicate expenses.
      if (user && supabase) {
        const rpcParams = {
          p_bill_id: id,
          p_expected_due_date: target.dueDate,
          p_paid_date: today,
          p_create_expense: createExpense,
          p_expense_category: mappedCat,
          p_payment_method: pm,
          p_member_label: memberLabel,
          p_payment_record_id: paymentRecId,
        };

        const queuePendingAtomicPayment = (reason: string): MutationResult => {
          enqueueV4Outbox(user.id, {
            id: uid(),
            table: 'bill_reminders',
            op: 'pay_bill_atomic',
            targetId: id,
            clientMutationId: expenseMutationId,
            payload: rpcParams,
            createdAt: new Date().toISOString(),
            attempts: 1,
            lastError: reason,
          });
          const nextV4 = readV4Outbox(user.id);
          setPendingPayBillIds(getPendingPayBillIds(nextV4));
          setPendingSyncCount(readOutbox(user.id).length + nextV4.length);
          setOfflineSyncState('waiting_internet');
          return {
            ok: false,
            savedOffline: true,
            error:
              'Payment pending — waiting for internet to verify safely and prevent duplicate expenses.',
          };
        };

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          return queuePendingAtomicPayment('Offline — queued atomic bill payment RPC');
        }

        const rpcRes = await supabase.rpc('mark_bill_reminder_paid_atomic', rpcParams);

        if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
          const payload = rpcRes.data as Record<string, unknown>;
          const applyAuthoritativeBill = () => {
            if (typeof payload.due_date !== 'string') return;
            commitState((prev) => ({
              ...prev,
              billReminders: prev.billReminders.map((b) =>
                b.id === id
                  ? {
                      ...b,
                      dueDate: payload.due_date as string,
                      isPaid: Boolean(payload.is_paid),
                      lastPaidDate:
                        typeof payload.last_paid_date === 'string'
                          ? payload.last_paid_date
                          : b.lastPaidDate,
                      lastPaidInstallmentKey:
                        typeof payload.last_paid_installment_key === 'string'
                          ? payload.last_paid_installment_key
                          : b.lastPaidInstallmentKey,
                      anchorDayOfMonth:
                        typeof payload.anchor_day_of_month === 'number'
                          ? payload.anchor_day_of_month
                          : b.anchorDayOfMonth,
                      linkedExpenseId:
                        typeof payload.linked_expense_id === 'string'
                          ? payload.linked_expense_id
                          : b.linkedExpenseId,
                      paymentHistory: Array.isArray(payload.payment_history)
                        ? (payload.payment_history as BillReminder['paymentHistory'])
                        : b.paymentHistory,
                      updatedAt:
                        typeof payload.updated_at === 'string' ? payload.updated_at : b.updatedAt,
                      syncStatus: 'synced',
                    }
                  : b,
              ),
            }));
          };

          if (payload.status === 'already_paid_today') {
            applyAuthoritativeBill();
            await refreshCloudData();
            return {
              ok: false,
              conflict: true,
              error: 'Already paid today. Next installment was not charged again.',
            };
          }
          if (payload.status === 'already_paid') {
            applyAuthoritativeBill();
            await refreshCloudData();
            return {
              ok: false,
              conflict: true,
              error: 'This installment was already paid (duplicate prevented).',
            };
          }
          if (payload.status === 'not_found') {
            await refreshCloudData();
            return { ok: false, error: 'Bill reminder no longer exists.' };
          }
          if (payload.status === 'paid') {
            applyAuthoritativeBill();
            await refreshCloudData();
            return {
              ok: true,
              createdId:
                typeof payload.expense_id === 'string' ? payload.expense_id : undefined,
            };
          }
        }

        if (rpcRes.error) {
          if (isMissingRpcError(rpcRes.error.message)) {
            return {
              ok: false,
              error:
                'Payment left pending: apply migration 0009 on Supabase to safely prevent duplicate expenses.',
            };
          }
          if (isNetworkLikelyError(rpcRes.error.message)) {
            return queuePendingAtomicPayment(rpcRes.error.message);
          }
          return { ok: false, error: rpcRes.error.message };
        }

        return {
          ok: false,
          error: 'Payment could not be confirmed safely. Please refresh and try again.',
        };
      }

      // 2. Guest Mode (single-device local storage):
      //    If linked expense save fails, leave the bill unpaid and unchanged.
      let expenseId: string | null = target.linkedExpenseId ?? null;
      const existingExpForInstallment = dataRef.current.expenses.find(
        (e) => e.clientMutationId === expenseMutationId,
      );

      if (createExpense && !existingExpForInstallment) {
        const expRes = await addExpense({
          description: `${target.title} (${target.category})`,
          amount: target.amount,
          category: mappedCat,
          memberLabel,
          date: today,
          visibility: 'private',
          isRecurring: false,
          paymentMethod: pm,
          transactionType: 'expense',
          entrySource: 'recurring',
          notes: `Bill paid from reminder #${target.id} [${installmentKey}]`,
          clientMutationId: expenseMutationId,
        });
        if (!expRes.ok) {
          return {
            ok: false,
            error: expRes.error || 'Could not record bill expense, so reminder remains unpaid.',
          };
        }
        if (expRes.createdId) {
          expenseId = expRes.createdId;
        }
      } else if (existingExpForInstallment) {
        expenseId = existingExpForInstallment.id;
      }

      commitState((prev) => ({
        ...prev,
        billReminders: prev.billReminders.map((b) =>
          b.id === id
            ? applyLocalBillPayment(b, {
                paidDate: today,
                expenseId,
                paymentRecId,
                syncStatus: 'saved_device',
              })
            : b,
        ),
      }));

      return { ok: true, savedLocalOnly: true, createdId: expenseId ?? undefined };
    } finally {
      payingBillIdsRef.current.delete(id);
      setPayingBillIds(Array.from(payingBillIdsRef.current));
    }
  };

  const deleteBillReminder = async (id: string): Promise<MutationResult> => {
    const prevSnapshot = dataRef.current.billReminders;
    commitState((prev) => ({
      ...prev,
      billReminders: prev.billReminders.filter((b) => b.id !== id),
    }));
    if (!user || !supabase) return { ok: true, savedLocalOnly: true };
    const { error } = await supabase
      .from('bill_reminders')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      if (isMissingTableError(error.message)) {
        return { ok: true, savedLocalOnly: true };
      }
      if (isNetworkLikelyError(error.message)) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'bill_reminders',
          op: 'delete',
          targetId: id,
          clientMutationId: uid(),
          createdAt: new Date().toISOString(),
          attempts: 1,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, savedOffline: true };
      }
      commitState((prev) => ({ ...prev, billReminders: prevSnapshot }));
      return { ok: false, error: error.message };
    }
    return { ok: true };
  };

  // Bill History & Duplicate Detection
  const findDuplicateBill = useCallback(
    (storeName: string, billDate: string, totalAmount: number): BillHistoryEntry | null => {
      const cleanStore = storeName.trim().toLowerCase();
      const targetPaise = toPaise(totalAmount);
      return (
        dataRef.current.billHistory.find(
          (b) =>
            b.storeName.trim().toLowerCase() === cleanStore &&
            b.billDate === billDate &&
            toPaise(b.totalAmount) === targetPaise,
        ) ?? null
      );
    },
    [],
  );

  const addBillHistoryRecord = async (
    record: Omit<BillHistoryEntry, 'id' | 'createdAt'>,
  ): Promise<MutationResult> => {
    const entry: BillHistoryEntry = {
      ...record,
      id: uid(),
      createdAt: new Date().toISOString(),
    };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, billHistory: [entry, ...prev.billHistory] }),
      rollback: (prev) => ({
        ...prev,
        billHistory: prev.billHistory.filter((b) => b.id !== entry.id),
      }),
      cloudWork: async () => {
        const base = {
          user_id: user!.id,
          expense_id: entry.expenseId ?? null,
          store_name: entry.storeName,
          bill_date: entry.billDate,
          total_amount: entry.totalAmount,
          extracted_items: entry.items,
        };
        let res = await supabase!
          .from('bill_records')
          .insert({
            ...base,
            gst_amount: entry.gstAmount ?? 0,
            discount_amount: entry.discountAmount ?? 0,
            bill_hash: entry.billHash,
          })
          .select()
          .single();
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!.from('bill_records').insert(base).select().single();
        }
        if (res.error) throw new Error(res.error.message);
        if (res.data?.id) {
          commitState((prev) => ({
            ...prev,
            billHistory: prev.billHistory.map((b) =>
              b.id === entry.id ? { ...b, id: res.data.id } : b,
            ),
          }));
          return res.data.id as string;
        }
      },
      retryFn: () => addBillHistoryRecord(record),
    });
  };

  const createShoppingList = async (
    name: string,
    isShared: boolean,
    cloneFromListId?: string,
  ): Promise<MutationResult> => {
    const newList: ShoppingList = {
      id: uid(),
      name: name.trim() || 'New List',
      isShared,
      familyId: isShared ? (dataRef.current.familyGroup?.id ?? null) : null,
      createdAt: todayIso(),
    };

    const clonedItems: ShoppingItem[] = cloneFromListId
      ? dataRef.current.shoppingItems
          .filter((it) => it.listId === cloneFromListId)
          .map((it) => ({ ...it, id: uid(), listId: newList.id, purchased: false }))
      : [];

    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        shoppingLists: [...prev.shoppingLists, newList],
        shoppingItems: [...prev.shoppingItems, ...clonedItems],
      }),
      rollback: (prev, snap) => ({
        ...prev,
        shoppingLists: snap.shoppingLists,
        shoppingItems: snap.shoppingItems,
      }),
      cloudWork: async () => {
        const token = scopeGuardRef.current.capture();
        const { data: row, error } = await supabase!
          .from('shopping_lists')
          .insert({
            user_id: user!.id,
            name: newList.name,
            is_shared: isShared,
            family_id: newList.familyId,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to create shopping list');
        const realId = row.id;
        if (clonedItems.length > 0) {
          const { error: cloneErr } = await supabase!.from('shopping_items').insert(
            clonedItems.map((it) => ({
              list_id: realId,
              user_id: user!.id,
              name: it.name,
              quantity: it.quantity,
              unit: it.unit,
              preferred_brand: it.preferredBrand ?? null,
              is_custom: it.isCustom,
              purchased: false,
              local_shop_price: it.localShopPrice ?? null,
            })),
          );
          if (cloneErr) throw new Error(cloneErr.message);
        }
        const fresh = await loadSupabaseState(user!.id, user!.email ?? '');
        if (!scopeGuardRef.current.isCurrent(token)) return;
        verifiedAccountIdRef.current = user!.id;
        dataRef.current = fresh;
        setData(fresh);
      },
      retryFn: () => createShoppingList(name, isShared, cloneFromListId),
    });
  };

  const toggleShoppingListShare = async (
    listId: string,
    isShared: boolean,
  ): Promise<MutationResult> => {
    const familyId = isShared ? (dataRef.current.familyGroup?.id ?? null) : null;
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        shoppingLists: prev.shoppingLists.map((l) =>
          l.id === listId ? { ...l, isShared, familyId } : l,
        ),
      }),
      rollback: (prev, snap) => ({ ...prev, shoppingLists: snap.shoppingLists }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('shopping_lists')
          .update({ is_shared: isShared, family_id: familyId })
          .eq('id', listId)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to update list share');
      },
      retryFn: () => toggleShoppingListShare(listId, isShared),
    });
  };

  const deleteShoppingList = async (listId: string): Promise<MutationResult> => {
    if (dataRef.current.shoppingLists.length <= 1) {
      pushToast('Keep at least one shopping list.', 'info');
      return { ok: false, error: 'Cannot delete the only shopping list.' };
    }
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        shoppingLists: prev.shoppingLists.filter((l) => l.id !== listId),
        shoppingItems: prev.shoppingItems.filter((it) => it.listId !== listId),
      }),
      rollback: (prev, snap) => ({
        ...prev,
        shoppingLists: snap.shoppingLists,
        shoppingItems: snap.shoppingItems,
      }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('shopping_lists')
          .delete()
          .eq('id', listId)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete shopping list');
      },
      retryFn: () => deleteShoppingList(listId),
    });
  };

  const addShoppingItem = async (item: Omit<ShoppingItem, 'id'>): Promise<MutationResult> => {
    const entry: ShoppingItem = { ...item, id: uid() };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, shoppingItems: [...prev.shoppingItems, entry] }),
      rollback: (prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.filter((it) => it.id !== entry.id),
      }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('shopping_items')
          .insert({
            list_id: entry.listId,
            user_id: user!.id,
            name: entry.name,
            quantity: entry.quantity,
            unit: entry.unit,
            preferred_brand: entry.preferredBrand ?? null,
            is_custom: entry.isCustom,
            purchased: entry.purchased,
            local_shop_price: entry.localShopPrice ?? null,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to save grocery item');
        commitState((prev) => ({
          ...prev,
          shoppingItems: prev.shoppingItems.map((it) =>
            it.id === entry.id ? { ...it, id: row.id } : it,
          ),
        }));
      },
      retryFn: () => addShoppingItem(item),
    });
  };

  const toggleItemPurchased = async (id: string): Promise<MutationResult> => {
    const current = dataRef.current.shoppingItems.find((it) => it.id === id);
    if (!current) return { ok: false, error: 'Item not found' };
    const nextPurchased = !current.purchased;
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.map((it) =>
          it.id === id ? { ...it, purchased: nextPurchased } : it,
        ),
      }),
      rollback: (prev, snap) => ({ ...prev, shoppingItems: snap.shoppingItems }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('shopping_items')
          .update({ purchased: nextPurchased })
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to update item');
      },
      retryFn: () => toggleItemPurchased(id),
    });
  };

  const updateItemLocalPrice = async (
    id: string,
    localShopPrice: number | null,
  ): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.map((it) =>
          it.id === id ? { ...it, localShopPrice } : it,
        ),
      }),
      rollback: (prev, snap) => ({ ...prev, shoppingItems: snap.shoppingItems }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('shopping_items')
          .update({ local_shop_price: localShopPrice })
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to update local price');
      },
      retryFn: () => updateItemLocalPrice(id, localShopPrice),
    });

  const deleteShoppingItem = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.filter((it) => it.id !== id),
        priceQuotes: prev.priceQuotes.filter((q) => q.itemId !== id),
      }),
      rollback: (prev, snap) => ({
        ...prev,
        shoppingItems: snap.shoppingItems,
        priceQuotes: snap.priceQuotes,
      }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('shopping_items')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete item');
      },
      retryFn: () => deleteShoppingItem(id),
    });

  const upsertStoreConfig = async (config: StoreConfigItem): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => {
        const exists = prev.storeConfigs.some((c) => c.store === config.store);
        const nextConfigs = exists
          ? prev.storeConfigs.map((c) => (c.store === config.store ? config : c))
          : [...prev.storeConfigs, config];
        return { ...prev, storeConfigs: nextConfigs };
      },
      rollback: (prev, snap) => ({ ...prev, storeConfigs: snap.storeConfigs }),
      cloudWork: async () => {
        const base = {
          user_id: user!.id,
          store_name: config.store,
          delivery_fee: config.deliveryFee,
          platform_fee: config.platformFee,
          min_order_amount: config.minOrderAmount,
          free_delivery_above: config.freeDeliveryAbove,
          discount_amount: config.discountAmount,
          updated_at: new Date().toISOString(),
        };
        const full = {
          ...base,
          handling_fee: config.handlingFee ?? 0,
          coupon_code: config.couponCode ?? null,
          coupon_min_order: config.couponMinOrder ?? null,
          coupon_percent: config.couponPercent ?? null,
          coupon_max_discount: config.couponMaxDiscount ?? null,
          membership_free_delivery: Boolean(config.membershipFreeDelivery),
          membership_note: config.membershipNote ?? null,
        };
        const { error } = await supabase!
          .from('store_configs')
          .upsert(full, { onConflict: 'user_id,store_name' });
        if (error) {
          if (isMissingSchemaColumnError(error.message)) {
            const { error: fbErr } = await supabase!
              .from('store_configs')
              .upsert(base, { onConflict: 'user_id,store_name' });
            if (fbErr) throw new Error(fbErr.message);
            return;
          }
          throw new Error(error.message);
        }
      },
      retryFn: () => upsertStoreConfig(config),
    });

  const upsertPriceQuote = async (
    quote: Omit<PriceQuoteItem, 'id' | 'checkedAt'>,
    itemNameForHistory?: string,
  ): Promise<MutationResult> => {
    const nowIso = new Date().toISOString();
    const entry: PriceQuoteItem = {
      ...quote,
      id: uid(),
      checkedAt: nowIso,
    };
    const itemName =
      itemNameForHistory ||
      dataRef.current.shoppingItems.find((it) => it.id === quote.itemId)?.name ||
      'Grocery Item';

    const histEntry = {
      id: uid(),
      itemName,
      store: quote.store,
      price: quote.price,
      packQuantity: quote.packQuantity,
      packUnit: quote.packUnit,
      dataSource: quote.dataSource,
      checkedAt: nowIso,
    };

    return runCloudOp({
      optimistic: (prev) => {
        const filtered = prev.priceQuotes.filter(
          (q) => !(q.itemId === quote.itemId && q.store === quote.store),
        );
        return {
          ...prev,
          priceQuotes: [entry, ...filtered],
          priceHistory: [histEntry, ...prev.priceHistory].slice(0, 120),
        };
      },
      rollback: (prev, snap) => ({
        ...prev,
        priceQuotes: snap.priceQuotes,
        priceHistory: snap.priceHistory,
      }),
      cloudWork: async () => {
        const { error: delErr } = await supabase!
          .from('price_quotes')
          .delete()
          .eq('user_id', user!.id)
          .eq('item_id', quote.itemId)
          .eq('store_name', quote.store);
        if (delErr) throw new Error(delErr.message);

        const base = {
          user_id: user!.id,
          item_id: entry.itemId,
          store_name: entry.store,
          price: entry.price,
          pack_quantity: entry.packQuantity,
          pack_unit: entry.packUnit,
          discount_amount: entry.discountAmount,
          in_stock: entry.inStock,
          pin_code: entry.pinCode ?? null,
          data_source: entry.dataSource,
          is_verified_live: entry.isVerifiedLive,
        };
        let res = await supabase!
          .from('price_quotes')
          .insert({ ...base, pricing_mode: entry.pricingMode ?? 'pack' })
          .select()
          .single();
        if (res.error && isMissingSchemaColumnError(res.error.message)) {
          res = await supabase!.from('price_quotes').insert(base).select().single();
        }
        if (res.error || !res.data) throw new Error(res.error?.message || 'Failed to save quote');
        // Persist durable price history if migration 0008 table exists
        void supabase!
          .from('product_price_history')
          .insert({
            user_id: user!.id,
            item_name: itemName,
            store_name: quote.store,
            price: quote.price,
            pack_quantity: quote.packQuantity,
            pack_unit: quote.packUnit,
            data_source: quote.dataSource,
            client_mutation_id: `ph-${histEntry.id}`,
            checked_at: nowIso,
          })
          .then(() => undefined, () => undefined);
        commitState((prev) => ({
          ...prev,
          priceQuotes: prev.priceQuotes.map((q) =>
            q.id === entry.id ? { ...q, id: res.data.id } : q,
          ),
        }));
      },
      retryFn: () => upsertPriceQuote(quote, itemNameForHistory),
    });
  };

  const deletePriceQuote = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        priceQuotes: prev.priceQuotes.filter((q) => q.id !== id),
      }),
      rollback: (prev, snap) => ({ ...prev, priceQuotes: snap.priceQuotes }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('price_quotes')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete quote');
      },
      retryFn: () => deletePriceQuote(id),
    });

  const saveBasketComparison = async (
    comp: Omit<SavedBasketComparison, 'id' | 'createdAt'>,
  ): Promise<MutationResult> => {
    const entry: SavedBasketComparison = {
      ...comp,
      id: uid(),
      createdAt: new Date().toISOString(),
    };
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        savedComparisons: [entry, ...prev.savedComparisons],
      }),
      rollback: (prev) => ({
        ...prev,
        savedComparisons: prev.savedComparisons.filter((c) => c.id !== entry.id),
      }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('saved_basket_comparisons')
          .insert({
            user_id: user!.id,
            name: entry.name,
            recommended_label: entry.recommendedLabel,
            total_payable: entry.totalPayable,
            best_single_store_label: entry.bestSingleStoreLabel,
            best_single_store_total: entry.bestSingleStoreTotal,
            estimated_savings_vs_best_single: entry.estimatedSavingsVsBestSingle,
            item_count: entry.itemCount,
            stores_summary: entry.storesSummary,
          })
          .select('id')
          .single();
        if (error) {
          if (isMissingTableError(error.message)) {
            setOfflineSyncState('device_only');
            pushToast('Comparison saved on this device only (run migration 0005 to sync).', 'info');
            return;
          }
          throw new Error(error.message);
        }
        if (row?.id) {
          commitState((prev) => ({
            ...prev,
            savedComparisons: prev.savedComparisons.map((c) =>
              c.id === entry.id ? { ...c, id: row.id } : c,
            ),
          }));
          return row.id as string;
        }
      },
      retryFn: () => saveBasketComparison(comp),
    });
  };

  const deleteSavedComparison = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        savedComparisons: prev.savedComparisons.filter((c) => c.id !== id),
      }),
      rollback: (prev, snap) => ({ ...prev, savedComparisons: snap.savedComparisons }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('saved_basket_comparisons')
          .delete()
          .eq('id', id)
          .select('id');
        if (error) {
          if (isMissingTableError(error.message)) {
            setOfflineSyncState('device_only');
            return;
          }
          throw new Error(error.message);
        }
        if (!rows?.length && isValidUuid(id)) {
          throw new Error('Could not delete comparison from cloud.');
        }
      },
      retryFn: () => deleteSavedComparison(id),
    });

  const addWishlistItem = async (
    item: Omit<WishlistItem, 'id' | 'priceHistory' | 'lastCheckedAt'>,
  ): Promise<MutationResult> => {
    const now = new Date().toISOString();
    const entry: WishlistItem = {
      ...item,
      id: uid(),
      priceHistory: [{ price: item.currentPrice, date: todayIso(), source: item.dataSource }],
      lastCheckedAt: now,
    };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, wishlist: [entry, ...prev.wishlist] }),
      rollback: (prev) => ({ ...prev, wishlist: prev.wishlist.filter((w) => w.id !== entry.id) }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('wishlist_items')
          .insert({
            user_id: user!.id,
            name: entry.name,
            store_name: entry.storeName ?? null,
            product_url: entry.productUrl ?? null,
            target_price: entry.targetPrice,
            current_price: entry.currentPrice,
            price_history: entry.priceHistory,
            notify_channel: entry.notifyChannel,
            is_paused: entry.isPaused,
            data_source: entry.dataSource,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to add wishlist item');
        commitState((prev) => ({
          ...prev,
          wishlist: prev.wishlist.map((w) => (w.id === entry.id ? { ...w, id: row.id } : w)),
        }));
      },
      retryFn: () => addWishlistItem(item),
    });
  };

  const updateWishlistPrice = async (
    id: string,
    newPrice: number,
    source = 'Manual price update',
  ): Promise<MutationResult> => {
    const target = dataRef.current.wishlist.find((w) => w.id === id);
    if (!target) return { ok: false, error: 'Wishlist item not found' };
    const nextHistory = [
      ...target.priceHistory,
      { price: newPrice, date: todayIso(), source },
    ];
    const now = new Date().toISOString();
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        wishlist: prev.wishlist.map((w) =>
          w.id === id
            ? { ...w, currentPrice: newPrice, priceHistory: nextHistory, lastCheckedAt: now }
            : w,
        ),
      }),
      rollback: (prev, snap) => ({ ...prev, wishlist: snap.wishlist }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('wishlist_items')
          .update({ current_price: newPrice, price_history: nextHistory, last_checked_at: now })
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to update wishlist price');
      },
      retryFn: () => updateWishlistPrice(id, newPrice, source),
    });
  };

  const toggleWishlistPause = async (id: string): Promise<MutationResult> => {
    const target = dataRef.current.wishlist.find((w) => w.id === id);
    if (!target) return { ok: false, error: 'Wishlist item not found' };
    const nextPaused = !target.isPaused;
    return runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        wishlist: prev.wishlist.map((w) => (w.id === id ? { ...w, isPaused: nextPaused } : w)),
      }),
      rollback: (prev, snap) => ({ ...prev, wishlist: snap.wishlist }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('wishlist_items')
          .update({ is_paused: nextPaused })
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to toggle alert');
      },
      retryFn: () => toggleWishlistPause(id),
    });
  };

  const deleteWishlistItem = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({ ...prev, wishlist: prev.wishlist.filter((w) => w.id !== id) }),
      rollback: (prev, snap) => ({ ...prev, wishlist: snap.wishlist }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('wishlist_items')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete wishlist item');
      },
      retryFn: () => deleteWishlistItem(id),
    });

  const addRechargePlan = async (
    plan: Omit<RechargePlan, 'id' | 'lastVerified'>,
  ): Promise<MutationResult> => {
    const entry: RechargePlan = {
      ...plan,
      id: uid(),
      lastVerified: todayIso(),
      isUserPlan: true,
    };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, rechargePlans: [entry, ...prev.rechargePlans] }),
      rollback: (prev) => ({
        ...prev,
        rechargePlans: prev.rechargePlans.filter((p) => p.id !== entry.id),
      }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('recharge_plans')
          .insert({
            user_id: user!.id,
            operator: entry.operator,
            price: entry.price,
            validity_days: entry.validityDays,
            daily_data: entry.dailyData,
            total_data: entry.totalData,
            calling_benefits: entry.callingBenefits,
            sms_benefits: entry.smsBenefits,
            official_url: entry.officialUrl ?? null,
            data_source: entry.dataSource,
            last_verified: entry.lastVerified,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to add recharge plan');
        commitState((prev) => ({
          ...prev,
          rechargePlans: prev.rechargePlans.map((p) =>
            p.id === entry.id ? { ...p, id: row.id } : p,
          ),
        }));
      },
      retryFn: () => addRechargePlan(plan),
    });
  };

  const deleteRechargePlan = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({
        ...prev,
        rechargePlans: prev.rechargePlans.filter((p) => p.id !== id),
      }),
      rollback: (prev, snap) => ({ ...prev, rechargePlans: snap.rechargePlans }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('recharge_plans')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete recharge plan');
      },
      retryFn: () => deleteRechargePlan(id),
    });

  const addOffer = async (
    offer: Omit<OfferEntry, 'id' | 'lastVerifiedDate'>,
  ): Promise<MutationResult> => {
    const entry: OfferEntry = {
      ...offer,
      id: uid(),
      lastVerifiedDate: todayIso(),
    };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, offers: [entry, ...prev.offers] }),
      rollback: (prev) => ({ ...prev, offers: prev.offers.filter((o) => o.id !== entry.id) }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('offers')
          .insert({
            user_id: user!.id,
            title: entry.title,
            category: entry.category,
            merchant: entry.merchant,
            coupon_code: entry.couponCode ?? null,
            description: entry.description ?? null,
            terms: entry.terms ?? null,
            source_url: entry.sourceUrl ?? null,
            expiry_date: entry.expiryDate ?? null,
            last_verified_date: entry.lastVerifiedDate,
            is_sponsored: entry.isSponsored,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to save offer');
        commitState((prev) => ({
          ...prev,
          offers: prev.offers.map((o) => (o.id === entry.id ? { ...o, id: row.id } : o)),
        }));
      },
      retryFn: () => addOffer(offer),
    });
  };

  const deleteOffer = async (id: string): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({ ...prev, offers: prev.offers.filter((o) => o.id !== id) }),
      rollback: (prev, snap) => ({ ...prev, offers: snap.offers }),
      cloudWork: async () => {
        const { data: rows, error } = await supabase!
          .from('offers')
          .delete()
          .eq('id', id)
          .select('id');
        if (error || !rows?.length) throw new Error(error?.message || 'Failed to delete offer');
      },
      retryFn: () => deleteOffer(id),
    });

  const addLocalFamilyMember = (name: string) => {
    const clean = name.trim();
    if (!clean || dataRef.current.localFamilyLabels.includes(clean)) return;
    commitState((prev) => ({
      ...prev,
      localFamilyLabels: [...prev.localFamilyLabels, clean],
    }));
  };

  const createFamilyGroup = async (name: string, sharedMonthlyBudget: number) => {
    if (!user || !supabase) {
      pushToast('Sign in with a cloud account to create a multi-user family group.', 'info');
      return;
    }
    const token = scopeGuardRef.current.capture();
    const { data: row, error } = await supabase
      .from('family_groups')
      .insert({ name: name.trim(), owner_id: user.id, shared_monthly_budget: sharedMonthlyBudget })
      .select()
      .single();
    if (!scopeGuardRef.current.isCurrent(token)) return;
    if (error) {
      pushToast(error.message, 'error');
      return;
    }
    if (row) {
      const fresh = await loadSupabaseState(user.id, user.email ?? '');
      if (!scopeGuardRef.current.isCurrent(token)) return;
      verifiedAccountIdRef.current = user.id;
      dataRef.current = fresh;
      setData(fresh);
      pushToast('Family group created!', 'success');
    }
  };

  const updateFamilyBudget = async (sharedMonthlyBudget: number) => {
    if (!dataRef.current.familyGroup) return;
    if (user && supabase) {
      const token = scopeGuardRef.current.capture();
      const { error } = await supabase
        .from('family_groups')
        .update({ shared_monthly_budget: sharedMonthlyBudget })
        .eq('id', dataRef.current.familyGroup.id);
      if (!scopeGuardRef.current.isCurrent(token)) return;
      if (error) {
        pushToast(error.message, 'error');
        return;
      }
      commitState((prev) =>
        prev.familyGroup
          ? { ...prev, familyGroup: { ...prev.familyGroup, sharedMonthlyBudget } }
          : prev,
      );
      pushToast('Shared household budget updated.', 'success');
    }
  };

  const createFamilyInvite = async (
    invitedEmail?: string,
    role: 'admin' | 'member' | 'restricted' = 'member',
  ): Promise<string> => {
    if (!user || !supabase || !dataRef.current.familyGroup) {
      throw new Error('Create a family group while signed in first.');
    }
    const token = scopeGuardRef.current.capture();
    const code = `PB-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const { error } = await supabase.from('family_invites').insert({
      family_id: dataRef.current.familyGroup.id,
      invited_email: invitedEmail?.trim() || null,
      invite_code: code,
      role,
      created_by: user.id,
    });
    if (error) throw error;
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
    if (!scopeGuardRef.current.isCurrent(token)) return code;
    verifiedAccountIdRef.current = user.id;
    dataRef.current = fresh;
    setData(fresh);
    return code;
  };

  const acceptFamilyInvite = async (inviteCode: string) => {
    if (!user || !supabase) throw new Error('Sign in required to accept a family invite.');
    const token = scopeGuardRef.current.capture();
    const { error } = await supabase.rpc('accept_family_invite', {
      invite_code_input: inviteCode.trim().toUpperCase(),
    });
    if (error) throw error;
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
    if (!scopeGuardRef.current.isCurrent(token)) return;
    verifiedAccountIdRef.current = user.id;
    dataRef.current = fresh;
    setData(fresh);
    pushToast('Joined family group successfully!', 'success');
  };

  const updateFamilyMemberRole = async (
    memberId: string,
    role: FamilyRole,
    allowanceLimit?: number | null,
  ) => {
    if (!user || !supabase) return;
    const token = scopeGuardRef.current.capture();
    const { error } = await supabase
      .from('family_members')
      .update({
        role,
        ...(allowanceLimit !== undefined ? { allowance_limit: allowanceLimit } : {}),
      })
      .eq('id', memberId);
    if (!scopeGuardRef.current.isCurrent(token)) return;
    if (error) {
      pushToast(error.message, 'error');
      return;
    }
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
    if (!scopeGuardRef.current.isCurrent(token)) return;
    verifiedAccountIdRef.current = user.id;
    dataRef.current = fresh;
    setData(fresh);
    pushToast('Member permissions updated.', 'success');
  };

  const removeFamilyMember = async (memberId: string) => {
    if (!user || !supabase) return;
    const token = scopeGuardRef.current.capture();
    const { error } = await supabase.from('family_members').delete().eq('id', memberId);
    if (!scopeGuardRef.current.isCurrent(token)) return;
    if (error) {
      pushToast(error.message, 'error');
      return;
    }
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
    if (!scopeGuardRef.current.isCurrent(token)) return;
    verifiedAccountIdRef.current = user.id;
    dataRef.current = fresh;
    setData(fresh);
  };

  const uploadBillImagePrivately = async (file: File): Promise<string | null> => {
    if (!user || !supabase) {
      return `local-session://${file.name}`;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${user.id}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from('bill-uploads').upload(storagePath, file, {
      upsert: false,
      contentType: file.type,
    });
    if (error) {
      pushToast(`Bill image upload failed: ${error.message}`, 'error');
      return null;
    }
    return storagePath;
  };

  const exportAllPersonalData = async () => {
    const scope: 'server_synced' | 'device_local' = user ? 'server_synced' : 'device_local';
    const sanitized = buildSanitizedBackupPayload(dataRef.current, scope);
    const payload = {
      ...sanitized,
      app: 'PaisaBachao V3.0',
      mode: user ? 'supabase-account' : 'guest-local',
    };
    const fileName = `paisabachao-export-${todayIso()}.json`;
    const result = await exportTextFile({
      fileName,
      content: JSON.stringify(payload, null, 2),
      mimeType: 'application/json',
      action: 'save',
    });
    if (result.ok) {
      pushToast('Personal data exported as JSON (secrets stripped).', 'success');
    } else if (!result.cancelled) {
      pushToast(result.error || 'Could not export JSON data.', 'error');
    }
  };

  const restoreCloudMerge = useCallback(
    async (incoming: AppDataState): Promise<CloudRestoreResult> => {
      // Always download an automatic pre-restore safety copy before modifying any data
      try {
        const safetyPayload = buildSanitizedBackupPayload(
          dataRef.current,
          user ? 'server_synced' : 'device_local',
        );
        downloadTextFile(
          `PaisaBachao_PRE_RESTORE_SAFETY_${Date.now()}.json`,
          JSON.stringify(safetyPayload, null, 2),
          'application/json',
        );
      } catch {
        // Keep going; original backup remains untouched
      }

      if (!user || !supabase) {
        const merged = {
          ...mergeBackupIntoState(dataRef.current, incoming),
          profile: { ...dataRef.current.profile, id: 'guest' },
        };
        dataRef.current = merged;
        setData(merged);
        persistLocalExtras(merged);
        return {
          status: 'verified',
          verifiedCounts: {
            categories: 0,
            accounts: (incoming.accounts ?? []).length,
            udharEntries: (incoming.udharEntries ?? []).length,
            recurringRules: (incoming.recurringRules ?? []).length,
            incomes: incoming.incomes.length,
            expenses: incoming.expenses.length,
            goals: incoming.goals.length,
            billReminders: incoming.billReminders.length,
            billHistory: incoming.billHistory.length,
            shoppingLists: incoming.shoppingLists.length,
            shoppingItems: incoming.shoppingItems.length,
            storeConfigs: 0,
            priceQuotes: incoming.priceQuotes.length,
            savedComparisons: incoming.savedComparisons.length,
            wishlist: incoming.wishlist.length,
            rechargePlans: incoming.rechargePlans.length,
            offers: incoming.offers.length,
          },
          totalVerified: incoming.expenses.length + incoming.incomes.length,
          failedCount: 0,
          missingTables: [],
          udharConflicts: [],
          errors: [],
          message: 'Guest backup merged locally on this device. Pre-restore safety copy downloaded.',
        };
      }

      const token = scopeGuardRef.current.capture();
      const sb = supabase;
      const adapter: CloudRestoreDbAdapter = {
        selectRows: async (table: CloudRestoreTable, ownerId: string) => {
          const { data: rows, error } = await sb.from(table).select('*').eq('user_id', ownerId);
          return {
            data: (rows as Array<Record<string, unknown>> | null) ?? null,
            error: error ? { message: error.message, code: error.code } : null,
          };
        },
        insertRow: async (table: CloudRestoreTable, payload: Record<string, unknown>) => {
          const { data: row, error } = await sb.from(table).insert(payload).select().single();
          return {
            data: (row as Record<string, unknown> | null) ?? null,
            error: error ? { message: error.message, code: error.code } : null,
          };
        },
        upsertRow: async (table: CloudRestoreTable, payload: Record<string, unknown>, onConflict: string) => {
          const { data: row, error } = await sb
            .from(table)
            .upsert(payload, { onConflict })
            .select()
            .single();
          return {
            data: (row as Record<string, unknown> | null) ?? null,
            error: error ? { message: error.message, code: error.code } : null,
          };
        },
        restoreUdharBundle: async (rpcParams: Record<string, unknown>) => {
          const { data: rpcData, error } = await sb.rpc(
            'restore_udhar_entry_with_movements_atomic',
            rpcParams,
          );
          return {
            data: (rpcData as Record<string, unknown> | null) ?? null,
            error: error ? { message: error.message, code: error.code } : null,
          };
        },
      };

      const result = await executeCloudMergeRestore({
        userId: user.id,
        incoming,
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        adapter,
        isStillCurrent: () => scopeGuardRef.current.isCurrent(token),
      });

      if (!scopeGuardRef.current.isCurrent(token)) {
        return result;
      }

      if (result.totalVerified > 0 || result.status === 'verified' || result.status === 'needs_review') {
        await refreshCloudData();
      }
      if (result.status === 'verified') {
        pushToast(result.message, 'success');
      } else if (result.status === 'needs_review' || result.status === 'offline') {
        pushToast(result.message, 'info');
      } else {
        pushToast(result.message, 'error');
      }
      return result;
    },
    [persistLocalExtras, pushToast, refreshCloudData, user],
  );

  const restoreFromBackupJson = async (jsonText: string): Promise<CloudRestoreResult> => {
    const activeScope = user?.id ?? 'guest';
    const { state } = parseBackupJsonToState(jsonText, activeScope);
    return restoreCloudMerge(state);
  };

  const syncThemeFromLocal = useCallback(
    (ev: Event) => {
      const mode = (ev as CustomEvent<'light' | 'dark' | 'system'>).detail;
      if (!user || !supabase || (mode !== 'light' && mode !== 'dark' && mode !== 'system')) return;
      if (dataRef.current.profile.themeMode === mode) return;
      void updateProfile({ themeMode: mode });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user],
  );

  useEffect(() => {
    window.addEventListener('paisabachao-local-theme-changed', syncThemeFromLocal);
    return () => window.removeEventListener('paisabachao-local-theme-changed', syncThemeFromLocal);
  }, [syncThemeFromLocal]);

  const runV4TableOp = useCallback(
    async (params: {
      table: 'finance_accounts' | 'udhar_entries' | 'recurring_rules';
      op: 'upsert' | 'delete';
      targetId: string;
      clientMutationId: string;
      payload?: Record<string, unknown>;
      fallbackStateFn: (status: 'synced' | 'pending' | 'saved_device') => void;
      rollbackFn: () => void;
    }): Promise<MutationResult> => {
      if (!user || !supabase) {
        params.fallbackStateFn('saved_device');
        return { ok: true, createdId: params.targetId, savedLocalOnly: true };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: params.table,
          op: params.op,
          targetId: params.targetId,
          clientMutationId: params.clientMutationId,
          payload: params.payload,
          createdAt: new Date().toISOString(),
          attempts: 0,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        params.fallbackStateFn('pending');
        return { ok: true, createdId: params.targetId, savedOffline: true };
      }

      try {
        if (params.op === 'delete') {
          if (!isValidUuid(params.targetId)) {
            return { ok: true };
          }
          const { error } = await supabase
            .from(params.table)
            .delete()
            .eq('id', params.targetId)
            .eq('user_id', user.id);
          if (error) {
            if (isMissingTableError(error.message)) {
              setOfflineSyncState('device_only');
              return { ok: true, savedLocalOnly: true, error: `Migration missing for ${params.table}.` };
            }
            if (isNetworkLikelyError(error.message)) {
              enqueueV4Outbox(user.id, {
                id: uid(),
                table: params.table,
                op: 'delete',
                targetId: params.targetId,
                clientMutationId: params.clientMutationId,
                createdAt: new Date().toISOString(),
                attempts: 1,
                lastError: error.message,
              });
              setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
              setOfflineSyncState('waiting_internet');
              return { ok: true, savedOffline: true };
            }
            params.rollbackFn();
            setOfflineSyncState('sync_failed');
            pushToast(`Delete failed (${params.table}): ${error.message}`, 'error');
            return { ok: false, error: error.message };
          }
          return { ok: true };
        }

        const fullPayload = { ...(params.payload ?? {}), user_id: user.id };
        let { error } = await supabase
          .from(params.table)
          .upsert(fullPayload, { onConflict: 'id' });
        if (error && isMissingSchemaColumnError(error.message)) {
          const stripped = { ...fullPayload };
          delete (stripped as Record<string, unknown>).client_mutation_id;
          ({ error } = await supabase.from(params.table).upsert(stripped, { onConflict: 'id' }));
        }
        if (error) {
          if (isMissingTableError(error.message)) {
            params.fallbackStateFn('saved_device');
            setOfflineSyncState('device_only');
            pushToast(
              `Saved on this device only — run Supabase migration 0006 to sync ${params.table}.`,
              'info',
            );
            return {
              ok: true,
              createdId: params.targetId,
              savedLocalOnly: true,
              error: `Cloud table ${params.table} is not migrated yet.`,
            };
          }
          if (isNetworkLikelyError(error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: params.table,
              op: 'upsert',
              targetId: params.targetId,
              clientMutationId: params.clientMutationId,
              payload: params.payload,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: error.message,
            });
            params.fallbackStateFn('pending');
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('waiting_internet');
            return { ok: true, createdId: params.targetId, savedOffline: true };
          }
          params.rollbackFn();
          setOfflineSyncState('sync_failed');
          pushToast(`Cloud save failed (${params.table}): ${error.message}`, 'error');
          return { ok: false, error: error.message };
        }
        params.fallbackStateFn('synced');
        return { ok: true, createdId: params.targetId };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: params.table,
          op: params.op,
          targetId: params.targetId,
          clientMutationId: params.clientMutationId,
          payload: params.payload,
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: msg,
        });
        params.fallbackStateFn('pending');
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: params.targetId, savedOffline: true };
      }
    },
    [pushToast, user],
  );

  const upsertAccount = useCallback(
    async (account: Omit<FinanceAccount, 'id'> & { id?: string }): Promise<MutationResult> => {
      const id = account.id && isValidUuid(account.id) ? account.id : uid();
      const mutationId = account.clientMutationId || `acc-${id}`;
      const nowIso = new Date().toISOString();
      const prevAccounts = dataRef.current.accounts ?? [];
      const record: FinanceAccount = {
        ...account,
        id,
        clientMutationId: mutationId,
        updatedAt: nowIso,
        syncStatus: user && supabase ? 'pending' : 'saved_device',
      };
      commitState((prev) => {
        const current = prev.accounts ?? [];
        const exists = current.some((a) => a.id === id);
        return {
          ...prev,
          accounts: exists
            ? current.map((a) => (a.id === id ? record : a))
            : [...current, record],
        };
      });
      return runV4TableOp({
        table: 'finance_accounts',
        op: 'upsert',
        targetId: id,
        clientMutationId: mutationId,
        payload: {
          id,
          name: record.name,
          kind: record.kind,
          opening_balance: record.openingBalance,
          credit_limit: record.creditLimit ?? null,
          upi_enabled: record.upiEnabled,
          is_default: Boolean(record.isDefault),
          is_archived: Boolean(record.isArchived),
          notes: record.notes ?? null,
          client_mutation_id: mutationId,
          updated_at: nowIso,
        },
        fallbackStateFn: (status) => {
          commitState((prev) => ({
            ...prev,
            accounts: (prev.accounts ?? []).map((a) => (a.id === id ? { ...a, syncStatus: status } : a)),
          }));
        },
        rollbackFn: () => {
          commitState((prev) => ({ ...prev, accounts: prevAccounts }));
        },
      });
    },
    [commitState, runV4TableOp, user],
  );

  const deleteAccount = useCallback(
    async (id: string): Promise<MutationResult> => {
      const prevAccounts = dataRef.current.accounts ?? [];
      commitState((prev) => ({
        ...prev,
        accounts: (prev.accounts ?? []).filter((a) => a.id !== id),
      }));
      return runV4TableOp({
        table: 'finance_accounts',
        op: 'delete',
        targetId: id,
        clientMutationId: uid(),
        fallbackStateFn: () => {},
        rollbackFn: () => {
          commitState((prev) => ({ ...prev, accounts: prevAccounts }));
        },
      });
    },
    [commitState, runV4TableOp],
  );

  const addUdharEntry = useCallback(
    async (entry: Omit<UdharEntry, 'id' | 'repaidAmount' | 'status' | 'repayments'>): Promise<MutationResult> => {
      const principalCheck = validateUdharPrincipalAmount(entry.principalAmount);
      if (!principalCheck.ok) {
        return { ok: false, error: principalCheck.error || 'Amount must be greater than zero.' };
      }
      if (!entry.personName.trim()) {
        return { ok: false, error: 'Person name is required.' };
      }
      const id = uid();
      const mutationId = entry.clientMutationId?.trim() || `udhar-${id}`;
      const existingUdhar = (dataRef.current.udharEntries ?? []).find(
        (u) => u.clientMutationId && u.clientMutationId === mutationId,
      );
      if (existingUdhar) {
        return { ok: true, createdId: existingUdhar.id, deduplicated: true };
      }

      const nowIso = new Date().toISOString();
      const isHistorical = Boolean(entry.isHistorical);
      const isCloud = Boolean(user && supabase);
      const defaultAcc =
        (dataRef.current.accounts ?? []).find(
          (a) => !a.isArchived && a.isDefault && (a.kind === 'savings' || a.kind === 'current'),
        ) ??
        (dataRef.current.accounts ?? []).find(
          (a) => !a.isArchived && (a.kind === 'savings' || a.kind === 'current'),
        ) ??
        null;
      const resolvedAccountId =
        entry.accountId !== undefined ? entry.accountId : (isHistorical ? null : (defaultAcc?.id ?? null));

      const created: UdharEntry = {
        ...entry,
        personName: entry.personName.trim(),
        principalAmount: principalCheck.amount,
        accountId: resolvedAccountId,
        paymentMethod: entry.paymentMethod ?? 'upi',
        isHistorical,
        id,
        repaidAmount: 0,
        status: 'open',
        repayments: [],
        clientMutationId: mutationId,
        updatedAt: nowIso,
        syncStatus: isCloud ? 'pending' : 'saved_device',
      };

      const linkedExpense = isHistorical
        ? null
        : buildUdharPrincipalExpense({
            udhar: created,
            expenseId: uid(),
            memberLabel: dataRef.current.profile.name || 'Me',
            syncStatus: isCloud ? 'pending' : 'saved_device',
            createdAt: nowIso,
          });

      commitState((prev) => ({
        ...prev,
        udharEntries: [created, ...(prev.udharEntries ?? [])],
        expenses: linkedExpense ? [linkedExpense, ...prev.expenses] : prev.expenses,
      }));

      if (!user || !supabase) {
        return { ok: true, createdId: id, savedLocalOnly: true };
      }

      const rpcParams = {
        p_id: id,
        p_person_name: created.personName,
        p_direction: created.direction,
        p_principal_amount: created.principalAmount,
        p_entry_date: created.entryDate,
        p_due_date: created.dueDate ?? null,
        p_account_id: created.accountId ?? null,
        p_payment_method: created.paymentMethod ?? 'upi',
        p_is_historical: isHistorical,
        p_notes: created.notes ?? null,
        p_client_mutation_id: mutationId,
        p_member_label: dataRef.current.profile.name || 'Me',
      };

      const markUdharPairStatus = (
        status: UdharEntry['syncStatus'],
        serverExpId?: string | null,
        serverUdharId?: string | null,
      ) => {
        const finalUdharId = serverUdharId || id;
        commitState((prev) => ({
          ...prev,
          udharEntries: (prev.udharEntries ?? []).map((u) =>
            u.id === id ? { ...u, id: finalUdharId, syncStatus: status } : u,
          ),
          expenses: prev.expenses.map((e) => {
            if (linkedExpense && e.id === linkedExpense.id) {
              return {
                ...e,
                id: serverExpId || e.id,
                udharEntryId: finalUdharId,
                syncStatus: status,
              };
            }
            if (finalUdharId !== id && e.udharEntryId === id) {
              return { ...e, udharEntryId: finalUdharId };
            }
            return e;
          }),
        }));
      };

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'create_udhar_atomic',
          targetId: id,
          clientMutationId: mutationId,
          payload: rpcParams,
          createdAt: nowIso,
          attempts: 0,
          reason: 'offline',
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: id, savedOffline: true };
      }

      try {
        const rpcRes = await supabase.rpc('create_udhar_entry_atomic', rpcParams);
        if (rpcRes.error) {
          if (isMissingRpcError(rpcRes.error.message)) {
            markUdharPairStatus('saved_device');
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'create_udhar_atomic',
              targetId: id,
              clientMutationId: mutationId,
              payload: rpcParams,
              createdAt: nowIso,
              attempts: 1,
              lastError: 'Migration 0012 required for atomic cloud Udhar sync.',
              reason: 'missing_rpc',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('device_only');
            pushToast(
              'Saved on this device only — queued safely until Supabase migration 0012 is applied.',
              'info',
            );
            return {
              ok: true,
              createdId: id,
              savedLocalOnly: true,
              error: 'Migration 0012 required for atomic cloud Udhar sync.',
            };
          }
          if (isNetworkLikelyError(rpcRes.error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'create_udhar_atomic',
              targetId: id,
              clientMutationId: mutationId,
              payload: rpcParams,
              createdAt: nowIso,
              attempts: 1,
              lastError: rpcRes.error.message,
              reason: 'network',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('waiting_internet');
            return { ok: true, createdId: id, savedOffline: true };
          }
          commitState((prev) => {
            const rolled = rollbackCreatedUdharLocal({
              udharEntries: prev.udharEntries ?? [],
              expenses: prev.expenses,
              udharId: id,
              linkedExpenseId: linkedExpense?.id ?? null,
            });
            return { ...prev, ...rolled };
          });
          setOfflineSyncState('sync_failed');
          pushToast(`Could not save Udhar: ${rpcRes.error.message}`, 'error');
          return { ok: false, error: rpcRes.error.message };
        }

        const payload =
          rpcRes.data && typeof rpcRes.data === 'object'
            ? (rpcRes.data as Record<string, unknown>)
            : {};
        const serverExpId = typeof payload.expense_id === 'string' ? payload.expense_id : null;
        const serverUdharId = typeof payload.udhar_id === 'string' ? payload.udhar_id : id;
        markUdharPairStatus('synced', serverExpId, serverUdharId);
        return {
          ok: true,
          createdId: serverUdharId,
          deduplicated: payload.status === 'already_exists',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'create_udhar_atomic',
          targetId: id,
          clientMutationId: mutationId,
          payload: rpcParams,
          createdAt: nowIso,
          attempts: 1,
          lastError: msg,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: id, savedOffline: true };
      }
    },
    [commitState, pushToast, user],
  );

  const recordUdharRepayment = useCallback(
    async (
      id: string,
      amount: number,
      note?: string,
      date?: string,
      opts?: { accountId?: string | null; paymentMethod?: PaymentMethod; clientMutationId?: string },
    ): Promise<MutationResult> => {
      const prevUdhar = dataRef.current.udharEntries ?? [];
      const prevExpenses = dataRef.current.expenses;
      const target = prevUdhar.find((u) => u.id === id);
      if (!target) return { ok: false, error: 'Udhar entry not found.' };

      const currency = dataRef.current.profile.currency;
      const repaymentDate = date || todayIso(dataRef.current.profile.timezone || DEFAULT_TIMEZONE);
      const repaymentMutationId = opts?.clientMutationId?.trim() || `urep-${uid()}`;
      const existingRep = target.repayments.find(
        (r) => r.clientMutationId && r.clientMutationId === repaymentMutationId,
      );
      if (existingRep) {
        return { ok: true, createdId: id, deduplicated: true };
      }

      const check = validateUdharRepayment({ entry: target, amount, currency });
      if (!check.ok) {
        const errMsg = check.error || 'Invalid repayment amount.';
        pushToast(errMsg, 'error');
        return { ok: false, error: errMsg };
      }

      const nowIso = new Date().toISOString();
      const repaymentId = `rep-${uid()}`;
      const tempExpenseId = uid();
      const isCloud = Boolean(user && supabase);
      const resolvedAccountId =
        opts?.accountId !== undefined ? opts.accountId : (target.accountId ?? null);
      const resolvedPaymentMethod = opts?.paymentMethod ?? target.paymentMethod ?? 'upi';

      const applied = applyUdharRepaymentAtomicLocal({
        udharEntries: prevUdhar,
        expenses: prevExpenses,
        udharId: id,
        amount,
        date: repaymentDate,
        note,
        accountId: resolvedAccountId,
        paymentMethod: resolvedPaymentMethod,
        repaymentId,
        repaymentMutationId,
        expenseId: tempExpenseId,
        memberLabel: dataRef.current.profile.name || 'Me',
        syncStatus: isCloud ? 'pending' : 'saved_device',
        currency,
        nowIso,
      });

      if (!applied.ok) {
        pushToast(applied.error, 'error');
        return { ok: false, error: applied.error };
      }
      if (applied.deduplicated) {
        return { ok: true, createdId: id, deduplicated: true };
      }

      commitState(() => ({
        ...dataRef.current,
        udharEntries: applied.nextUdharEntries,
        expenses: applied.nextExpenses,
      }));

      if (!user || !supabase) {
        return { ok: true, createdId: id, savedLocalOnly: true };
      }

      const rpcParams = {
        p_udhar_id: id,
        p_amount: fromPaise(check.amountPaise),
        p_date: repaymentDate,
        p_account_id: resolvedAccountId,
        p_payment_method: resolvedPaymentMethod,
        p_note: note?.trim() || null,
        p_repayment_id: repaymentId,
        p_repayment_mutation_id: repaymentMutationId,
        p_member_label: dataRef.current.profile.name || 'Me',
      };

      const markRepaymentPairStatus = (
        status: UdharEntry['syncStatus'],
        serverExpId?: string | null,
        serverRepayments?: UdharEntry['repayments'],
      ) => {
        commitState((prev) => ({
          ...prev,
          udharEntries: (prev.udharEntries ?? []).map((u) =>
            u.id === id
              ? {
                  ...u,
                  syncStatus: status,
                  repayments: serverRepayments ?? u.repayments,
                }
              : u,
          ),
          expenses: applied.linkedExpense
            ? prev.expenses.map((e) =>
                e.id === applied.linkedExpense!.id
                  ? { ...e, id: serverExpId || e.id, syncStatus: status }
                  : e,
              )
            : prev.expenses,
        }));
      };

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'repay_udhar_atomic',
          targetId: id,
          clientMutationId: repaymentMutationId,
          payload: rpcParams,
          createdAt: nowIso,
          attempts: 0,
          reason: 'offline',
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: id, savedOffline: true };
      }

      try {
        const rpcRes = await supabase.rpc('record_udhar_repayment_atomic', rpcParams);
        if (rpcRes.error) {
          if (isMissingRpcError(rpcRes.error.message)) {
            markRepaymentPairStatus('saved_device');
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'repay_udhar_atomic',
              targetId: id,
              clientMutationId: repaymentMutationId,
              payload: rpcParams,
              createdAt: nowIso,
              attempts: 1,
              lastError: 'Migration 0012 required for atomic cloud repayment sync.',
              reason: 'missing_rpc',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('device_only');
            pushToast(
              'Repayment saved on this device only — queued safely until Supabase migration 0012 is applied.',
              'info',
            );
            return {
              ok: true,
              createdId: id,
              savedLocalOnly: true,
              error: 'Migration 0012 required for atomic cloud repayment sync.',
            };
          }
          if (isNetworkLikelyError(rpcRes.error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'repay_udhar_atomic',
              targetId: id,
              clientMutationId: repaymentMutationId,
              payload: rpcParams,
              createdAt: nowIso,
              attempts: 1,
              lastError: rpcRes.error.message,
              reason: 'network',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('waiting_internet');
            return { ok: true, createdId: id, savedOffline: true };
          }
          commitState((prev) => {
            const rolled = rollbackUdharRepaymentLocal({
              udharEntries: prev.udharEntries ?? [],
              expenses: prev.expenses,
              udharId: id,
              repaymentMutationId,
              linkedExpenseId: applied.linkedExpense?.id ?? null,
            });
            return { ...prev, ...rolled };
          });
          setOfflineSyncState('sync_failed');
          pushToast(`Repayment failed: ${rpcRes.error.message}`, 'error');
          return { ok: false, error: rpcRes.error.message };
        }

        const payload =
          rpcRes.data && typeof rpcRes.data === 'object'
            ? (rpcRes.data as Record<string, unknown>)
            : {};
        if (payload.status !== 'recorded' && payload.status !== 'already_recorded') {
          commitState((prev) => {
            const rolled = rollbackUdharRepaymentLocal({
              udharEntries: prev.udharEntries ?? [],
              expenses: prev.expenses,
              udharId: id,
              repaymentMutationId,
              linkedExpenseId: applied.linkedExpense?.id ?? null,
            });
            return { ...prev, ...rolled };
          });
          const errMsg = String(payload.message || 'Repayment rejected by server.');
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        const serverExpId = typeof payload.expense_id === 'string' ? payload.expense_id : null;
        const serverReps = Array.isArray(payload.repayments)
          ? (payload.repayments as UdharEntry['repayments'])
          : undefined;
        markRepaymentPairStatus('synced', serverExpId, serverReps);
        return {
          ok: true,
          createdId: id,
          deduplicated: payload.status === 'already_recorded',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'repay_udhar_atomic',
          targetId: id,
          clientMutationId: repaymentMutationId,
          payload: rpcParams,
          createdAt: nowIso,
          attempts: 1,
          lastError: msg,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: id, savedOffline: true };
      }
    },
    [commitState, pushToast, user],
  );

  const settleUdharEntry = useCallback(
    async (
      id: string,
      opts?: { accountId?: string | null; paymentMethod?: PaymentMethod },
    ): Promise<MutationResult> => {
      const prevUdhar = dataRef.current.udharEntries ?? [];
      const target = prevUdhar.find((u) => u.id === id);
      if (!target) return { ok: false, error: 'Udhar entry not found.' };
      const remaining = subtractMoney(target.principalAmount, target.repaidAmount);
      if (remaining > 0) {
        return recordUdharRepayment(
          id,
          remaining,
          'Full settlement',
          todayIso(dataRef.current.profile.timezone || DEFAULT_TIMEZONE),
          opts,
        );
      }
      return { ok: true, createdId: id };
    },
    [recordUdharRepayment],
  );

  const reverseUdharRepayment = useCallback(
    async (
      udharId: string,
      repaymentId: string,
      opts?: { repaymentMutationId?: string | null },
    ): Promise<MutationResult> => {
      const prevUdhar = dataRef.current.udharEntries ?? [];
      const prevExpenses = dataRef.current.expenses;
      const reversed = reverseUdharRepaymentAtomicLocal({
        udharEntries: prevUdhar,
        expenses: prevExpenses,
        udharId,
        repaymentId,
        repaymentMutationId: opts?.repaymentMutationId ?? null,
      });
      if (!reversed.ok) {
        pushToast(reversed.error, 'error');
        return { ok: false, error: reversed.error };
      }
      if (reversed.deduplicated) {
        return { ok: true, createdId: udharId, deduplicated: true };
      }

      commitState(() => ({
        ...dataRef.current,
        udharEntries: reversed.nextUdharEntries,
        expenses: reversed.nextExpenses,
      }));

      if (!user || !supabase) {
        return { ok: true, createdId: udharId, savedLocalOnly: true };
      }
      if (!isValidUuid(udharId)) {
        return { ok: true, createdId: udharId, savedLocalOnly: true };
      }

      const rpcParams = {
        p_udhar_id: udharId,
        p_repayment_id: reversed.removedRepayment?.id || repaymentId,
        p_repayment_mutation_id:
          reversed.removedRepayment?.clientMutationId || opts?.repaymentMutationId || null,
      };
      const outboxMutId = `urev-${udharId}-${rpcParams.p_repayment_id}`;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'reverse_repayment_udhar_atomic',
          targetId: udharId,
          clientMutationId: outboxMutId,
          payload: rpcParams,
          createdAt: new Date().toISOString(),
          attempts: 0,
          reason: 'offline',
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: udharId, savedOffline: true };
      }

      try {
        const rpcRes = await supabase.rpc('reverse_udhar_repayment_atomic', rpcParams);
        if (rpcRes.error) {
          if (isMissingRpcError(rpcRes.error.message)) {
            commitState((prev) => ({
              ...prev,
              udharEntries: (prev.udharEntries ?? []).map((u) =>
                u.id === udharId ? { ...u, syncStatus: 'saved_device' } : u,
              ),
            }));
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'reverse_repayment_udhar_atomic',
              targetId: udharId,
              clientMutationId: outboxMutId,
              payload: rpcParams,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: 'Migration 0014 required for atomic cloud repayment reversal.',
              reason: 'missing_rpc',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('device_only');
            pushToast(
              'Repayment reversed on this device only — queued safely until Supabase migration 0014 is applied.',
              'info',
            );
            return {
              ok: true,
              createdId: udharId,
              savedLocalOnly: true,
              error: 'Migration 0014 required for atomic cloud repayment reversal.',
            };
          }
          if (isNetworkLikelyError(rpcRes.error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'reverse_repayment_udhar_atomic',
              targetId: udharId,
              clientMutationId: outboxMutId,
              payload: rpcParams,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: rpcRes.error.message,
              reason: 'network',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('waiting_internet');
            return { ok: true, createdId: udharId, savedOffline: true };
          }
          commitState((prev) => {
            const rolled = rollbackReversedUdharRepaymentLocal({
              udharEntries: prev.udharEntries ?? [],
              expenses: prev.expenses,
              udharId,
              removedRepayment: reversed.removedRepayment,
              removedExpense: reversed.removedExpense,
            });
            return { ...prev, ...rolled };
          });
          setOfflineSyncState('sync_failed');
          pushToast(`Reversal failed: ${rpcRes.error.message}`, 'error');
          return { ok: false, error: rpcRes.error.message };
        }

        const payload =
          rpcRes.data && typeof rpcRes.data === 'object'
            ? (rpcRes.data as Record<string, unknown>)
            : {};
        if (
          payload.status !== 'reversed' &&
          payload.status !== 'already_reversed'
        ) {
          commitState((prev) => {
            const rolled = rollbackReversedUdharRepaymentLocal({
              udharEntries: prev.udharEntries ?? [],
              expenses: prev.expenses,
              udharId,
              removedRepayment: reversed.removedRepayment,
              removedExpense: reversed.removedExpense,
            });
            return { ...prev, ...rolled };
          });
          const errMsg = String(payload.message || 'Repayment reversal rejected by server.');
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        const serverReps = Array.isArray(payload.repayments)
          ? (payload.repayments as UdharEntry['repayments'])
          : undefined;
        commitState((prev) => ({
          ...prev,
          udharEntries: (prev.udharEntries ?? []).map((u) =>
            u.id === udharId
              ? {
                  ...u,
                  syncStatus: 'synced',
                  repaidAmount:
                    typeof payload.repaid_amount === 'number'
                      ? payload.repaid_amount
                      : Number(payload.repaid_amount ?? u.repaidAmount),
                  status:
                    payload.entry_status === 'settled' ||
                    payload.entry_status === 'partial' ||
                    payload.entry_status === 'open'
                      ? payload.entry_status
                      : u.status,
                  repayments: serverReps ?? u.repayments,
                }
              : u,
          ),
        }));
        return {
          ok: true,
          createdId: udharId,
          deduplicated: payload.status === 'already_reversed',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'reverse_repayment_udhar_atomic',
          targetId: udharId,
          clientMutationId: outboxMutId,
          payload: rpcParams,
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: msg,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: udharId, savedOffline: true };
      }
    },
    [commitState, pushToast, user],
  );

  const updateUdharEntry = useCallback(
    async (
      udharId: string,
      patch: { personName?: string; dueDate?: string | null; notes?: string | null },
    ): Promise<MutationResult> => {
      const prevUdhar = dataRef.current.udharEntries ?? [];
      const prevExpenses = dataRef.current.expenses;
      const updated = updateUdharEntryMetadataLocal({
        udharEntries: prevUdhar,
        expenses: prevExpenses,
        udharId,
        patch,
      });
      if (!updated.ok) {
        pushToast(updated.error, 'error');
        return { ok: false, error: updated.error };
      }

      const prevTarget = prevUdhar.find((u) => u.id === udharId)!;
      commitState(() => ({
        ...dataRef.current,
        udharEntries: updated.nextUdharEntries,
        expenses: updated.nextExpenses,
      }));

      if (!user || !supabase || !isValidUuid(udharId)) {
        return { ok: true, createdId: udharId, savedLocalOnly: true };
      }

      const rpcParams = {
        p_udhar_id: udharId,
        p_person_name: updated.updatedUdhar.personName,
        p_due_date: updated.updatedUdhar.dueDate ?? null,
        p_notes: updated.updatedUdhar.notes ?? null,
      };
      const outboxMutId = `uupd-${udharId}`;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'update_udhar_atomic',
          targetId: udharId,
          clientMutationId: outboxMutId,
          payload: rpcParams,
          createdAt: new Date().toISOString(),
          attempts: 0,
          reason: 'offline',
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: udharId, savedOffline: true };
      }

      try {
        const rpcRes = await supabase.rpc('update_udhar_entry_atomic', rpcParams);
        if (rpcRes.error) {
          if (isMissingRpcError(rpcRes.error.message)) {
            commitState((prev) => ({
              ...prev,
              udharEntries: (prev.udharEntries ?? []).map((u) =>
                u.id === udharId ? { ...u, syncStatus: 'saved_device' } : u,
              ),
              expenses: prev.expenses.map((e) =>
                e.udharEntryId === udharId ? { ...e, syncStatus: 'saved_device' } : e,
              ),
            }));
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'update_udhar_atomic',
              targetId: udharId,
              clientMutationId: outboxMutId,
              payload: rpcParams,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: 'Migration 0014 required for atomic cloud Udhar update.',
              reason: 'missing_rpc',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('device_only');
            pushToast(
              'Udhar edit saved on this device only — queued safely until Supabase migration 0014 is applied.',
              'info',
            );
            return {
              ok: true,
              createdId: udharId,
              savedLocalOnly: true,
              error: 'Migration 0014 required for atomic cloud Udhar update.',
            };
          }
          if (isNetworkLikelyError(rpcRes.error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'update_udhar_atomic',
              targetId: udharId,
              clientMutationId: outboxMutId,
              payload: rpcParams,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: rpcRes.error.message,
              reason: 'network',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('waiting_internet');
            return { ok: true, createdId: udharId, savedOffline: true };
          }
          commitState((prev) => ({
            ...prev,
            udharEntries: (prev.udharEntries ?? []).map((u) => (u.id === udharId ? prevTarget : u)),
          }));
          setOfflineSyncState('sync_failed');
          pushToast(`Update failed: ${rpcRes.error.message}`, 'error');
          return { ok: false, error: rpcRes.error.message };
        }
        commitState((prev) => ({
          ...prev,
          udharEntries: (prev.udharEntries ?? []).map((u) =>
            u.id === udharId ? { ...u, syncStatus: 'synced' } : u,
          ),
        }));
        return { ok: true, createdId: udharId };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'update_udhar_atomic',
          targetId: udharId,
          clientMutationId: outboxMutId,
          payload: rpcParams,
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: msg,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, createdId: udharId, savedOffline: true };
      }
    },
    [commitState, pushToast, user],
  );

  const deleteUdharEntry = useCallback(
    async (id: string): Promise<MutationResult> => {
      const deletedUdhar = (dataRef.current.udharEntries ?? []).find((u) => u.id === id) ?? null;
      const deletedExpenses = dataRef.current.expenses.filter((e) => e.udharEntryId === id);
      commitState((prev) => ({
        ...prev,
        udharEntries: (prev.udharEntries ?? []).filter((u) => u.id !== id),
        expenses: prev.expenses.filter((e) => e.udharEntryId !== id),
      }));

      if (!user || !supabase) {
        return { ok: true, savedLocalOnly: true };
      }
      if (!isValidUuid(id)) {
        return { ok: true };
      }
      const rpcParams = { p_udhar_id: id };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'delete_udhar_atomic',
          targetId: id,
          clientMutationId: `udel-${id}`,
          payload: rpcParams,
          createdAt: new Date().toISOString(),
          attempts: 0,
          reason: 'offline',
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, savedOffline: true };
      }

      try {
        const rpcRes = await supabase.rpc('delete_udhar_entry_atomic', rpcParams);
        if (rpcRes.error) {
          if (isMissingRpcError(rpcRes.error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'delete_udhar_atomic',
              targetId: id,
              clientMutationId: `udel-${id}`,
              payload: rpcParams,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: 'Migration 0012 required for atomic cloud Udhar deletion.',
              reason: 'missing_rpc',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('device_only');
            pushToast(
              'Udhar deleted on this device only — queued safely until Supabase migration 0012 is applied.',
              'info',
            );
            return {
              ok: true,
              savedLocalOnly: true,
              error: 'Migration 0012 required for atomic cloud Udhar deletion.',
            };
          }
          if (isNetworkLikelyError(rpcRes.error.message)) {
            enqueueV4Outbox(user.id, {
              id: uid(),
              table: 'udhar_entries',
              op: 'delete_udhar_atomic',
              targetId: id,
              clientMutationId: `udel-${id}`,
              payload: rpcParams,
              createdAt: new Date().toISOString(),
              attempts: 1,
              lastError: rpcRes.error.message,
              reason: 'network',
            });
            setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
            setOfflineSyncState('waiting_internet');
            return { ok: true, savedOffline: true };
          }
          commitState((prev) => {
            const rolled = rollbackDeletedUdharLocal({
              udharEntries: prev.udharEntries ?? [],
              expenses: prev.expenses,
              deletedUdhar,
              deletedExpenses,
            });
            return { ...prev, ...rolled };
          });
          setOfflineSyncState('sync_failed');
          pushToast(`Delete failed: ${rpcRes.error.message}`, 'error');
          return { ok: false, error: rpcRes.error.message };
        }
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        enqueueV4Outbox(user.id, {
          id: uid(),
          table: 'udhar_entries',
          op: 'delete_udhar_atomic',
          targetId: id,
          clientMutationId: `udel-${id}`,
          payload: rpcParams,
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: msg,
        });
        setPendingSyncCount(readOutbox(user.id).length + readV4Outbox(user.id).length);
        setOfflineSyncState('waiting_internet');
        return { ok: true, savedOffline: true };
      }
    },
    [commitState, pushToast, user],
  );

  const addRecurringRule = useCallback(
    async (rule: Omit<RecurringRule, 'id'>): Promise<MutationResult> => {
      const id = uid();
      const mutationId = rule.clientMutationId || `rec-${id}`;
      const existingRule = (dataRef.current.recurringRules ?? []).find(
        (r) => r.clientMutationId && r.clientMutationId === mutationId,
      );
      if (existingRule) {
        return { ok: true, createdId: existingRule.id, deduplicated: true };
      }
      const nowIso = new Date().toISOString();
      const prevRules = dataRef.current.recurringRules ?? [];
      const created: RecurringRule = {
        ...rule,
        id,
        clientMutationId: mutationId,
        updatedAt: nowIso,
        syncStatus: user && supabase ? 'pending' : 'saved_device',
      };
      commitState((prev) => ({
        ...prev,
        recurringRules: [created, ...(prev.recurringRules ?? [])],
      }));
      return runV4TableOp({
        table: 'recurring_rules',
        op: 'upsert',
        targetId: id,
        clientMutationId: mutationId,
        payload: {
          id,
          description: created.description,
          amount: created.amount,
          category: created.category,
          transaction_type: created.transactionType,
          payment_method: created.paymentMethod,
          account_id: created.accountId ?? null,
          frequency: created.frequency,
          day_of_month: created.dayOfMonth ?? null,
          next_due_date: created.nextDueDate,
          active: created.active,
          notes: created.notes ?? null,
          client_mutation_id: mutationId,
          updated_at: nowIso,
        },
        fallbackStateFn: (status) => {
          commitState((prev) => ({
            ...prev,
            recurringRules: (prev.recurringRules ?? []).map((r) =>
              r.id === id ? { ...r, syncStatus: status } : r,
            ),
          }));
        },
        rollbackFn: () => {
          commitState((prev) => ({ ...prev, recurringRules: prevRules }));
        },
      });
    },
    [commitState, runV4TableOp, user],
  );

  const toggleRecurringRule = useCallback(
    async (id: string, active: boolean): Promise<MutationResult> => {
      const prevRules = dataRef.current.recurringRules ?? [];
      const target = prevRules.find((r) => r.id === id);
      if (!target) return { ok: false, error: 'Recurring rule not found.' };
      const nowIso = new Date().toISOString();
      const updated: RecurringRule = {
        ...target,
        active,
        updatedAt: nowIso,
        syncStatus: user && supabase ? 'pending' : 'saved_device',
      };
      commitState((prev) => ({
        ...prev,
        recurringRules: (prev.recurringRules ?? []).map((r) => (r.id === id ? updated : r)),
      }));
      return runV4TableOp({
        table: 'recurring_rules',
        op: 'upsert',
        targetId: id,
        clientMutationId: updated.clientMutationId || `rec-${id}`,
        payload: {
          id,
          description: updated.description,
          amount: updated.amount,
          category: updated.category,
          transaction_type: updated.transactionType,
          payment_method: updated.paymentMethod,
          account_id: updated.accountId ?? null,
          frequency: updated.frequency,
          day_of_month: updated.dayOfMonth ?? null,
          next_due_date: updated.nextDueDate,
          active: updated.active,
          notes: updated.notes ?? null,
          client_mutation_id: updated.clientMutationId || `rec-${id}`,
          updated_at: nowIso,
        },
        fallbackStateFn: (status) => {
          commitState((prev) => ({
            ...prev,
            recurringRules: (prev.recurringRules ?? []).map((r) =>
              r.id === id ? { ...r, syncStatus: status } : r,
            ),
          }));
        },
        rollbackFn: () => {
          commitState((prev) => ({ ...prev, recurringRules: prevRules }));
        },
      });
    },
    [commitState, runV4TableOp, user],
  );

  const deleteRecurringRule = useCallback(
    async (id: string): Promise<MutationResult> => {
      const prevRules = dataRef.current.recurringRules ?? [];
      commitState((prev) => ({
        ...prev,
        recurringRules: (prev.recurringRules ?? []).filter((r) => r.id !== id),
      }));
      return runV4TableOp({
        table: 'recurring_rules',
        op: 'delete',
        targetId: id,
        clientMutationId: uid(),
        fallbackStateFn: () => {},
        rollbackFn: () => {
          commitState((prev) => ({ ...prev, recurringRules: prevRules }));
        },
      });
    },
    [commitState, runV4TableOp],
  );

  const exportV4LocalBackup = useCallback(() => {
    if (!user) return;
    const raw = localStorage.getItem(`paisabachao-v4-legacy-local:${user.id}`);
    let payload: unknown;
    try {
      payload = raw
        ? JSON.parse(raw)
        : {
            accounts: dataRef.current.accounts ?? [],
            udharEntries: dataRef.current.udharEntries ?? [],
            recurringRules: dataRef.current.recurringRules ?? [],
            billReminders: dataRef.current.billReminders ?? [],
          };
    } catch {
      payload = {
        accounts: dataRef.current.accounts ?? [],
        udharEntries: dataRef.current.udharEntries ?? [],
        recurringRules: dataRef.current.recurringRules ?? [],
        billReminders: dataRef.current.billReminders ?? [],
      };
    }
    const content = JSON.stringify(stripSecretsFromJson(payload), null, 2);
    downloadTextFile(`paisabachao-local-v4-backup-${todayIso()}.json`, content, 'application/json');
  }, [user]);

  const dismissV4LocalImport = useCallback(() => {
    if (user) {
      try {
        localStorage.setItem(isV4LocalImportKey(user.id), 'dismissed');
      } catch {
        // ignore
      }
    }
    setV4LocalImportPreview(null);
  }, [user]);

  const applyV4LocalImport = useCallback(async () => {
    if (!user || !supabase || !v4LocalImportPreview || !v4LocalImportPreview.hasData) return;
    const token = scopeGuardRef.current.capture();
    const isOnlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const legacySnapshotKey = `paisabachao-v4-legacy-local:${user.id}`;
    let allLocalAccounts: FinanceAccount[] = v4LocalImportPreview.accountsToImport;
    try {
      const rawLegacy = localStorage.getItem(legacySnapshotKey);
      if (rawLegacy) {
        const parsedLegacy = JSON.parse(rawLegacy);
        if (Array.isArray(parsedLegacy?.accounts)) {
          allLocalAccounts = parsedLegacy.accounts as FinanceAccount[];
        }
      }
    } catch {
      // Keep preview accounts if snapshot parsing fails
    }

    try {
      const client = supabase;
      const outcome = await executeV4LocalImport({
        userId: user.id,
        preview: v4LocalImportPreview,
        allLocalAccounts,
        isOnline: isOnlineNow,
        isStillCurrent: () => scopeGuardRef.current.isCurrent(token),
        adapter: {
          selectRows: async (table, ownerId) => {
            const { data: rows, error } = await client
              .from(table)
              .select('*')
              .eq('user_id', ownerId);
            return {
              data: (rows as Array<Record<string, unknown>> | null) ?? null,
              error: error ? { message: error.message, code: error.code } : null,
            };
          },
          insertRow: async (table, payload) => {
            const { data: row, error } = await client
              .from(table)
              .insert(payload)
              .select()
              .single();
            return {
              data: (row as Record<string, unknown> | null) ?? null,
              error: error ? { message: error.message, code: error.code } : null,
            };
          },
          restoreUdharBundle: async (rpcParams: Record<string, unknown>) => {
            const { data: rpcData, error } = await client.rpc(
              'restore_udhar_entry_with_movements_atomic',
              rpcParams,
            );
            return {
              data: (rpcData as Record<string, unknown> | null) ?? null,
              error: error ? { message: error.message, code: error.code } : null,
            };
          },
        },
      });
      if (!scopeGuardRef.current.isCurrent(token)) return;

      if (outcome.status === 'offline') {
        setV4LocalImportPreview(outcome.unconfirmed);
        pushToast(
          'Offline — local snapshot and Backup JSON kept safe. Retry import once online.',
          'info',
        );
        return;
      }
      if (outcome.status === 'missing_schema') {
        setV4LocalImportPreview(outcome.unconfirmed);
        pushToast(
          'Cloud tables are not migrated yet — local records and Backup JSON were kept untouched.',
          'info',
        );
        return;
      }
      if (outcome.status === 'needs_review') {
        // Keep snapshot & Backup JSON intact; never mark batch verified while a conflict remains
        setV4LocalImportPreview(outcome.unconfirmed);
        const verifiedOther =
          outcome.verifiedCounts.accounts +
          outcome.verifiedCounts.udhar +
          outcome.verifiedCounts.recurring +
          outcome.verifiedCounts.bills;
        if (verifiedOther > 0) {
          await refreshCloudData();
        }
        pushToast(
          `Needs review: ${outcome.unconfirmed.udharConflicts.length} Udhar conflict(s) differ from cloud${
            verifiedOther > 0 ? ` (${verifiedOther} other record(s) verified)` : ''
          }. Cloud rows were not overwritten and local snapshot + Backup JSON were kept safe.`,
          'info',
        );
        return;
      }
      if (!outcome.snapshotSafeToClear || outcome.status !== 'verified') {
        // Keep snapshot & Backup JSON intact; narrow preview so retry targets ONLY unconfirmed records
        setV4LocalImportPreview(outcome.unconfirmed.hasData ? outcome.unconfirmed : v4LocalImportPreview);
        const remainingCount =
          outcome.unconfirmed.accountsToImport.length +
          outcome.unconfirmed.udharToImport.length +
          outcome.unconfirmed.udharConflicts.length +
          outcome.unconfirmed.recurringToImport.length +
          outcome.unconfirmed.billsToImport.length;
        pushToast(
          `Import incomplete — ${remainingCount} item(s) could not be verified in cloud. Local snapshot and Backup JSON kept safe; retry to import only unconfirmed items.`,
          'error',
        );
        return;
      }

      localStorage.setItem(isV4LocalImportKey(user.id), 'imported');
      localStorage.removeItem(legacySnapshotKey);
      setV4LocalImportPreview(null);
      await refreshCloudData();
      const verifiedTotal =
        outcome.verifiedCounts.accounts +
        outcome.verifiedCounts.udhar +
        outcome.verifiedCounts.recurring +
        outcome.verifiedCounts.bills;
      pushToast(
        `Verified & imported ${verifiedTotal} record(s) to cloud (repayments, statuses & account links preserved).`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? `${err.message} — local snapshot kept safe.`
          : 'Local import failed — local records and Backup JSON kept safe.',
        'error',
      );
    }
  }, [pushToast, refreshCloudData, user, v4LocalImportPreview]);

  const learnMerchantCategory = useCallback(
    (merchant: string, category: string) => {
      const key = merchant.trim().toLowerCase();
      if (!key || !category.trim()) return;
      const next = commitState((prev) => ({
        ...prev,
        merchantCategoryRules: {
          ...(prev.merchantCategoryRules ?? {}),
          [key]: category.trim(),
        },
      }));
      if (user && supabase && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void supabase
          .from('profiles')
          .update({
            merchant_category_rules: next.merchantCategoryRules ?? {},
            updated_at: new Date().toISOString(),
          })
          .eq('id', user.id)
          .then(() => undefined, () => undefined);
      }
    },
    [commitState, user],
  );

  const updateBackupSettings = useCallback(
    (patch: Partial<BackupSettings>) => {
      const next = commitState((prev) => {
        const defaults = createDefaultAppState();
        return {
          ...prev,
          backupSettings: {
            ...(prev.backupSettings ?? defaults.backupSettings!),
            ...patch,
          },
        };
      });
      if (user && supabase && next.backupSettings && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const bs = next.backupSettings;
        void supabase
          .from('backup_connections')
          .upsert(
            {
              user_id: user.id,
              provider: 'google_drive',
              connected_email: bs.connectedEmail,
              frequency: bs.frequency,
              preferred_time: bs.preferredTime,
              day_of_week: bs.dayOfWeek,
              day_of_month: bs.dayOfMonth,
              wifi_only: bs.wifiOnly,
              timezone: bs.timezone,
              retention_daily: bs.retentionDaily,
              retention_weekly: bs.retentionWeekly,
              retention_monthly: bs.retentionMonthly,
              last_backup_at: bs.lastBackupAt,
              last_backup_size_bytes: bs.lastBackupSizeBytes,
              last_backup_status: bs.lastBackupStatus,
              last_error: bs.lastBackupError,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' },
          )
          .then(() => undefined, () => undefined);
      }
    },
    [commitState, user],
  );

  const appendBackupLog = useCallback(
    (record: BackupHistoryRecord) => {
      commitState((prev) => ({
        ...prev,
        backupHistory: [record, ...(prev.backupHistory ?? [])].slice(0, 50),
      }));
      if (user && supabase && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void supabase
          .from('backup_logs')
          .insert({
            user_id: user.id,
            backup_scope: record.backupScope,
            frequency_bucket: record.frequencyBucket,
            file_name: record.fileName,
            drive_file_id: record.driveFileId ?? null,
            size_bytes: record.sizeBytes,
            record_counts: record.recordCounts,
            checksum_sha256: record.checksumSha256,
            status: record.status,
            error_message: record.errorMessage ?? null,
          })
          .then(() => undefined, () => undefined);
      }
    },
    [commitState, user],
  );

  const restoreAppDataSnapshot = useCallback(
    (snapshot: AppDataState): AppDataState => {
      const previous = dataRef.current;
      const defaults = createDefaultAppState();
      const restored: AppDataState = {
        ...defaults,
        ...snapshot,
        profile: {
          ...defaults.profile,
          ...snapshot.profile,
          id: scopeGuardRef.current.scopeId,
        },
      };
      dataRef.current = restored;
      setData(restored);
      persistLocalExtras(restored);
      return previous;
    },
    [persistLocalExtras],
  );

  const triggerManualOfflineSync = useCallback(
    () => retryOfflineSync({ includeConflicts: true }),
    [retryOfflineSync],
  );

  return (
    <DataContext.Provider
      value={{
        data: exposedData,
        loading: loading || scopeMismatch,
        cloudLoadError,
        retryCloudLoad: hydrate,
        isOnline,
        pendingSyncCount,
        offlineSyncState,
        retryOfflineSync: triggerManualOfflineSync,
        refreshCloudData,
        hasPendingV1Migration,
        guestMigrationPreview,
        applyGuestToAccountMigration,
        dismissGuestToAccountMigration,
        v4LocalImportPreview,
        applyV4LocalImport,
        dismissV4LocalImport,
        exportV4LocalBackup,
        toasts,
        pushToast,
        dismissToast,
        migrateV1Now,
        dismissV1Migration,
        updateProfile,
        addCategory,
        updateCategoryLimit,
        deleteCategory,
        addIncome,
        updateIncome,
        deleteIncome,
        restoreIncome,
        addExpense,
        updateExpense,
        deleteExpense,
        restoreExpense,
        addGoal,
        updateGoalSaved,
        contributeToGoal,
        withdrawFromGoal,
        deleteGoal,
        addBillReminder,
        markBillReminderPaid,
        payingBillIds,
        pendingPayBillIds,
        deleteBillReminder,
        addBillHistoryRecord,
        findDuplicateBill,
        createShoppingList,
        toggleShoppingListShare,
        deleteShoppingList,
        addShoppingItem,
        toggleItemPurchased,
        updateItemLocalPrice,
        deleteShoppingItem,
        upsertStoreConfig,
        upsertPriceQuote,
        deletePriceQuote,
        saveBasketComparison,
        deleteSavedComparison,
        addWishlistItem,
        updateWishlistPrice,
        toggleWishlistPause,
        deleteWishlistItem,
        addRechargePlan,
        deleteRechargePlan,
        addOffer,
        deleteOffer,
        addLocalFamilyMember,
        createFamilyGroup,
        updateFamilyBudget,
        createFamilyInvite,
        acceptFamilyInvite,
        updateFamilyMemberRole,
        removeFamilyMember,
        uploadBillImagePrivately,
        exportAllPersonalData,
        restoreFromBackupJson,
        restoreCloudMerge,
        upsertAccount,
        deleteAccount,
        addUdharEntry,
        recordUdharRepayment,
        settleUdharEntry,
        reverseUdharRepayment,
        updateUdharEntry,
        deleteUdharEntry,
        addRecurringRule,
        toggleRecurringRule,
        deleteRecurringRule,
        learnMerchantCategory,
        updateBackupSettings,
        appendBackupLog,
        restoreAppDataSnapshot,
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used within DataProvider');
  return ctx;
}
