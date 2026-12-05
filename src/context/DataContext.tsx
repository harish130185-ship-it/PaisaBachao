import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { supabase } from '@/lib/supabase';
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

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface DataContextValue {
  data: AppDataState;
  loading: boolean;
  hasPendingV1Migration: boolean;
  toasts: ToastMessage[];
  pushToast: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;
  migrateV1Now: () => Promise<void>;
  dismissV1Migration: () => void;
  updateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  addCategory: (name: string, monthlyLimit: number | null) => Promise<void>;
  updateCategoryLimit: (id: string, monthlyLimit: number | null) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  addIncome: (income: Omit<IncomeEntry, 'id'>) => Promise<void>;
  deleteIncome: (id: string) => Promise<void>;
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<void>;
  updateExpense: (id: string, patch: Partial<ExpenseEntry>) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  addGoal: (goal: Omit<SavingsGoal, 'id'>) => Promise<void>;
  updateGoalSaved: (id: string, savedAmount: number) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  createShoppingList: (name: string, isShared: boolean, cloneFromListId?: string) => Promise<void>;
  toggleShoppingListShare: (listId: string, isShared: boolean) => Promise<void>;
  deleteShoppingList: (listId: string) => Promise<void>;
  addShoppingItem: (item: Omit<ShoppingItem, 'id'>) => Promise<void>;
  toggleItemPurchased: (id: string) => Promise<void>;
  updateItemLocalPrice: (id: string, localShopPrice: number | null) => Promise<void>;
  deleteShoppingItem: (id: string) => Promise<void>;
  upsertStoreConfig: (config: StoreConfigItem) => Promise<void>;
  upsertPriceQuote: (quote: Omit<PriceQuoteItem, 'id' | 'checkedAt'>) => Promise<void>;
  deletePriceQuote: (id: string) => Promise<void>;
  addWishlistItem: (item: Omit<WishlistItem, 'id' | 'priceHistory' | 'lastCheckedAt'>) => Promise<void>;
  updateWishlistPrice: (id: string, newPrice: number, source?: string) => Promise<void>;
  toggleWishlistPause: (id: string) => Promise<void>;
  deleteWishlistItem: (id: string) => Promise<void>;
  addRechargePlan: (plan: Omit<RechargePlan, 'id' | 'lastVerified'>) => Promise<void>;
  deleteRechargePlan: (id: string) => Promise<void>;
  addOffer: (offer: Omit<OfferEntry, 'id' | 'lastVerifiedDate'>) => Promise<void>;
  deleteOffer: (id: string) => Promise<void>;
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
  const [loading, setLoading] = useState<boolean>(true);
  const [hasPendingV1Migration, setHasPendingV1Migration] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((text: string, type: ToastMessage['type'] = 'info') => {
    const id = uid();
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const persistGuestIfNeeded = useCallback(
    (next: AppDataState) => {
      if (!user) {
        saveGuestState(next);
      }
    },
    [user],
  );

  useEffect(() => {
    let active = true;

    async function hydrate() {
      setLoading(true);
      try {
        setHasPendingV1Migration(Boolean(detectPendingV1Data(localStorage)));
      } catch {
        setHasPendingV1Migration(false);
      }

      if (user && supabase) {
        try {
          const cloudState = await loadSupabaseState(user.id, user.email ?? '');
          if (active) setData(cloudState);
        } catch (err) {
          if (active) {
            pushToast(err instanceof Error ? err.message : 'Failed to load account data', 'error');
          }
        }
      } else {
        const guestState = loadGuestState();
        if (active) setData(guestState);
      }
      if (active) setLoading(false);
    }

    hydrate();
    return () => {
      active = false;
    };
  }, [user, isGuest, pushToast]);

  const migrateV1Now = async () => {
    const migrated = runSafeBrowserV1Migration(localStorage);
    if (!migrated) {
      pushToast('No valid V1 data found to migrate.', 'info');
      setHasPendingV1Migration(false);
      return;
    }

    if (!user || !supabase) {
      const merged: AppDataState = {
        ...data,
        profile: {
          ...data.profile,
          monthlyBudget: migrated.profile.monthlyBudget,
          preferredLanguage: migrated.profile.preferredLanguage,
          familySize: migrated.profile.familySize,
        },
        expenses: [...migrated.expenses, ...data.expenses],
        shoppingItems: [...data.shoppingItems, ...migrated.shoppingItems],
        priceQuotes: [...data.priceQuotes, ...migrated.priceQuotes],
        storeConfigs: migrated.storeConfigs,
        wishlist: [...data.wishlist, ...migrated.wishlist],
        rechargePlans: [...data.rechargePlans, ...migrated.rechargePlans],
        offers: [...data.offers, ...migrated.offers],
        localFamilyLabels: Array.from(new Set([...data.localFamilyLabels, ...migrated.localFamilyLabels])),
      };
      setData(merged);
      saveGuestState(merged);
      setHasPendingV1Migration(false);
      pushToast('Safely migrated PaisaBachao V1 data (backup kept in browser).', 'success');
      return;
    }

    // Authenticated Supabase migration
    try {
      const defaultListId = data.shoppingLists[0]?.id;
      await supabase
        .from('profiles')
        .update({
          monthly_budget: migrated.profile.monthlyBudget,
          preferred_language: migrated.profile.preferredLanguage,
          family_size: migrated.profile.familySize,
        })
        .eq('id', user.id);

      if (migrated.expenses.length > 0) {
        await supabase.from('expenses').insert(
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
      }

      if (defaultListId && migrated.shoppingItems.length > 0) {
        const oldToNewItemId = new Map<string, string>();
        for (const item of migrated.shoppingItems) {
          const { data: insertedItem } = await supabase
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
          await supabase.from('price_quotes').insert(quotesToInsert);
        }
      }

      const fresh = await loadSupabaseState(user.id, user.email ?? '');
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

  const updateProfile = async (patch: Partial<UserProfile>) => {
    const nextProfile = { ...data.profile, ...patch };
    const next = { ...data, profile: nextProfile };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { error } = await supabase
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
        .eq('id', user.id);
      if (error) pushToast(error.message, 'error');
    }
  };

  const addCategory = async (name: string, monthlyLimit: number | null) => {
    const clean = name.trim();
    if (!clean) return;
    const optimistic: ExpenseCategory = {
      id: uid(),
      name: clean,
      monthlyLimit,
      isDefault: false,
    };
    const next = { ...data, categories: [...data.categories, optimistic] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row, error } = await supabase
        .from('expense_categories')
        .insert({ user_id: user.id, name: clean, monthly_limit: monthlyLimit, is_default: false })
        .select()
        .single();
      if (error) {
        pushToast(error.message, 'error');
      } else if (row) {
        setData((prev) => ({
          ...prev,
          categories: prev.categories.map((c) => (c.id === optimistic.id ? { ...c, id: row.id } : c)),
        }));
      }
    }
  };

  const updateCategoryLimit = async (id: string, monthlyLimit: number | null) => {
    const next = {
      ...data,
      categories: data.categories.map((c) => (c.id === id ? { ...c, monthlyLimit } : c)),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('expense_categories').update({ monthly_limit: monthlyLimit }).eq('id', id);
    }
  };

  const deleteCategory = async (id: string) => {
    const next = {
      ...data,
      categories: data.categories.filter((c) => c.id !== id),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('expense_categories').delete().eq('id', id);
    }
  };

  const addIncome = async (income: Omit<IncomeEntry, 'id'>) => {
    const entry: IncomeEntry = { ...income, id: uid() };
    const next = { ...data, incomes: [entry, ...data.incomes] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row, error } = await supabase
        .from('incomes')
        .insert({
          user_id: user.id,
          source: entry.source,
          amount: entry.amount,
          frequency: entry.frequency,
          received_date: entry.receivedDate,
          notes: entry.notes ?? null,
        })
        .select()
        .single();
      if (error) pushToast(error.message, 'error');
      else if (row) {
        setData((prev) => ({
          ...prev,
          incomes: prev.incomes.map((i) => (i.id === entry.id ? { ...i, id: row.id } : i)),
        }));
      }
    }
  };

  const deleteIncome = async (id: string) => {
    const next = { ...data, incomes: data.incomes.filter((i) => i.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('incomes').delete().eq('id', id);
    }
  };

  const addExpense = async (expense: Omit<ExpenseEntry, 'id'>) => {
    const entry: ExpenseEntry = { ...expense, id: uid() };
    const next = { ...data, expenses: [entry, ...data.expenses] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row, error } = await supabase
        .from('expenses')
        .insert({
          user_id: user.id,
          family_id: entry.visibility === 'family' ? (data.familyGroup?.id ?? null) : null,
          visibility: entry.visibility,
          description: entry.description,
          amount: entry.amount,
          category: entry.category,
          member_label: entry.memberLabel,
          expense_date: entry.date,
          is_recurring: entry.isRecurring,
          recurrence_interval: entry.recurrenceInterval ?? null,
          next_due_date: entry.nextDueDate ?? null,
          bill_storage_path: entry.billStoragePath ?? null,
          notes: entry.notes ?? null,
        })
        .select()
        .single();
      if (error) pushToast(error.message, 'error');
      else if (row) {
        setData((prev) => ({
          ...prev,
          expenses: prev.expenses.map((e) => (e.id === entry.id ? { ...e, id: row.id } : e)),
        }));
      }
    }
  };

  const updateExpense = async (id: string, patch: Partial<ExpenseEntry>) => {
    const next = {
      ...data,
      expenses: data.expenses.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase
        .from('expenses')
        .update({
          description: patch.description,
          amount: patch.amount,
          category: patch.category,
          member_label: patch.memberLabel,
          expense_date: patch.date,
          visibility: patch.visibility,
          is_recurring: patch.isRecurring,
          recurrence_interval: patch.recurrenceInterval,
          next_due_date: patch.nextDueDate,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);
    }
  };

  const deleteExpense = async (id: string) => {
    const next = { ...data, expenses: data.expenses.filter((e) => e.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('expenses').delete().eq('id', id);
    }
  };

  const addGoal = async (goal: Omit<SavingsGoal, 'id'>) => {
    const entry: SavingsGoal = { ...goal, id: uid() };
    const next = { ...data, goals: [entry, ...data.goals] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row } = await supabase
        .from('savings_goals')
        .insert({
          user_id: user.id,
          title: entry.title,
          target_amount: entry.targetAmount,
          saved_amount: entry.savedAmount,
          target_date: entry.targetDate ?? null,
          status: entry.status,
        })
        .select()
        .single();
      if (row) {
        setData((prev) => ({
          ...prev,
          goals: prev.goals.map((g) => (g.id === entry.id ? { ...g, id: row.id } : g)),
        }));
      }
    }
  };

  const updateGoalSaved = async (id: string, savedAmount: number) => {
    const next = {
      ...data,
      goals: data.goals.map((g) =>
        g.id === id
          ? {
              ...g,
              savedAmount,
              status: savedAmount >= g.targetAmount ? ('completed' as const) : ('active' as const),
            }
          : g,
      ),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const target = next.goals.find((g) => g.id === id);
      await supabase
        .from('savings_goals')
        .update({ saved_amount: savedAmount, status: target?.status ?? 'active' })
        .eq('id', id);
    }
  };

  const deleteGoal = async (id: string) => {
    const next = { ...data, goals: data.goals.filter((g) => g.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('savings_goals').delete().eq('id', id);
    }
  };

  const createShoppingList = async (name: string, isShared: boolean, cloneFromListId?: string) => {
    const newList: ShoppingList = {
      id: uid(),
      name: name.trim() || 'New List',
      isShared,
      familyId: isShared ? (data.familyGroup?.id ?? null) : null,
      createdAt: todayIso(),
    };

    const clonedItems: ShoppingItem[] = cloneFromListId
      ? data.shoppingItems
          .filter((it) => it.listId === cloneFromListId)
          .map((it) => ({ ...it, id: uid(), listId: newList.id, purchased: false }))
      : [];

    const next = {
      ...data,
      shoppingLists: [...data.shoppingLists, newList],
      shoppingItems: [...data.shoppingItems, ...clonedItems],
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row } = await supabase
        .from('shopping_lists')
        .insert({
          user_id: user.id,
          name: newList.name,
          is_shared: isShared,
          family_id: newList.familyId,
        })
        .select()
        .single();
      if (row) {
        const realId = row.id;
        if (clonedItems.length > 0) {
          await supabase.from('shopping_items').insert(
            clonedItems.map((it) => ({
              list_id: realId,
              user_id: user.id,
              name: it.name,
              quantity: it.quantity,
              unit: it.unit,
              preferred_brand: it.preferredBrand ?? null,
              is_custom: it.isCustom,
              purchased: false,
              local_shop_price: it.localShopPrice ?? null,
            })),
          );
        }
        const fresh = await loadSupabaseState(user.id, user.email ?? '');
        setData(fresh);
      }
    }
  };

  const toggleShoppingListShare = async (listId: string, isShared: boolean) => {
    const familyId = isShared ? (data.familyGroup?.id ?? null) : null;
    const next = {
      ...data,
      shoppingLists: data.shoppingLists.map((l) =>
        l.id === listId ? { ...l, isShared, familyId } : l,
      ),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase
        .from('shopping_lists')
        .update({ is_shared: isShared, family_id: familyId })
        .eq('id', listId);
    }
  };

  const deleteShoppingList = async (listId: string) => {
    if (data.shoppingLists.length <= 1) {
      pushToast('Keep at least one shopping list.', 'info');
      return;
    }
    const next = {
      ...data,
      shoppingLists: data.shoppingLists.filter((l) => l.id !== listId),
      shoppingItems: data.shoppingItems.filter((it) => it.listId !== listId),
    };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('shopping_lists').delete().eq('id', listId);
    }
  };

  const addShoppingItem = async (item: Omit<ShoppingItem, 'id'>) => {
    const entry: ShoppingItem = { ...item, id: uid() };
    const next = { ...data, shoppingItems: [...data.shoppingItems, entry] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row, error } = await supabase
        .from('shopping_items')
        .insert({
          list_id: entry.listId,
          user_id: user.id,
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
      if (error) pushToast(error.message, 'error');
      else if (row) {
        setData((prev) => ({
          ...prev,
          shoppingItems: prev.shoppingItems.map((it) => (it.id === entry.id ? { ...it, id: row.id } : it)),
        }));
      }
    }
  };

  const toggleItemPurchased = async (id: string) => {
    const current = data.shoppingItems.find((it) => it.id === id);
    if (!current) return;
    const nextPurchased = !current.purchased;
    const next = {
      ...data,
      shoppingItems: data.shoppingItems.map((it) =>
        it.id === id ? { ...it, purchased: nextPurchased } : it,
      ),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('shopping_items').update({ purchased: nextPurchased }).eq('id', id);
    }
  };

  const updateItemLocalPrice = async (id: string, localShopPrice: number | null) => {
    const next = {
      ...data,
      shoppingItems: data.shoppingItems.map((it) =>
        it.id === id ? { ...it, localShopPrice } : it,
      ),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('shopping_items').update({ local_shop_price: localShopPrice }).eq('id', id);
    }
  };

  const deleteShoppingItem = async (id: string) => {
    const next = {
      ...data,
      shoppingItems: data.shoppingItems.filter((it) => it.id !== id),
      priceQuotes: data.priceQuotes.filter((q) => q.itemId !== id),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('shopping_items').delete().eq('id', id);
    }
  };

  const upsertStoreConfig = async (config: StoreConfigItem) => {
    const exists = data.storeConfigs.some((c) => c.store === config.store);
    const nextConfigs = exists
      ? data.storeConfigs.map((c) => (c.store === config.store ? config : c))
      : [...data.storeConfigs, config];
    const next = { ...data, storeConfigs: nextConfigs };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('store_configs').upsert(
        {
          user_id: user.id,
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
    }
  };

  const upsertPriceQuote = async (quote: Omit<PriceQuoteItem, 'id' | 'checkedAt'>) => {
    const entry: PriceQuoteItem = {
      ...quote,
      id: uid(),
      checkedAt: new Date().toISOString(),
    };
    const filtered = data.priceQuotes.filter(
      (q) => !(q.itemId === quote.itemId && q.store === quote.store),
    );
    const next = { ...data, priceQuotes: [entry, ...filtered] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase
        .from('price_quotes')
        .delete()
        .eq('user_id', user.id)
        .eq('item_id', quote.itemId)
        .eq('store_name', quote.store);
      const { data: row } = await supabase
        .from('price_quotes')
        .insert({
          user_id: user.id,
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
      if (row) {
        setData((prev) => ({
          ...prev,
          priceQuotes: prev.priceQuotes.map((q) => (q.id === entry.id ? { ...q, id: row.id } : q)),
        }));
      }
    }
  };

  const deletePriceQuote = async (id: string) => {
    const next = { ...data, priceQuotes: data.priceQuotes.filter((q) => q.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('price_quotes').delete().eq('id', id);
    }
  };

  const addWishlistItem = async (
    item: Omit<WishlistItem, 'id' | 'priceHistory' | 'lastCheckedAt'>,
  ) => {
    const now = new Date().toISOString();
    const entry: WishlistItem = {
      ...item,
      id: uid(),
      priceHistory: [{ price: item.currentPrice, date: todayIso(), source: item.dataSource }],
      lastCheckedAt: now,
    };
    const next = { ...data, wishlist: [entry, ...data.wishlist] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row } = await supabase
        .from('wishlist_items')
        .insert({
          user_id: user.id,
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
      if (row) {
        setData((prev) => ({
          ...prev,
          wishlist: prev.wishlist.map((w) => (w.id === entry.id ? { ...w, id: row.id } : w)),
        }));
      }
    }
  };

  const updateWishlistPrice = async (id: string, newPrice: number, source = 'Manual price update') => {
    const target = data.wishlist.find((w) => w.id === id);
    if (!target) return;
    const nextHistory = [
      ...target.priceHistory,
      { price: newPrice, date: todayIso(), source },
    ];
    const now = new Date().toISOString();
    const next = {
      ...data,
      wishlist: data.wishlist.map((w) =>
        w.id === id
          ? { ...w, currentPrice: newPrice, priceHistory: nextHistory, lastCheckedAt: now }
          : w,
      ),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase
        .from('wishlist_items')
        .update({ current_price: newPrice, price_history: nextHistory, last_checked_at: now })
        .eq('id', id);
    }
  };

  const toggleWishlistPause = async (id: string) => {
    const target = data.wishlist.find((w) => w.id === id);
    if (!target) return;
    const nextPaused = !target.isPaused;
    const next = {
      ...data,
      wishlist: data.wishlist.map((w) => (w.id === id ? { ...w, isPaused: nextPaused } : w)),
    };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      await supabase.from('wishlist_items').update({ is_paused: nextPaused }).eq('id', id);
    }
  };

  const deleteWishlistItem = async (id: string) => {
    const next = { ...data, wishlist: data.wishlist.filter((w) => w.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('wishlist_items').delete().eq('id', id);
    }
  };

  const addRechargePlan = async (plan: Omit<RechargePlan, 'id' | 'lastVerified'>) => {
    const entry: RechargePlan = {
      ...plan,
      id: uid(),
      lastVerified: todayIso(),
      isUserPlan: true,
    };
    const next = { ...data, rechargePlans: [entry, ...data.rechargePlans] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row } = await supabase
        .from('recharge_plans')
        .insert({
          user_id: user.id,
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
      if (row) {
        setData((prev) => ({
          ...prev,
          rechargePlans: prev.rechargePlans.map((p) => (p.id === entry.id ? { ...p, id: row.id } : p)),
        }));
      }
    }
  };

  const deleteRechargePlan = async (id: string) => {
    const next = { ...data, rechargePlans: data.rechargePlans.filter((p) => p.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('recharge_plans').delete().eq('id', id);
    }
  };

  const addOffer = async (offer: Omit<OfferEntry, 'id' | 'lastVerifiedDate'>) => {
    const entry: OfferEntry = {
      ...offer,
      id: uid(),
      lastVerifiedDate: todayIso(),
    };
    const next = { ...data, offers: [entry, ...data.offers] };
    setData(next);
    persistGuestIfNeeded(next);

    if (user && supabase) {
      const { data: row } = await supabase
        .from('offers')
        .insert({
          user_id: user.id,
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
      if (row) {
        setData((prev) => ({
          ...prev,
          offers: prev.offers.map((o) => (o.id === entry.id ? { ...o, id: row.id } : o)),
        }));
      }
    }
  };

  const deleteOffer = async (id: string) => {
    const next = { ...data, offers: data.offers.filter((o) => o.id !== id) };
    setData(next);
    persistGuestIfNeeded(next);
    if (user && supabase) {
      await supabase.from('offers').delete().eq('id', id);
    }
  };

  const addLocalFamilyMember = (name: string) => {
    const clean = name.trim();
    if (!clean || data.localFamilyLabels.includes(clean)) return;
    const next = { ...data, localFamilyLabels: [...data.localFamilyLabels, clean] };
    setData(next);
    persistGuestIfNeeded(next);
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
      setData(fresh);
      pushToast('Family group created!', 'success');
    }
  };

  const updateFamilyBudget = async (sharedMonthlyBudget: number) => {
    if (!data.familyGroup) return;
    if (user && supabase) {
      const { error } = await supabase
        .from('family_groups')
        .update({ shared_monthly_budget: sharedMonthlyBudget })
        .eq('id', data.familyGroup.id);
      if (error) {
        pushToast(error.message, 'error');
        return;
      }
      setData((prev) =>
        prev.familyGroup
          ? { ...prev, familyGroup: { ...prev.familyGroup, sharedMonthlyBudget } }
          : prev,
      );
      pushToast('Shared household budget updated.', 'success');
    }
  };

  const createFamilyInvite = async (invitedEmail?: string): Promise<string> => {
    if (!user || !supabase || !data.familyGroup) {
      throw new Error('Create a family group while signed in first.');
    }
    const code = `PB-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const { error } = await supabase.from('family_invites').insert({
      family_id: data.familyGroup.id,
      invited_email: invitedEmail?.trim() || null,
      invite_code: code,
      created_by: user.id,
    });
    if (error) throw error;
    const fresh = await loadSupabaseState(user.id, user.email ?? '');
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
      ...data,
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
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.expenses) && typeof parsed.budget === 'number') {
      // V1 backup format
      const converted = migrateV1ObjectToV2(parsed);
      setData(converted);
      persistGuestIfNeeded(converted);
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
      setData(restored);
      persistGuestIfNeeded(restored);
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
