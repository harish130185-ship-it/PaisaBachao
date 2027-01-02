import { supabase } from './supabase';
import {
  V2_GUEST_STORAGE_KEY,
  createDefaultAppState,
} from './migrationV1';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_STORES,
  type AppDataState,
  type BackupHistoryRecord,
  type BackupSettings,
  type BillHistoryEntry,
  type BillReminder,
  type ExpenseCategory,
  type ExpenseEntry,
  type FamilyGroup,
  type FinanceAccount,
  type IncomeEntry,
  type OfferEntry,
  type PriceQuoteItem,
  type ProductPriceHistoryEntry,
  type RechargePlan,
  type RecurringRule,
  type SavedBasketComparison,
  type SavingsGoal,
  type ShoppingItem,
  type ShoppingList,
  type StoreConfigItem,
  type ThemeMode,
  type UdharEntry,
  type UserProfile,
  type WishlistItem,
} from '@/types/domain';
import { DEFAULT_TIMEZONE, sortExpensesLatestFirst, todayIso } from './format';
import { isCacheOwnedByUser } from './accountIsolation';
import { loadScopedUiPrefs, loadUserScopedCache, saveUserScopedCache } from './offlineSync';

export function loadGuestState(): AppDataState {
  try {
    const raw = localStorage.getItem(V2_GUEST_STORAGE_KEY);
    if (!raw) return createDefaultAppState();
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    const defaults = createDefaultAppState();
    const scopedPrefs = loadScopedUiPrefs('guest');

    // Merge any new default categories seamlessly without duplicates
    const existingCatNames = new Set((parsed.categories ?? []).map((c) => c.name));
    const mergedCategories = parsed.categories?.length
      ? [
          ...parsed.categories,
          ...defaults.categories.filter((dc) => !existingCatNames.has(dc.name)),
        ]
      : defaults.categories;

    // Merge new default stores (Swiggy Instamart, DMart) cleanly
    const existingStoreNames = new Set((parsed.storeConfigs ?? []).map((s) => s.store));
    const mergedStores = parsed.storeConfigs?.length
      ? [
          ...parsed.storeConfigs,
          ...defaults.storeConfigs.filter((ds) => !existingStoreNames.has(ds.store)),
        ]
      : defaults.storeConfigs;

    const guestProfile = {
      ...defaults.profile,
      ...(parsed.profile ?? {}),
      ...scopedPrefs,
      notifications: {
        ...defaults.profile.notifications,
        ...(parsed.profile?.notifications ?? {}),
      },
      monthlyBudgets: {
        ...defaults.profile.monthlyBudgets,
        ...(parsed.profile?.monthlyBudgets ?? {}),
        ...(scopedPrefs.monthlyBudgets ?? {}),
      },
    };
    const guestTz = guestProfile.timezone || DEFAULT_TIMEZONE;

    return {
      ...defaults,
      ...parsed,
      profile: guestProfile,
      expenses: sortExpensesLatestFirst(parsed.expenses ?? [], guestTz),
      categories: mergedCategories,
      billReminders: parsed.billReminders ?? scopedPrefs.billReminders ?? [],
      billHistory: parsed.billHistory ?? scopedPrefs.billHistory ?? [],
      savedComparisons: parsed.savedComparisons ?? scopedPrefs.savedComparisons ?? [],
      priceHistory: parsed.priceHistory ?? scopedPrefs.priceHistory ?? [],
      shoppingLists: parsed.shoppingLists?.length ? parsed.shoppingLists : defaults.shoppingLists,
      storeConfigs: mergedStores,
      localFamilyLabels: parsed.localFamilyLabels?.length ? parsed.localFamilyLabels : defaults.localFamilyLabels,
    };
  } catch {
    return createDefaultAppState();
  }
}

export function saveGuestState(state: AppDataState): void {
  try {
    localStorage.setItem(V2_GUEST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors gracefully
  }
}

export interface AuthProfileMeta {
  fullName?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  picture?: string | null;
}

const PLACEHOLDER_PROFILE_NAMES = new Set([
  '',
  'guest',
  'guest household',
  'paisabachao user',
]);

export function resolveAccountDisplayName(params: {
  profileName?: string | null;
  fullName?: string | null;
  name?: string | null;
  email?: string | null;
}): string {
  const clean = (val?: string | null): string => (typeof val === 'string' ? val.trim() : '');
  const isRealName = (val: string): boolean =>
    Boolean(val) && !PLACEHOLDER_PROFILE_NAMES.has(val.toLowerCase());

  const profileName = clean(params.profileName);
  if (isRealName(profileName)) return profileName;

  const metaFullName = clean(params.fullName);
  if (isRealName(metaFullName)) return metaFullName;

  const metaName = clean(params.name);
  if (isRealName(metaName)) return metaName;

  const email = clean(params.email);
  if (email) {
    const prefix = email.split('@')[0]?.trim();
    if (prefix) return prefix;
  }

  return 'PaisaBachao User';
}

export function resolveAccountAvatarUrl(params: {
  profileAvatarUrl?: string | null;
  metadataAvatarUrl?: string | null;
  metadataPicture?: string | null;
}): string | null {
  const clean = (val?: string | null): string | null => {
    const trimmed = typeof val === 'string' ? val.trim() : '';
    return trimmed || null;
  };
  return (
    clean(params.profileAvatarUrl) ??
    clean(params.metadataAvatarUrl) ??
    clean(params.metadataPicture) ??
    null
  );
}

export async function loadSupabaseState(
  userId: string,
  email: string,
  meta?: AuthProfileMeta,
  opts?: { skipCacheSave?: boolean },
): Promise<AppDataState> {
  if (!supabase) return createDefaultAppState();
  const defaults = createDefaultAppState();
  const scopedPrefs = loadScopedUiPrefs(userId);

  // If offline right now, return verified user-scoped cached snapshot if available
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = loadUserScopedCache(userId);
    if (isCacheOwnedByUser(cached, userId)) return cached;
  }

  const { data: existingProfile, error: profileReadError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (profileReadError) {
    const cached = loadUserScopedCache(userId);
    if (isCacheOwnedByUser(cached, userId) && /failed to fetch|network/i.test(profileReadError.message)) {
      return cached;
    }
    throw new Error(
      `Profile read failed (${profileReadError.message}). Check Supabase SQL migrations 0001-0005.`,
    );
  }

  let profileRow = existingProfile;
  if (!profileRow) {
    const initialName = resolveAccountDisplayName({
      fullName: meta?.fullName,
      name: meta?.name,
      email,
    });
    const initialAvatar = resolveAccountAvatarUrl({
      metadataAvatarUrl: meta?.avatarUrl,
      metadataPicture: meta?.picture,
    });
    const { data: inserted, error: profileInsertError } = await supabase
      .from('profiles')
      .upsert({
        id: userId,
        email,
        name: initialName,
        avatar_url: initialAvatar,
      })
      .select()
      .single();
    if (profileInsertError) {
      throw new Error(`Profile setup failed (${profileInsertError.message}).`);
    }
    profileRow = inserted;
  }

const isMissingTableErr = (err: { message?: string; code?: string } | null | undefined): boolean =>
  Boolean(
    err &&
      (err.code === '42P01' ||
        err.code === 'PGRST205' ||
        /relation .* does not exist|could not find the table/i.test(err.message ?? '')),
  );

  const [
    catRes,
    incRes,
    expRes,
    goalRes,
    listRes,
    itemRes,
    storeRes,
    quoteRes,
    wishRes,
    planRes,
    offerRes,
    famMemRes,
    billRemRes,
    billHistRes,
    savedCompRes,
    accountsRes,
    udharRes,
    recurringRes,
    priceHistRes,
    backupConnRes,
    backupLogsRes,
  ] = await Promise.all([
    supabase.from('expense_categories').select('*').eq('user_id', userId),
    supabase.from('incomes').select('*').eq('user_id', userId).order('received_date', { ascending: false }),
    supabase
      .from('expenses')
      .select('*')
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase.from('savings_goals').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('shopping_lists').select('*').order('created_at', { ascending: true }),
    supabase.from('shopping_items').select('*').order('created_at', { ascending: true }),
    supabase.from('store_configs').select('*').eq('user_id', userId),
    supabase.from('price_quotes').select('*').eq('user_id', userId).order('checked_at', { ascending: false }),
    supabase.from('wishlist_items').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('recharge_plans').select('*').eq('user_id', userId),
    supabase.from('offers').select('*').eq('user_id', userId),
    supabase.from('family_members').select('*'),
    // Optional V3 tables (0005)
    supabase.from('bill_reminders').select('*').eq('user_id', userId).order('due_date', { ascending: true }),
    supabase.from('bill_records').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('saved_basket_comparisons').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    // Optional V4 tables (0006): owner-scoped
    supabase.from('finance_accounts').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
    supabase.from('udhar_entries').select('*').eq('user_id', userId).order('entry_date', { ascending: false }),
    supabase.from('recurring_rules').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    // Optional V4.2 table (0008): durable grocery price history
    supabase.from('product_price_history').select('*').eq('user_id', userId).order('checked_at', { ascending: false }).limit(120),
    // Optional V4 backup metadata (0006)
    supabase.from('backup_connections').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('backup_logs').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
  ]);

  const optionalRealErrors = [
    billRemRes.error && !isMissingTableErr(billRemRes.error) ? billRemRes.error : null,
    billHistRes.error && !isMissingTableErr(billHistRes.error) ? billHistRes.error : null,
    savedCompRes.error && !isMissingTableErr(savedCompRes.error) ? savedCompRes.error : null,
    accountsRes.error && !isMissingTableErr(accountsRes.error) ? accountsRes.error : null,
    udharRes.error && !isMissingTableErr(udharRes.error) ? udharRes.error : null,
    recurringRes.error && !isMissingTableErr(recurringRes.error) ? recurringRes.error : null,
    priceHistRes.error && !isMissingTableErr(priceHistRes.error) ? priceHistRes.error : null,
    backupConnRes.error && !isMissingTableErr(backupConnRes.error) ? backupConnRes.error : null,
    backupLogsRes.error && !isMissingTableErr(backupLogsRes.error) ? backupLogsRes.error : null,
  ].filter(Boolean);

  const queryErrors = [
    catRes.error,
    incRes.error,
    expRes.error,
    goalRes.error,
    listRes.error,
    itemRes.error,
    storeRes.error,
    quoteRes.error,
    wishRes.error,
    planRes.error,
    offerRes.error,
    famMemRes.error,
    ...optionalRealErrors,
  ].filter(Boolean);

  if (queryErrors.length > 0) {
    throw new Error(queryErrors[0]?.message || 'Failed to load cloud data from Supabase.');
  }

  let categories: ExpenseCategory[] = (catRes.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    monthlyLimit: c.monthly_limit !== null ? Number(c.monthly_limit) : null,
    isDefault: Boolean(c.is_default),
    clientMutationId: c.client_mutation_id ?? undefined,
  }));

  if (categories.length === 0) {
    const { data: seededCats, error: seedCatError } = await supabase
      .from('expense_categories')
      .insert(DEFAULT_CATEGORIES.map((name) => ({ user_id: userId, name, is_default: true })))
      .select();
    if (seedCatError) {
      throw new Error(`Failed to initialize default categories (${seedCatError.message}).`);
    }
    categories = (seededCats ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      monthlyLimit: null,
      isDefault: true,
    }));
  }

  let shoppingLists: ShoppingList[] = (listRes.data ?? []).map((l) => ({
    id: l.id,
    name: l.name,
    isShared: Boolean(l.is_shared),
    familyId: l.family_id,
    clientMutationId: l.client_mutation_id ?? undefined,
    createdAt: l.created_at?.slice(0, 10) || todayIso(),
  }));

  if (shoppingLists.length === 0) {
    const { data: createdList, error: createListError } = await supabase
      .from('shopping_lists')
      .insert({ user_id: userId, name: 'Monthly Household Groceries', is_shared: false })
      .select()
      .single();
    if (createListError) {
      throw new Error(`Failed to create default shopping list (${createListError.message}).`);
    }
    if (createdList) {
      shoppingLists = [
        {
          id: createdList.id,
          name: createdList.name,
          isShared: false,
          familyId: null,
          createdAt: createdList.created_at?.slice(0, 10) || todayIso(),
        },
      ];
    }
  }

  const storeMap = new Map<string, StoreConfigItem>(
    DEFAULT_STORES.map((store) => [
      store,
      {
        store,
        deliveryFee: 0,
        platformFee: 0,
        handlingFee: 0,
        minOrderAmount: 0,
        freeDeliveryAbove: null,
        discountAmount: 0,
        couponCode: null,
        couponMinOrder: null,
        couponPercent: null,
        couponMaxDiscount: null,
        membershipFreeDelivery: false,
        membershipNote: '',
      },
    ]),
  );
  for (const s of storeRes.data ?? []) {
    storeMap.set(s.store_name, {
      store: s.store_name,
      deliveryFee: Number(s.delivery_fee || 0),
      platformFee: Number(s.platform_fee || 0),
      handlingFee: Number(s.handling_fee || 0),
      minOrderAmount: Number(s.min_order_amount || 0),
      freeDeliveryAbove: s.free_delivery_above !== null ? Number(s.free_delivery_above) : null,
      discountAmount: Number(s.discount_amount || 0),
      couponCode: s.coupon_code ?? null,
      couponMinOrder: s.coupon_min_order !== null && s.coupon_min_order !== undefined ? Number(s.coupon_min_order) : null,
      couponPercent: s.coupon_percent !== null && s.coupon_percent !== undefined ? Number(s.coupon_percent) : null,
      couponMaxDiscount: s.coupon_max_discount !== null && s.coupon_max_discount !== undefined ? Number(s.coupon_max_discount) : null,
      membershipFreeDelivery: Boolean(s.membership_free_delivery),
      membershipNote: s.membership_note ?? '',
    });
  }

  let familyGroup: FamilyGroup | null = null;
  const membersList = famMemRes.data ?? [];
  if (membersList.length > 0) {
    const familyId = membersList[0].family_id;
    const [{ data: groupRow }, { data: invitesRows }] = await Promise.all([
      supabase.from('family_groups').select('*').eq('id', familyId).maybeSingle(),
      supabase.from('family_invites').select('*').eq('family_id', familyId),
    ]);

    if (groupRow) {
      familyGroup = {
        id: groupRow.id,
        name: groupRow.name,
        ownerId: groupRow.owner_id,
        sharedMonthlyBudget: Number(groupRow.shared_monthly_budget || 25000),
        members: membersList
          .filter((m) => m.family_id === familyId)
          .map((m) => ({
            id: m.id,
            familyId: m.family_id,
            userId: m.user_id,
            displayName: m.display_name,
            role: m.role,
            allowanceLimit: m.allowance_limit !== null && m.allowance_limit !== undefined ? Number(m.allowance_limit) : null,
            joinedAt: m.joined_at,
          })),
        invites: (invitesRows ?? []).map((inv) => ({
          id: inv.id,
          familyId: inv.family_id,
          invitedEmail: inv.invited_email,
          inviteCode: inv.invite_code,
          role: inv.role || 'member',
          status: inv.status,
          expiresAt: inv.expires_at,
        })),
      };
    }
  }

  const dbMonthlyBudgets =
    profileRow?.monthly_budgets && typeof profileRow.monthly_budgets === 'object'
      ? (profileRow.monthly_budgets as Record<string, number>)
      : {};

  const profile: UserProfile = {
    id: userId,
    email: profileRow?.email || email,
    name: resolveAccountDisplayName({
      profileName: profileRow?.name,
      fullName: meta?.fullName,
      name: meta?.name,
      email: profileRow?.email || email,
    }),
    avatarUrl: resolveAccountAvatarUrl({
      profileAvatarUrl: profileRow?.avatar_url,
      metadataAvatarUrl: meta?.avatarUrl,
      metadataPicture: meta?.picture,
    }),
    preferredLanguage: profileRow?.preferred_language || 'en',
    city: profileRow?.city || '',
    pinCode: profileRow?.pin_code || '',
    monthlyBudget: Number(profileRow?.monthly_budget ?? 25000),
    monthlyIncome:
      profileRow?.monthly_income !== null && profileRow?.monthly_income !== undefined
        ? Number(profileRow.monthly_income)
        : null,
    approxGroceryExpense:
      profileRow?.approx_grocery_expense !== null && profileRow?.approx_grocery_expense !== undefined
        ? Number(profileRow.approx_grocery_expense)
        : null,
    familySize: Number(profileRow?.family_size ?? 1),
    preferredPlatforms: Array.isArray(profileRow?.preferred_platforms)
      ? profileRow.preferred_platforms
      : defaults.profile.preferredPlatforms,
    currency: profileRow?.currency === 'USD' ? 'USD' : 'INR',
    notifications: profileRow?.notifications ?? defaults.profile.notifications,
    onboardingCompleted: Boolean(profileRow?.onboarding_completed),
    onboardingSkipped: Boolean(profileRow?.onboarding_skipped),
    largeTextMode: Boolean(profileRow?.large_text_mode ?? scopedPrefs.largeTextMode ?? false),
    easyMode: Boolean(profileRow?.easy_mode ?? scopedPrefs.easyMode ?? false),
    highContrastMode: Boolean(profileRow?.high_contrast_mode ?? scopedPrefs.highContrastMode ?? false),
    hideAmounts: Boolean(profileRow?.hide_amounts ?? scopedPrefs.hideAmounts ?? false),
    voiceGuidance: Boolean(profileRow?.voice_guidance ?? scopedPrefs.voiceGuidance ?? false),
    timezone: profileRow?.timezone || defaults.profile.timezone,
    lastPaymentMethod: profileRow?.last_payment_method || scopedPrefs.lastPaymentMethod || 'upi',
    monthlyBudgets: {
      ...defaults.profile.monthlyBudgets,
      ...(scopedPrefs.monthlyBudgets ?? {}),
      ...dbMonthlyBudgets,
    },
    primaryGoals: Array.isArray(profileRow?.primary_goals)
      ? profileRow.primary_goals
      : (scopedPrefs.primaryGoals ?? []),
    dismissedInsights: Array.isArray(profileRow?.dismissed_insights)
      ? profileRow.dismissed_insights
      : (scopedPrefs.dismissedInsights ?? []),
    simpleMode: Boolean(profileRow?.simple_mode ?? scopedPrefs.simpleMode ?? defaults.profile.simpleMode ?? true),
    quickVoiceSave: Boolean(profileRow?.quick_voice_save ?? scopedPrefs.quickVoiceSave ?? false),
    voiceSaveOnCommand: Boolean(profileRow?.voice_save_on_command ?? scopedPrefs.voiceSaveOnCommand ?? true),
    voiceModeConsent: Boolean(profileRow?.voice_mode_consent ?? scopedPrefs.voiceModeConsent ?? false),
    favoriteCategories: Array.isArray(profileRow?.favorite_categories)
      ? profileRow.favorite_categories
      : (scopedPrefs.favoriteCategories ?? defaults.profile.favoriteCategories),
    dashboardSections:
      profileRow?.dashboard_prefs && typeof profileRow.dashboard_prefs === 'object'
        ? profileRow.dashboard_prefs
        : (scopedPrefs.dashboardSections ?? defaults.profile.dashboardSections),
    themeMode:
      profileRow?.theme_mode === 'light' ||
      profileRow?.theme_mode === 'dark' ||
      profileRow?.theme_mode === 'system'
        ? (profileRow.theme_mode as ThemeMode)
        : undefined,
    updatedAt: profileRow?.updated_at ?? undefined,
  };

  const incomes: IncomeEntry[] = (incRes.data ?? []).map((i) => ({
    id: i.id,
    source: i.source,
    amount: Number(i.amount),
    frequency: i.frequency,
    receivedDate: i.received_date,
    paymentMethod: i.payment_method ?? undefined,
    notes: i.notes ?? undefined,
    clientMutationId: i.client_mutation_id ?? undefined,
    updatedAt: i.updated_at ?? undefined,
  }));

  const expenses: ExpenseEntry[] = sortExpensesLatestFirst(
    (expRes.data ?? []).map((e) => ({
      id: e.id,
      description: e.description,
      amount: Number(e.amount),
      category: e.category,
      memberLabel: e.member_label,
      date: e.expense_date,
      visibility: e.visibility,
      familyId: e.family_id,
      isRecurring: Boolean(e.is_recurring),
      recurrenceInterval: e.recurrence_interval,
      nextDueDate: e.next_due_date,
      billStoragePath: e.bill_storage_path,
      notes: e.notes ?? undefined,
      paymentMethod: e.payment_method ?? 'other',
      transactionType: e.transaction_type ?? 'expense',
      dealSavedAmount: Number(e.deal_saved_amount ?? 0),
      billHash: e.bill_hash ?? null,
      clientMutationId: e.client_mutation_id ?? undefined,
      accountId: typeof e.account_id === 'string' && e.account_id.trim() ? e.account_id.trim() : null,
      toAccountId: typeof e.to_account_id === 'string' && e.to_account_id.trim() ? e.to_account_id.trim() : null,
      merchant: typeof e.merchant === 'string' && e.merchant.trim() ? e.merchant.trim() : undefined,
      personName: typeof e.person_name === 'string' && e.person_name.trim() ? e.person_name.trim() : undefined,
      entrySource: typeof e.entry_source === 'string' && e.entry_source.trim() ? e.entry_source : undefined,
      confidenceScore:
        e.confidence_score !== null && e.confidence_score !== undefined
          ? Number(e.confidence_score)
          : undefined,
      udharEntryId:
        typeof e.udhar_entry_id === 'string' && e.udhar_entry_id.trim()
          ? e.udhar_entry_id.trim()
          : null,
      time: typeof e.entry_time === 'string' && e.entry_time.trim() ? e.entry_time.trim() : undefined,
      createdAt: typeof e.created_at === 'string' ? e.created_at : undefined,
      updatedAt: typeof e.updated_at === 'string' ? e.updated_at : undefined,
      syncStatus: 'synced' as const,
    })),
    profile.timezone || DEFAULT_TIMEZONE,
  );

  const goals: SavingsGoal[] = (goalRes.data ?? []).map((g) => ({
    id: g.id,
    title: g.title,
    targetAmount: Number(g.target_amount),
    savedAmount: Number(g.saved_amount),
    targetDate: g.target_date,
    status: g.status,
    icon: g.icon ?? undefined,
    transactions: Array.isArray(g.transactions) ? g.transactions : [],
    clientMutationId: g.client_mutation_id ?? undefined,
  }));

  const billReminders: BillReminder[] = !billRemRes.error && billRemRes.data
    ? billRemRes.data.map((b) => ({
        id: b.id,
        title: b.title,
        category: b.category,
        amount: Number(b.amount),
        dueDate: b.due_date,
        frequency: b.frequency,
        reminderDaysBefore: b.reminder_days_before,
        isPaid: Boolean(b.is_paid),
        lastPaidDate: b.last_paid_date,
        lastPaidInstallmentKey: b.last_paid_installment_key ?? null,
        anchorDayOfMonth:
          b.anchor_day_of_month !== null && b.anchor_day_of_month !== undefined
            ? Number(b.anchor_day_of_month)
            : null,
        linkedExpenseId: b.linked_expense_id,
        notes: b.notes ?? undefined,
        paymentHistory: Array.isArray(b.payment_history) ? b.payment_history : [],
        clientMutationId: b.client_mutation_id ?? undefined,
        updatedAt: b.updated_at ?? undefined,
        syncStatus: 'synced',
      }))
    : (scopedPrefs.billReminders ?? []).map((b) => ({ ...b, syncStatus: 'saved_device' }));

  const accounts: FinanceAccount[] = !accountsRes.error && accountsRes.data
    ? accountsRes.data.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        openingBalance: Number(a.opening_balance ?? 0),
        creditLimit: a.credit_limit !== null && a.credit_limit !== undefined ? Number(a.credit_limit) : null,
        upiEnabled: Boolean(a.upi_enabled),
        isDefault: Boolean(a.is_default),
        isArchived: Boolean(a.is_archived),
        notes: a.notes ?? undefined,
        clientMutationId: a.client_mutation_id ?? undefined,
        updatedAt: a.updated_at ?? undefined,
        syncStatus: 'synced',
      }))
    : (scopedPrefs.accounts?.length ? scopedPrefs.accounts : []).map((a) => ({
        ...a,
        syncStatus: 'saved_device',
      }));

  const udharEntries: UdharEntry[] = !udharRes.error && udharRes.data
    ? udharRes.data.map((u) => ({
        id: u.id,
        personName: u.person_name,
        direction: u.direction,
        principalAmount: Number(u.principal_amount),
        repaidAmount: Number(u.repaid_amount ?? 0),
        interestAmount: u.interest_amount !== null && u.interest_amount !== undefined ? Number(u.interest_amount) : undefined,
        entryDate: u.entry_date,
        dueDate: u.due_date ?? null,
        status: u.status,
        accountId: u.account_id ?? null,
        paymentMethod: u.payment_method ?? 'upi',
        isHistorical: Boolean(u.is_historical),
        notes: u.notes ?? undefined,
        repayments: Array.isArray(u.repayments) ? u.repayments : [],
        clientMutationId: u.client_mutation_id ?? undefined,
        updatedAt: u.updated_at ?? undefined,
        syncStatus: 'synced',
      }))
    : (scopedPrefs.udharEntries ?? []).map((u) => ({ ...u, syncStatus: 'saved_device' }));

  const recurringRules: RecurringRule[] = !recurringRes.error && recurringRes.data
    ? recurringRes.data.map((r) => ({
        id: r.id,
        description: r.description,
        amount: Number(r.amount),
        category: r.category,
        transactionType: r.transaction_type,
        paymentMethod: r.payment_method ?? 'upi',
        accountId: r.account_id ?? null,
        frequency: r.frequency,
        dayOfMonth: r.day_of_month ?? null,
        nextDueDate: r.next_due_date,
        active: Boolean(r.active),
        notes: r.notes ?? undefined,
        clientMutationId: r.client_mutation_id ?? undefined,
        updatedAt: r.updated_at ?? undefined,
        syncStatus: 'synced',
      }))
    : (scopedPrefs.recurringRules ?? []).map((r) => ({ ...r, syncStatus: 'saved_device' }));

  const billHistory: BillHistoryEntry[] = !billHistRes.error && billHistRes.data
    ? billHistRes.data.map((bh) => ({
        id: bh.id,
        storeName: bh.store_name || 'Store',
        billDate: bh.bill_date || todayIso(),
        totalAmount: Number(bh.total_amount || 0),
        gstAmount: Number(bh.gst_amount || 0),
        discountAmount: Number(bh.discount_amount || 0),
        billHash: bh.bill_hash || '',
        expenseId: bh.expense_id,
        items: Array.isArray(bh.extracted_items) ? bh.extracted_items : [],
        clientMutationId: bh.client_mutation_id ?? undefined,
        createdAt: bh.created_at,
      }))
    : (scopedPrefs.billHistory ?? []);

  const savedComparisons: SavedBasketComparison[] = !savedCompRes.error && savedCompRes.data
    ? savedCompRes.data.map((sc) => ({
        id: sc.id,
        name: sc.name,
        createdAt: sc.created_at,
        recommendedLabel: sc.recommended_label,
        totalPayable: Number(sc.total_payable),
        bestSingleStoreLabel: sc.best_single_store_label,
        bestSingleStoreTotal: sc.best_single_store_total !== null ? Number(sc.best_single_store_total) : null,
        estimatedSavingsVsBestSingle: Number(sc.estimated_savings_vs_best_single || 0),
        itemCount: Number(sc.item_count || 0),
        storesSummary: Array.isArray(sc.stores_summary) ? sc.stores_summary : [],
        clientMutationId: sc.client_mutation_id ?? undefined,
      }))
    : (scopedPrefs.savedComparisons ?? []);

  const priceHistory: ProductPriceHistoryEntry[] = !priceHistRes.error && priceHistRes.data
    ? priceHistRes.data.map((ph) => ({
        id: ph.id,
        itemName: ph.item_name,
        store: ph.store_name,
        price: Number(ph.price || 0),
        packQuantity: Number(ph.pack_quantity || 1),
        packUnit: ph.pack_unit || 'pack',
        dataSource: ph.data_source || 'Manual entry',
        clientMutationId: ph.client_mutation_id ?? undefined,
        checkedAt: ph.checked_at,
      }))
    : (scopedPrefs.priceHistory ?? []);

  const shoppingItems: ShoppingItem[] = (itemRes.data ?? []).map((it) => ({
    id: it.id,
    listId: it.list_id,
    name: it.name,
    quantity: Number(it.quantity),
    unit: it.unit,
    preferredBrand: it.preferred_brand ?? '',
    isCustom: Boolean(it.is_custom),
    purchased: Boolean(it.purchased),
    localShopPrice: it.local_shop_price !== null ? Number(it.local_shop_price) : null,
    clientMutationId: it.client_mutation_id ?? undefined,
  }));

  const priceQuotes: PriceQuoteItem[] = (quoteRes.data ?? []).map((q) => ({
    id: q.id,
    itemId: q.item_id,
    store: q.store_name,
    price: Number(q.price),
    packQuantity: Number(q.pack_quantity || 1),
    packUnit: q.pack_unit || 'pack',
    pricingMode: q.pricing_mode === 'loose' ? 'loose' : 'pack',
    discountAmount: Number(q.discount_amount || 0),
    inStock: Boolean(q.in_stock),
    pinCode: q.pin_code ?? undefined,
    dataSource: q.data_source || 'Manual entry',
    isVerifiedLive: Boolean(q.is_verified_live),
    checkedAt: q.checked_at,
  }));

  const wishlist: WishlistItem[] = (wishRes.data ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    storeName: w.store_name ?? undefined,
    productUrl: w.product_url ?? undefined,
    targetPrice: Number(w.target_price),
    currentPrice: Number(w.current_price),
    priceHistory: Array.isArray(w.price_history) ? w.price_history : [],
    notifyChannel: w.notify_channel || 'in_app',
    isPaused: Boolean(w.is_paused),
    dataSource: w.data_source || 'Manual price check',
    clientMutationId: w.client_mutation_id ?? undefined,
    lastCheckedAt: w.last_checked_at,
  }));

  const rechargePlans: RechargePlan[] = (planRes.data ?? []).map((p) => ({
    id: p.id,
    operator: p.operator,
    price: Number(p.price),
    validityDays: Number(p.validity_days),
    dailyData: p.daily_data ?? '',
    totalData: p.total_data ?? '',
    callingBenefits: p.calling_benefits ?? '',
    smsBenefits: p.sms_benefits ?? '',
    officialUrl: p.official_url ?? undefined,
    dataSource: p.data_source || 'User-entered',
    lastVerified: p.last_verified,
    isUserPlan: true,
    clientMutationId: p.client_mutation_id ?? undefined,
  }));

  const offers: OfferEntry[] = (offerRes.data ?? []).map((o) => ({
    id: o.id,
    title: o.title,
    category: o.category,
    merchant: o.merchant,
    couponCode: o.coupon_code,
    description: o.description ?? undefined,
    terms: o.terms ?? undefined,
    sourceUrl: o.source_url ?? undefined,
    expiryDate: o.expiry_date,
    lastVerifiedDate: o.last_verified_date,
    isSponsored: Boolean(o.is_sponsored),
    clientMutationId: o.client_mutation_id ?? undefined,
  }));

  const backupSettings: BackupSettings = !backupConnRes.error && backupConnRes.data
    ? {
        ...defaults.backupSettings!,
        ...(scopedPrefs.backupSettings ?? {}),
        connectedEmail: backupConnRes.data.connected_email ?? null,
        frequency: backupConnRes.data.frequency ?? 'off',
        preferredTime: backupConnRes.data.preferred_time ?? '22:00',
        dayOfWeek: Number(backupConnRes.data.day_of_week ?? 0),
        dayOfMonth: Number(backupConnRes.data.day_of_month ?? 1),
        wifiOnly: Boolean(backupConnRes.data.wifi_only ?? true),
        timezone: backupConnRes.data.timezone ?? profile.timezone,
        retentionDaily: Number(backupConnRes.data.retention_daily ?? 7),
        retentionWeekly: Number(backupConnRes.data.retention_weekly ?? 4),
        retentionMonthly: Number(backupConnRes.data.retention_monthly ?? 12),
        lastBackupAt: backupConnRes.data.last_backup_at ?? null,
        lastBackupSizeBytes:
          backupConnRes.data.last_backup_size_bytes !== null &&
          backupConnRes.data.last_backup_size_bytes !== undefined
            ? Number(backupConnRes.data.last_backup_size_bytes)
            : null,
        lastBackupStatus: backupConnRes.data.last_backup_status ?? null,
        lastBackupError: backupConnRes.data.last_error ?? null,
      }
    : (scopedPrefs.backupSettings ?? defaults.backupSettings!);

  const backupHistory: BackupHistoryRecord[] = !backupLogsRes.error && backupLogsRes.data
    ? backupLogsRes.data.map((bl) => ({
        id: bl.id,
        backupScope: bl.backup_scope,
        frequencyBucket: bl.frequency_bucket,
        fileName: bl.file_name,
        driveFileId: bl.drive_file_id ?? null,
        sizeBytes: Number(bl.size_bytes ?? 0),
        recordCounts:
          bl.record_counts && typeof bl.record_counts === 'object' ? bl.record_counts : {},
        checksumSha256: bl.checksum_sha256 ?? '',
        status: bl.status,
        errorMessage: bl.error_message ?? null,
        createdAt: bl.created_at,
      }))
    : (scopedPrefs.backupHistory ?? defaults.backupHistory ?? []);

  const merchantCategoryRules: Record<string, string> =
    profileRow?.merchant_category_rules && typeof profileRow.merchant_category_rules === 'object'
      ? {
          ...(scopedPrefs.merchantCategoryRules ?? {}),
          ...(profileRow.merchant_category_rules as Record<string, string>),
        }
      : (scopedPrefs.merchantCategoryRules ?? defaults.merchantCategoryRules ?? {});

  const familyLabels = familyGroup
    ? Array.from(new Set([profile.name, ...familyGroup.members.map((m) => m.displayName)]))
    : [profile.name || 'Me'];

  const fullState: AppDataState = {
    profile,
    categories,
    incomes,
    expenses,
    goals,
    billReminders,
    billHistory,
    shoppingLists,
    shoppingItems,
    storeConfigs: Array.from(storeMap.values()),
    priceQuotes,
    savedComparisons,
    priceHistory,
    wishlist,
    rechargePlans,
    offers,
    familyGroup,
    localFamilyLabels: familyLabels,
    accounts,
    udharEntries,
    recurringRules,
    merchantCategoryRules,
    backupSettings,
    backupHistory,
  };

  if (!opts?.skipCacheSave) {
    saveUserScopedCache(userId, fullState);
  }
  return fullState;
}
