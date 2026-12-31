import {
  DEFAULT_CATEGORIES,
  DEFAULT_STORES,
  type AppDataState,
  type LanguageCode,
  type OfferEntry,
  type PriceQuoteItem,
  type RechargePlan,
  type ShoppingItem,
  type StoreConfigItem,
  type WishlistItem,
} from '@/types/domain';
import { currentMonthPrefix, DEFAULT_TIMEZONE, todayIso } from './format';

export const V1_STORAGE_KEY = 'paisabachao-v1';
export const V1_BACKUP_KEY = 'paisabachao-v1-migrated-backup';
export const V1_MIGRATED_FLAG = 'paisabachao-v1-migrated-at';
export const V2_GUEST_STORAGE_KEY = 'paisabachao-v2-guest';

export interface V1RawData {
  budget?: unknown;
  expenses?: unknown[];
  items?: unknown[];
  quotes?: unknown[];
  fees?: Record<string, unknown>;
  offers?: unknown[];
  watch?: unknown[];
  plans?: unknown[];
  family?: unknown[];
  lang?: unknown;
}

const uid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
};

export function createDefaultAppState(): AppDataState {
  const curMonth = currentMonthPrefix(DEFAULT_TIMEZONE);
  return {
    profile: {
      id: 'guest',
      email: '',
      name: 'Guest Household',
      avatarUrl: null,
      preferredLanguage: 'en',
      city: '',
      pinCode: '',
      monthlyBudget: 25000,
      monthlyIncome: null,
      approxGroceryExpense: null,
      familySize: 1,
      preferredPlatforms: ['Blinkit', 'Zepto', 'JioMart', 'BigBasket', 'DMart', 'Local shop'],
      currency: 'INR',
      notifications: {
        budgetAlerts: true,
        billReminders: true,
        priceDrops: false,
        emailDigest: false,
        pushPermissionAsked: false,
        pushEnabled: false,
      },
      onboardingCompleted: false,
      onboardingSkipped: false,
      largeTextMode: false,
      easyMode: false,
      highContrastMode: false,
      hideAmounts: false,
      voiceGuidance: false,
      timezone: DEFAULT_TIMEZONE,
      lastPaymentMethod: 'upi',
      monthlyBudgets: { [curMonth]: 25000 },
      primaryGoals: [],
      dismissedInsights: [],
      simpleMode: true,
      quickVoiceSave: false,
      voiceSaveOnCommand: true,
      voiceModeConsent: false,
      favoriteCategories: ['Grocery', 'Food', 'Petrol', 'Medicine'],
      dashboardSections: {
        showSuggestedDailySpend: false,
        showQuickShortcuts: false,
        showPendingApprovals: true,
        showQuickCategories: true,
        showRecentTransactions: true,
        showUpcomingBills: true,
        showBachatDost: true,
        showActiveGoal: true,
      },
    },
    categories: DEFAULT_CATEGORIES.map((name, idx) => ({
      id: `cat-default-${idx}`,
      name,
      monthlyLimit: null,
      isDefault: true,
    })),
    incomes: [],
    expenses: [],
    goals: [],
    billReminders: [],
    billHistory: [],
    shoppingLists: [
      {
        id: 'list-default',
        name: 'Monthly Household Groceries',
        isShared: false,
        familyId: null,
        createdAt: todayIso(),
      },
    ],
    shoppingItems: [],
    storeConfigs: DEFAULT_STORES.map((store) => ({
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
    })),
    priceQuotes: [],
    savedComparisons: [],
    priceHistory: [],
    wishlist: [],
    rechargePlans: [],
    offers: [],
    familyGroup: null,
    localFamilyLabels: ['Me'],
    accounts: [
      {
        id: 'acc-cash',
        name: 'Cash',
        kind: 'cash',
        openingBalance: 0,
        upiEnabled: false,
        isDefault: true,
      },
      {
        id: 'acc-bank-main',
        name: 'Primary Bank (Savings)',
        kind: 'savings',
        openingBalance: 0,
        upiEnabled: true,
        isDefault: true,
      },
    ],
    udharEntries: [],
    recurringRules: [],
    merchantCategoryRules: {},
    backupSettings: {
      connectedEmail: null,
      frequency: 'off',
      preferredTime: '22:00',
      dayOfWeek: 0,
      dayOfMonth: 1,
      wifiOnly: true,
      timezone: DEFAULT_TIMEZONE,
      retentionDaily: 7,
      retentionWeekly: 4,
      retentionMonthly: 12,
      autoCleanup: true,
      lastBackupAt: null,
      lastBackupSizeBytes: null,
      lastBackupStatus: null,
      lastBackupError: null,
    },
    backupHistory: [],
  };
}

export function migrateV1ObjectToV2(raw: V1RawData): AppDataState {
  const base = createDefaultAppState();
  const lang: LanguageCode =
    raw.lang === 'hi' || raw.lang === 'hg' || raw.lang === 'en' ? raw.lang : 'en';

  base.profile.preferredLanguage = lang;

  const budget = Number(raw.budget);
  if (Number.isFinite(budget) && budget >= 0) {
    base.profile.monthlyBudget = budget;
    base.profile.monthlyBudgets[currentMonthPrefix(DEFAULT_TIMEZONE)] = budget;
  }

  if (Array.isArray(raw.family)) {
    const cleaned = raw.family
      .map((m) => String(m ?? '').trim())
      .filter(Boolean);
    if (cleaned.length > 0) {
      base.localFamilyLabels = Array.from(new Set(cleaned));
      base.profile.familySize = base.localFamilyLabels.length;
    }
  }

  if (Array.isArray(raw.expenses)) {
    base.expenses = raw.expenses
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
      .map((e) => ({
        id: uid(),
        description: String(e.name ?? 'Expense').trim() || 'Expense',
        amount: Math.max(0, Number(e.amount) || 0),
        category: String(e.category ?? 'Other').trim() || 'Other',
        memberLabel: String(e.member ?? 'Me').trim() || 'Me',
        date: typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : todayIso(),
        visibility: 'private',
        familyId: null,
        isRecurring: false,
        recurrenceInterval: null,
        nextDueDate: null,
        paymentMethod: 'other',
        transactionType: 'expense',
        syncStatus: 'synced',
      }));
  }

  const itemIdMap = new Map<string, string>();
  if (Array.isArray(raw.items)) {
    const items: ShoppingItem[] = [];
    for (const it of raw.items) {
      if (!it || typeof it !== 'object') continue;
      const obj = it as Record<string, unknown>;
      const oldId = String(obj.id ?? uid());
      const newId = oldId;
      itemIdMap.set(oldId, newId);
      items.push({
        id: newId,
        listId: 'list-default',
        name: String(obj.name ?? 'Item').trim() || 'Item',
        quantity: Math.max(1, Number(obj.qty) || 1),
        unit: 'pack',
        preferredBrand: '',
        isCustom: true,
        purchased: false,
        localShopPrice: null,
      });
    }
    base.shoppingItems = items;
  }

  if (raw.fees && typeof raw.fees === 'object') {
    const configMap = new Map<string, StoreConfigItem>(
      base.storeConfigs.map((cfg) => [cfg.store, cfg]),
    );
    for (const [store, amount] of Object.entries(raw.fees)) {
      const feeVal = Math.max(0, Number(amount) || 0);
      const existing = configMap.get(store);
      if (existing) {
        existing.deliveryFee = feeVal;
      } else {
        configMap.set(store, {
          store,
          deliveryFee: feeVal,
          platformFee: 0,
          handlingFee: 0,
          minOrderAmount: 0,
          freeDeliveryAbove: null,
          discountAmount: 0,
        });
      }
    }
    base.storeConfigs = Array.from(configMap.values());
  }

  if (Array.isArray(raw.quotes)) {
    const quotes: PriceQuoteItem[] = [];
    for (const q of raw.quotes) {
      if (!q || typeof q !== 'object') continue;
      const obj = q as Record<string, unknown>;
      const itemRef = String(obj.item ?? '');
      const mappedItemId = itemIdMap.get(itemRef) ?? itemRef;
      if (!mappedItemId) continue;
      quotes.push({
        id: uid(),
        itemId: mappedItemId,
        store: String(obj.store ?? 'Local shop'),
        price: Math.max(0, Number(obj.price) || 0),
        packQuantity: 1,
        packUnit: 'pack',
        pricingMode: 'pack',
        discountAmount: 0,
        inStock: true,
        dataSource: 'Migrated from V1 (Manual)',
        isVerifiedLive: false,
        checkedAt:
          typeof obj.date === 'string' && obj.date ? `${obj.date}T00:00:00.000Z` : new Date().toISOString(),
      });
    }
    base.priceQuotes = quotes;
  }

  if (Array.isArray(raw.plans)) {
    const plans: RechargePlan[] = [];
    for (const p of raw.plans) {
      if (!p || typeof p !== 'object') continue;
      const obj = p as Record<string, unknown>;
      const op = String(obj.operator ?? 'Jio');
      const validOp = op === 'Jio' || op === 'Airtel' || op === 'Vi' || op === 'BSNL' ? op : 'Jio';
      plans.push({
        id: uid(),
        operator: validOp,
        price: Math.max(1, Number(obj.price) || 1),
        validityDays: Math.max(1, Number(obj.days) || 28),
        dailyData: String(obj.data ?? ''),
        totalData: '',
        callingBenefits: 'User-entered (V1)',
        smsBenefits: '',
        dataSource: 'Migrated from V1 (User-entered)',
        lastVerified: todayIso(),
        isUserPlan: true,
      });
    }
    base.rechargePlans = plans;
  }

  if (Array.isArray(raw.offers)) {
    const offers: OfferEntry[] = [];
    for (const o of raw.offers) {
      if (!o || typeof o !== 'object') continue;
      const obj = o as Record<string, unknown>;
      offers.push({
        id: uid(),
        title: String(obj.name ?? 'Saved Offer').trim() || 'Saved Offer',
        category: 'Shopping',
        merchant: 'Saved Merchant',
        couponCode: null,
        description: 'Migrated from PaisaBachao V1',
        terms: '',
        sourceUrl: typeof obj.url === 'string' ? obj.url : '',
        expiryDate: typeof obj.expiry === 'string' && obj.expiry ? obj.expiry : null,
        lastVerifiedDate: todayIso(),
        isSponsored: false,
      });
    }
    base.offers = offers;
  }

  if (Array.isArray(raw.watch)) {
    const watch: WishlistItem[] = [];
    for (const w of raw.watch) {
      if (!w || typeof w !== 'object') continue;
      const obj = w as Record<string, unknown>;
      const price = Math.max(0, Number(obj.price) || 0);
      watch.push({
        id: uid(),
        name: String(obj.name ?? 'Watched item').trim() || 'Watched item',
        targetPrice: Math.max(0, Number(obj.target) || 0),
        currentPrice: price,
        priceHistory: [{ price, date: todayIso(), source: 'Migrated from V1' }],
        notifyChannel: 'in_app',
        isPaused: false,
        dataSource: 'Migrated from V1 (Manual)',
        lastCheckedAt: new Date().toISOString(),
      });
    }
    base.wishlist = watch;
  }

  return base;
}

export function detectPendingV1Data(storage: Pick<Storage, 'getItem'>): V1RawData | null {
  try {
    const alreadyMigrated = storage.getItem(V1_MIGRATED_FLAG);
    const rawText = storage.getItem(V1_STORAGE_KEY);
    if (!rawText || alreadyMigrated) return null;
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as V1RawData;
  } catch {
    return null;
  }
}

export function runSafeBrowserV1Migration(storage: Storage): AppDataState | null {
  try {
    const rawText = storage.getItem(V1_STORAGE_KEY);
    if (!rawText) return null;
    if (!storage.getItem(V1_BACKUP_KEY)) {
      storage.setItem(V1_BACKUP_KEY, rawText);
    }
    const parsed = JSON.parse(rawText) as V1RawData;
    const migrated = migrateV1ObjectToV2(parsed);
    storage.setItem(V1_MIGRATED_FLAG, new Date().toISOString());
    return migrated;
  } catch {
    return null;
  }
}
