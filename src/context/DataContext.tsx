import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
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
  migrateV1ObjectToV2,
  runSafeBrowserV1Migration,
  V1_BACKUP_KEY,
  V1_MIGRATED_FLAG,
  V1_STORAGE_KEY,
} from '@/lib/migrationV1';
import {
  loadGuestState,
  loadSupabaseState,
  saveGuestState,
} from '@/lib/storageRepository';
import { t } from '@/lib/i18n';
import type {
  AppDataState,
  ExpenseCategory,
  ExpenseEntry,
  IncomeEntry,
  OfferEntry,
  PriceQuoteItem,
  RechargePlan,
  SavingsGoal,
  ShoppingItem,
  ShoppingList,
  StoreConfigItem,
  UserProfile,
  WishlistItem,
} from '@/types/domain';
import { downloadTextFile, todayIso } from '@/lib/format';

export type { MutationResult } from '@/lib/expenseSync';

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
  hasPendingV1Migration: boolean;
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
  deleteIncome: (id: string) => Promise<MutationResult>;
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<MutationResult>;
  updateExpense: (id: string, patch: Partial<ExpenseEntry>) => Promise<MutationResult>;
  deleteExpense: (id: string) => Promise<MutationResult>;
  addGoal: (goal: Omit<SavingsGoal, 'id'>) => Promise<MutationResult>;
  updateGoalSaved: (id: string, savedAmount: number) => Promise<MutationResult>;
  deleteGoal: (id: string) => Promise<MutationResult>;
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
  upsertPriceQuote: (quote: Omit<PriceQuoteItem, 'id' | 'checkedAt'>) => Promise<MutationResult>;
  deletePriceQuote: (id: string) => Promise<MutationResult>;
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
  createFamilyInvite: (invitedEmail?: string) => Promise<string>;
  acceptFamilyInvite: (inviteCode: string) => Promise<void>;
  removeFamilyMember: (memberId: string) => Promise<void>;
  uploadBillImagePrivately: (file: File) => Promise<string | null>;
  exportAllPersonalData: () => Promise<void>;
  restoreFromBackupJson: (jsonText: string) => Promise<void>;
}

const DataContext = createContext<DataContextValue | undefined>(undefined);

const uid = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `pb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest } = useAuth();
  const [data, setData] = useState<AppDataState>(() => createDefaultAppState());
  const dataRef = useRef<AppDataState>(data);
  dataRef.current = data;

  const [loading, setLoading] = useState<boolean>(true);
  const [cloudLoadError, setCloudLoadError] = useState<string | null>(null);
  const [hasPendingV1Migration, setHasPendingV1Migration] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  const commitState = useCallback(
    (updater: (prev: AppDataState) => AppDataState): AppDataState => {
      const next = updater(dataRef.current);
      dataRef.current = next;
      setData(next);
      if (!user) {
        saveGuestState(next);
      }
      return next;
    },
    [user],
  );

  const hydrate = useCallback(async () => {
    setLoading(true);
    setCloudLoadError(null);
    try {
      setHasPendingV1Migration(Boolean(detectPendingV1Data(localStorage)));
    } catch {
      setHasPendingV1Migration(false);
    }

    if (user && supabase) {
      try {
        const cloudState = await loadSupabaseState(user.id, user.email ?? '');
        dataRef.current = cloudState;
        setData(cloudState);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load account data';
        setCloudLoadError(msg);
        pushToast(msg, 'error', {
          label: t(dataRef.current.profile.preferredLanguage, 'retry'),
          onClick: () => {
            void hydrate();
          },
        });
      }
    } else {
      const guestState = loadGuestState();
      dataRef.current = guestState;
      setData(guestState);
    }
    setLoading(false);
  }, [user, isGuest, pushToast]);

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

  const runCloudOp = useCallback(
    async (params: {
      optimistic: (prev: AppDataState) => AppDataState;
      rollback: (prev: AppDataState, snapshot: AppDataState) => AppDataState;
      cloudWork: (nextState: AppDataState) => Promise<void>;
      retryFn?: () => Promise<MutationResult>;
      failMessage?: string;
    }): Promise<MutationResult> => {
      const snapshot = dataRef.current;
      const next = commitState(params.optimistic);

      if (!user || !supabase) {
        return { ok: true };
      }

      try {
        await params.cloudWork(next);
        return { ok: true };
      } catch (err) {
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
      dataRef.current = fresh;
      setData(fresh);
      setHasPendingV1Migration(false);
      pushToast('Migrated PaisaBachao V1 data into your Supabase account.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'V1 migration failed', 'error');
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

  const updateProfile = async (patch: Partial<UserProfile>): Promise<MutationResult> =>
    runCloudOp({
      optimistic: (prev) => ({ ...prev, profile: { ...prev.profile, ...patch } }),
      rollback: (prev, snap) => ({ ...prev, profile: snap.profile }),
      cloudWork: async (next) => {
        const nextProfile = next.profile;
        const { error } = await supabase!
          .from('profiles')
          .update({
            name: nextProfile.name,
            avatar_url: nextProfile.avatarUrl,
            preferred_language: nextProfile.preferredLanguage,
            city: nextProfile.city || null,
            pin_code: nextProfile.pinCode || null,
            monthly_budget: nextProfile.monthlyBudget,
            monthly_income: nextProfile.monthlyIncome,
            approx_grocery_expense: nextProfile.approxGroceryExpense,
            family_size: nextProfile.familySize,
            preferred_platforms: nextProfile.preferredPlatforms,
            currency: nextProfile.currency,
            notifications: nextProfile.notifications,
            onboarding_completed: nextProfile.onboardingCompleted,
            onboarding_skipped: nextProfile.onboardingSkipped,
            updated_at: new Date().toISOString(),
          })
          .eq('id', user!.id);
        if (error) throw new Error(error.message);
      },
      retryFn: () => updateProfile(patch),
    });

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
    const entry: IncomeEntry = { ...income, id: uid() };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, incomes: [entry, ...prev.incomes] }),
      rollback: (prev) => ({ ...prev, incomes: prev.incomes.filter((i) => i.id !== entry.id) }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('incomes')
          .insert({
            user_id: user!.id,
            source: entry.source,
            amount: entry.amount,
            frequency: entry.frequency,
            received_date: entry.receivedDate,
            notes: entry.notes ?? null,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to save income');
        commitState((prev) => ({
          ...prev,
          incomes: prev.incomes.map((i) => (i.id === entry.id ? { ...i, id: row.id } : i)),
        }));
      },
      retryFn: () => addIncome(income),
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

  const buildExpenseCloudAdapter = useCallback((): ExpenseCloudAdapter | null => {
    if (!user || !supabase) return null;
    const sb = supabase;
    return {
      insertExpense: async (payload) => {
        const { data: row, error } = await sb
          .from('expenses')
          .insert(payload)
          .select('id')
          .single();
        return { id: row?.id ?? null, error: error?.message ?? null };
      },
      updateExpense: async (id, payload) => {
        const { data: rows, error } = await sb
          .from('expenses')
          .update(payload)
          .eq('id', id)
          .select('id');
        return { updated: Boolean(!error && rows && rows.length > 0), error: error?.message ?? null };
      },
      deleteExpense: async (id) => {
        const { data: rows, error } = await sb
          .from('expenses')
          .delete()
          .eq('id', id)
          .select('id');
        return { deleted: Boolean(!error && rows && rows.length > 0), error: error?.message ?? null };
      },
    };
  }, [user]);

  const applyExpensesState = useCallback(
    (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => {
      const next = {
        ...dataRef.current,
        expenses: updater(dataRef.current.expenses),
      };
      dataRef.current = next;
      setData(next);
    },
    [],
  );

  const persistGuestExpenses = useCallback(
    (expenses: ExpenseEntry[]) => {
      if (!user) {
        saveGuestState({ ...dataRef.current, expenses });
      }
    },
    [user],
  );

  const addExpense = async (expense: Omit<ExpenseEntry, 'id'>): Promise<MutationResult> => {
    const entry: ExpenseEntry = { ...expense, id: uid() };
    const result = await syncAddExpense({
      entry,
      userId: user?.id ?? null,
      familyGroupId: dataRef.current.familyGroup?.id ?? null,
      cloud: buildExpenseCloudAdapter(),
      applyState: applyExpensesState,
      persistGuest: persistGuestExpenses,
    });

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
    const result = await syncUpdateExpense({
      id,
      patch,
      previousExpenses: dataRef.current.expenses,
      userId: user?.id ?? null,
      familyGroupId: dataRef.current.familyGroup?.id ?? null,
      cloud: buildExpenseCloudAdapter(),
      applyState: applyExpensesState,
      persistGuest: persistGuestExpenses,
    });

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
    const result = await syncDeleteExpense({
      id,
      previousExpenses: dataRef.current.expenses,
      userId: user?.id ?? null,
      cloud: buildExpenseCloudAdapter(),
      applyState: applyExpensesState,
      persistGuest: persistGuestExpenses,
    });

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

  const addGoal = async (goal: Omit<SavingsGoal, 'id'>): Promise<MutationResult> => {
    const entry: SavingsGoal = { ...goal, id: uid() };
    return runCloudOp({
      optimistic: (prev) => ({ ...prev, goals: [entry, ...prev.goals] }),
      rollback: (prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== entry.id) }),
      cloudWork: async () => {
        const { data: row, error } = await supabase!
          .from('savings_goals')
          .insert({
            user_id: user!.id,
            title: entry.title,
            target_amount: entry.targetAmount,
            saved_amount: entry.savedAmount,
            target_date: entry.targetDate ?? null,
            status: entry.status,
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to add savings goal');
        commitState((prev) => ({
          ...prev,
          goals: prev.goals.map((g) => (g.id === entry.id ? { ...g, id: row.id } : g)),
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
        const { error } = await supabase!.from('store_configs').upsert(
          {
            user_id: user!.id,
            store_name: config.store,
            delivery_fee: config.deliveryFee,
            platform_fee: config.platformFee,
            min_order_amount: config.minOrderAmount,
            free_delivery_above: config.freeDeliveryAbove,
            discount_amount: config.discountAmount,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,store_name' },
        );
        if (error) throw new Error(error.message);
      },
      retryFn: () => upsertStoreConfig(config),
    });

  const upsertPriceQuote = async (
    quote: Omit<PriceQuoteItem, 'id' | 'checkedAt'>,
  ): Promise<MutationResult> => {
    const entry: PriceQuoteItem = {
      ...quote,
      id: uid(),
      checkedAt: new Date().toISOString(),
    };
    return runCloudOp({
      optimistic: (prev) => {
        const filtered = prev.priceQuotes.filter(
          (q) => !(q.itemId === quote.itemId && q.store === quote.store),
        );
        return { ...prev, priceQuotes: [entry, ...filtered] };
      },
      rollback: (prev, snap) => ({ ...prev, priceQuotes: snap.priceQuotes }),
      cloudWork: async () => {
        const { error: delErr } = await supabase!
          .from('price_quotes')
          .delete()
          .eq('user_id', user!.id)
          .eq('item_id', quote.itemId)
          .eq('store_name', quote.store);
        if (delErr) throw new Error(delErr.message);

        const { data: row, error } = await supabase!
          .from('price_quotes')
          .insert({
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
          })
          .select()
          .single();
        if (error || !row) throw new Error(error?.message || 'Failed to save quote');
        commitState((prev) => ({
          ...prev,
          priceQuotes: prev.priceQuotes.map((q) =>
            q.id === entry.id ? { ...q, id: row.id } : q,
          ),
        }));
      },
      retryFn: () => upsertPriceQuote(quote),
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
    const { data: row, error } = await supabase
      .from('family_groups')
      .insert({ name: name.trim(), owner_id: user.id, shared_monthly_budget: sharedMonthlyBudget })
      .select()
      .single();
    if (error) {
      pushToast(error.message, 'error');
      return;
    }
    if (row) {
      const fresh = await loadSupabaseState(user.id, user.email ?? '');
      dataRef.current = fresh;
      setData(fresh);
      pushToast('Family group created!', 'success');
    }
  };

  const updateFamilyBudget = async (sharedMonthlyBudget: number) => {
    if (!dataRef.current.familyGroup) return;
    if (user && supabase) {
      const { error } = await supabase
        .from('family_groups')
        .update({ shared_monthly_budget: sharedMonthlyBudget })
        .eq('id', dataRef.current.familyGroup.id);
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

  const createFamilyInvite = async (invitedEmail?: string): Promise<string> => {
    if (!user || !supabase || !dataRef.current.familyGroup) {
      throw new Error('Create a family group while signed in first.');
    }
    const code = `PB-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const { error } = await supabase.from('family_invites').insert({
      family_id: dataRef.current.familyGroup.id,
      invited_email: invitedEmail?.trim() || null,
      invite_code: code,
      created_by: user.id,
    });
    if (error) throw error;
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
    dataRef.current = fresh;
    setData(fresh);
    return code;
  };

  const acceptFamilyInvite = async (inviteCode: string) => {
    if (!user || !supabase) throw new Error('Sign in required to accept a family invite.');
    const { error } = await supabase.rpc('accept_family_invite', {
      invite_code_input: inviteCode.trim().toUpperCase(),
    });
    if (error) throw error;
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
    dataRef.current = fresh;
    setData(fresh);
    pushToast('Joined family group successfully!', 'success');
  };

  const removeFamilyMember = async (memberId: string) => {
    if (!user || !supabase) return;
    const { error } = await supabase.from('family_members').delete().eq('id', memberId);
    if (error) {
      pushToast(error.message, 'error');
      return;
    }
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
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
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'PaisaBachao V2.0',
      mode: user ? 'supabase-account' : 'guest-local',
      ...dataRef.current,
    };
    downloadTextFile(
      `paisabachao-export-${todayIso()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json',
    );
    pushToast('Personal data exported as JSON.', 'success');
  };

  const restoreFromBackupJson = async (jsonText: string) => {
    const parsed = JSON.parse(jsonText);
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray(parsed.expenses) &&
      typeof parsed.budget === 'number'
    ) {
      const converted = migrateV1ObjectToV2(parsed);
      dataRef.current = converted;
      setData(converted);
      if (!user) saveGuestState(converted);
      pushToast('Restored PaisaBachao V1 backup successfully.', 'success');
      return;
    }
    if (parsed && typeof parsed === 'object' && parsed.profile && Array.isArray(parsed.expenses)) {
      const defaults = createDefaultAppState();
      const restored: AppDataState = {
        ...defaults,
        ...parsed,
        profile: { ...defaults.profile, ...parsed.profile },
      };
      dataRef.current = restored;
      setData(restored);
      if (!user) saveGuestState(restored);
      pushToast('Restored PaisaBachao V2 backup successfully.', 'success');
      return;
    }
    throw new Error('Unrecognized backup JSON schema.');
  };

  return (
    <DataContext.Provider
      value={{
        data,
        loading,
        cloudLoadError,
        retryCloudLoad: hydrate,
        hasPendingV1Migration,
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
        deleteIncome,
        addExpense,
        updateExpense,
        deleteExpense,
        addGoal,
        updateGoalSaved,
        deleteGoal,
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
        removeFamilyMember,
        uploadBillImagePrivately,
        exportAllPersonalData,
        restoreFromBackupJson,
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
