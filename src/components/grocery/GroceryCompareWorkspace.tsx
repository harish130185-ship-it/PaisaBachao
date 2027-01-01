import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bookmark,
  Camera,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  History,
  MapPin,
  Plus,
  Scale,
  Server,
  Share2,
  ShieldAlert,
  ShoppingBasket,
  Sparkles,
  Square,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  optimizeSmartBasket,
  type BasketInputItem,
  type BasketPreference,
  type BasketQuote,
  type StoreFeeConfig,
} from '@shared/smartBasket';
import { EmptyState } from '@/components/common/EmptyState';
import {
  createSampleGroceryDemo,
  type SampleDemoDataset,
} from '@/components/grocery/sampleGroceryDemo';
import { useData } from '@/context/DataContext';
import { apiFetch } from '@/lib/api';
import { formatMoney, formatMoneyClean, safeExternalUrl } from '@/lib/format';
import { t } from '@/lib/i18n';
import { COMMON_INDIAN_GROCERIES, DEFAULT_STORES, GROCERY_UNITS } from '@/types/domain';

export type GroceryFlowStep = 'list' | 'prices' | 'bill';

interface ProviderStatusDto {
  store: string;
  mode: string;
  configured: boolean;
  supportsPinCode: boolean;
  requiresPartnerApproval: boolean;
  officialDocsUrl: string | null;
  message: string;
}

const OFFICIAL_STORE_URLS: Record<string, string> = {
  Blinkit: 'https://blinkit.com/',
  Zepto: 'https://www.zeptonow.com/',
  'Swiggy Instamart': 'https://www.swiggy.com/instamart',
  JioMart: 'https://www.jiomart.com/',
  BigBasket: 'https://www.bigbasket.com/',
  DMart: 'https://www.dmart.in/',
  Amazon: 'https://www.amazon.in/alm/storefront?almBrandId=ctnow',
  Flipkart: 'https://www.flipkart.com/grocery-supermart-store',
};

function formatCheckedLabel(iso?: string): string {
  if (!iso) return 'Not recorded';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
    return dt.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function getQuoteSourceLabel(
  q: { dataSource?: string; isVerifiedLive?: boolean; checkedAt?: string },
  lang: 'en' | 'hi' | 'hg' | 'gu',
): { label: string; isOutdated: boolean } {
  const checkedMs = q.checkedAt ? new Date(q.checkedAt).getTime() : NaN;
  const ageDays = Number.isFinite(checkedMs) ? (Date.now() - checkedMs) / (1000 * 60 * 60 * 24) : 0;
  const isOutdated = ageDays > 7;

  if (q.isVerifiedLive) return { label: t(lang, 'connectedApi'), isOutdated };
  if (q.dataSource && /sample/i.test(q.dataSource)) {
    return { label: t(lang, 'sampleRateLabel'), isOutdated: false };
  }
  if (q.dataSource && /bill/i.test(q.dataSource)) {
    return { label: t(lang, 'previousBillRateLabel'), isOutdated };
  }
  if (isOutdated) return { label: t(lang, 'outdatedRateLabel'), isOutdated: true };
  return { label: t(lang, 'manualRate'), isOutdated: false };
}

export const GroceryCompareWorkspace: React.FC<{
  initialStep?: GroceryFlowStep;
}> = ({ initialStep = 'list' }) => {
  const {
    data,
    createShoppingList,
    toggleShoppingListShare,
    deleteShoppingList,
    addShoppingItem,
    toggleItemPurchased,
    updateItemLocalPrice,
    deleteShoppingItem,
    upsertPriceQuote,
    deletePriceQuote,
    upsertStoreConfig,
    saveBasketComparison,
    deleteSavedComparison,
    updateProfile,
    pushToast,
  } = useData();

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;

  const [step, setStep] = useState<GroceryFlowStep>(initialStep);
  useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);
  const [demoDataset, setDemoDataset] = useState<SampleDemoDataset | null>(null);
  const isDemoMode = demoDataset !== null;

  // List & Item state
  const [selectedListId, setSelectedListId] = useState<string>(
    data.shoppingLists[0]?.id || 'list-default',
  );
  const activeList =
    data.shoppingLists.find((l) => l.id === selectedListId) ?? data.shoppingLists[0];
  const [listsPanelOpen, setListsPanelOpen] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [cloneSourceId, setCloneSourceId] = useState('');

  const [itemName, setItemName] = useState('');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<string>('kg');
  const [brand, setBrand] = useState('');
  const [localPrice, setLocalPrice] = useState('');
  const [showItemOptional, setShowItemOptional] = useState(false);

  // Quote entry state
  const realListItems = useMemo(
    () => (activeList ? data.shoppingItems.filter((it) => it.listId === activeList.id) : []),
    [data.shoppingItems, activeList],
  );

  const [itemId, setItemId] = useState(realListItems[0]?.id || '');
  const [store, setStore] = useState(DEFAULT_STORES[0]);
  const [price, setPrice] = useState('');
  const [packQty, setPackQty] = useState('1');
  const [packUnit, setPackUnit] = useState(realListItems[0]?.unit || 'kg');
  const [pricingMode, setPricingMode] = useState<'pack' | 'loose'>('pack');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [inStock, setInStock] = useState(true);
  const [pinCode, setPinCode] = useState(data.profile.pinCode || '');
  const [showQuoteOptional, setShowQuoteOptional] = useState(false);

  // Store Fee, Handling, Coupon & Membership Settings
  const [advancedFeesOpen, setAdvancedFeesOpen] = useState(false);
  const [providerInfoOpen, setProviderInfoOpen] = useState(false);
  const [providerStatuses, setProviderStatuses] = useState<ProviderStatusDto[]>([]);
  const [cfgStore, setCfgStore] = useState(DEFAULT_STORES[0]);
  const currentStoreCfg = useMemo(
    () =>
      data.storeConfigs.find((c) => c.store === cfgStore) ?? {
        store: cfgStore,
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
    [data.storeConfigs, cfgStore],
  );

  const [deliveryFee, setDeliveryFee] = useState(String(currentStoreCfg.deliveryFee));
  const [platformFee, setPlatformFee] = useState(String(currentStoreCfg.platformFee));
  const [handlingFee, setHandlingFee] = useState(String(currentStoreCfg.handlingFee ?? 0));
  const [minOrderAmount, setMinOrderAmount] = useState(String(currentStoreCfg.minOrderAmount));
  const [freeAbove, setFreeAbove] = useState(
    currentStoreCfg.freeDeliveryAbove !== null ? String(currentStoreCfg.freeDeliveryAbove) : '',
  );
  const [storeDiscount, setStoreDiscount] = useState(String(currentStoreCfg.discountAmount));
  const [couponCode, setCouponCode] = useState(currentStoreCfg.couponCode ?? '');
  const [couponMinOrder, setCouponMinOrder] = useState(
    currentStoreCfg.couponMinOrder !== null && currentStoreCfg.couponMinOrder !== undefined
      ? String(currentStoreCfg.couponMinOrder)
      : '',
  );
  const [couponPercent, setCouponPercent] = useState(
    currentStoreCfg.couponPercent !== null && currentStoreCfg.couponPercent !== undefined
      ? String(currentStoreCfg.couponPercent)
      : '',
  );
  const [couponMaxDiscount, setCouponMaxDiscount] = useState(
    currentStoreCfg.couponMaxDiscount !== null && currentStoreCfg.couponMaxDiscount !== undefined
      ? String(currentStoreCfg.couponMaxDiscount)
      : '',
  );
  const [membershipFreeDelivery, setMembershipFreeDelivery] = useState(
    Boolean(currentStoreCfg.membershipFreeDelivery),
  );
  const [membershipNote, setMembershipNote] = useState(currentStoreCfg.membershipNote ?? '');

  // Comparison options & expandable store cards
  const [preference, setPreference] = useState<BasketPreference>('max_savings');
  const [enforceMinOrder, setEnforceMinOrder] = useState(true);
  const [includePurchased, setIncludePurchased] = useState(false);
  const [expandedStores, setExpandedStores] = useState<Record<string, boolean>>({});
  const [showSingleStores, setShowSingleStores] = useState(false);

  useEffect(() => {
    setDeliveryFee(String(currentStoreCfg.deliveryFee));
    setPlatformFee(String(currentStoreCfg.platformFee));
    setHandlingFee(String(currentStoreCfg.handlingFee ?? 0));
    setMinOrderAmount(String(currentStoreCfg.minOrderAmount));
    setFreeAbove(
      currentStoreCfg.freeDeliveryAbove !== null ? String(currentStoreCfg.freeDeliveryAbove) : '',
    );
    setStoreDiscount(String(currentStoreCfg.discountAmount));
    setCouponCode(currentStoreCfg.couponCode ?? '');
    setCouponMinOrder(
      currentStoreCfg.couponMinOrder !== null && currentStoreCfg.couponMinOrder !== undefined
        ? String(currentStoreCfg.couponMinOrder)
        : '',
    );
    setCouponPercent(
      currentStoreCfg.couponPercent !== null && currentStoreCfg.couponPercent !== undefined
        ? String(currentStoreCfg.couponPercent)
        : '',
    );
    setCouponMaxDiscount(
      currentStoreCfg.couponMaxDiscount !== null && currentStoreCfg.couponMaxDiscount !== undefined
        ? String(currentStoreCfg.couponMaxDiscount)
        : '',
    );
    setMembershipFreeDelivery(Boolean(currentStoreCfg.membershipFreeDelivery));
    setMembershipNote(currentStoreCfg.membershipNote ?? '');
  }, [currentStoreCfg]);

  useEffect(() => {
    if (!itemId && realListItems[0]) {
      setItemId(realListItems[0].id);
      setPackUnit(realListItems[0].unit || 'kg');
    } else if (itemId && !realListItems.some((it) => it.id === itemId)) {
      const first = realListItems[0];
      setItemId(first?.id || '');
      setPackUnit(first?.unit || 'kg');
    }
  }, [realListItems, itemId]);

  useEffect(() => {
    const selected = realListItems.find((it) => it.id === itemId);
    if (selected?.unit) {
      setPackUnit(selected.unit);
    }
  }, [itemId, realListItems]);

  useEffect(() => {
    apiFetch<{ providers: ProviderStatusDto[] }>('/api/providers/status')
      .then((res) => setProviderStatuses(res.providers))
      .catch(() => {
        // Offline fallback
      });
  }, []);

  const unpurchasedItems = useMemo(
    () => realListItems.filter((it) => !it.purchased),
    [realListItems],
  );

  const activeRealItemsForCompare =
    includePurchased || unpurchasedItems.length === 0 ? realListItems : unpurchasedItems;

  const effectiveBasketItems: BasketInputItem[] = useMemo(() => {
    if (demoDataset) return demoDataset.items;
    return activeRealItemsForCompare.map((it) => ({
      id: it.id,
      name: it.name,
      quantity: it.quantity,
      unit: it.unit,
    }));
  }, [demoDataset, activeRealItemsForCompare]);

  const effectiveQuotes: BasketQuote[] = useMemo(() => {
    if (demoDataset) return demoDataset.quotes;
    const ids = new Set(activeRealItemsForCompare.map((it) => it.id));
    return data.priceQuotes.filter((q) => ids.has(q.itemId));
  }, [demoDataset, activeRealItemsForCompare, data.priceQuotes]);

  const effectiveStoreConfigs: StoreFeeConfig[] = useMemo(
    () => (demoDataset ? demoDataset.storeConfigs : data.storeConfigs),
    [demoDataset, data.storeConfigs],
  );

  const basketResult = useMemo(
    () =>
      optimizeSmartBasket({
        items: effectiveBasketItems,
        quotes: effectiveQuotes,
        storeConfigs: effectiveStoreConfigs,
        preference,
        enforceMinOrder,
      }),
    [effectiveBasketItems, effectiveQuotes, effectiveStoreConfigs, preference, enforceMinOrder],
  );

  const configuredRulesCount = useMemo(
    () =>
      data.storeConfigs.filter(
        (c) =>
          c.deliveryFee > 0 ||
          c.platformFee > 0 ||
          (c.handlingFee ?? 0) > 0 ||
          c.minOrderAmount > 0 ||
          c.discountAmount > 0 ||
          (c.couponPercent ?? 0) > 0 ||
          c.membershipFreeDelivery ||
          c.freeDeliveryAbove !== null,
      ).length,
    [data.storeConfigs],
  );

  const handleStartSampleDemo = () => {
    setDemoDataset(createSampleGroceryDemo());
    setExpandedStores({});
    setStep('bill');
  };

  const handleExitDemo = () => {
    setDemoDataset(null);
    setExpandedStores({});
    setStep('list');
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !itemName.trim()) return;
    const numericQty = Math.max(0.01, Number(qty) || 1);
    const parsedLocal = localPrice.trim() ? Math.max(0, Number(localPrice)) : null;

    const res = await addShoppingItem({
      listId: activeList.id,
      name: itemName.trim(),
      quantity: numericQty,
      unit,
      preferredBrand: brand.trim(),
      isCustom: true,
      purchased: false,
      localShopPrice: parsedLocal,
    });

    if (!res.ok) return;
    if (res.createdId && parsedLocal !== null) {
      await upsertPriceQuote(
        {
          itemId: res.createdId,
          store: 'Local shop',
          price: parsedLocal,
          packQuantity: 1,
          packUnit: unit,
          pricingMode: 'loose',
          discountAmount: 0,
          inStock: true,
          pinCode: data.profile.pinCode || undefined,
          dataSource: 'Local shop quote',
          isVerifiedLive: false,
        },
        itemName.trim(),
      );
    }

    setItemName('');
    setQty('1');
    setBrand('');
    setLocalPrice('');
    pushToast('Item added to list.', 'success');
  };

  const handleQuickAdd = async (preset: (typeof COMMON_INDIAN_GROCERIES)[number]) => {
    if (!activeList) return;
    const res = await addShoppingItem({
      listId: activeList.id,
      name: preset.name,
      quantity: 1,
      unit: preset.unit,
      preferredBrand: preset.defaultBrand,
      isCustom: false,
      purchased: false,
      localShopPrice: null,
    });
    if (res.ok) {
      pushToast(`Added ${preset.name}.`, 'success');
    }
  };

  const handleSaveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId || !price) return;
    const cleanPackUnit = packUnit.trim();
    if (!cleanPackUnit) {
      pushToast('Please select a pack unit (e.g. kg, g, L, ml, pack).', 'error');
      return;
    }
    const matchedItem = realListItems.find((it) => it.id === itemId);
    const res = await upsertPriceQuote(
      {
        itemId,
        store,
        price: Math.max(0, Number(price) || 0),
        packQuantity: Math.max(0.001, Number(packQty) || 1),
        packUnit: cleanPackUnit,
        pricingMode: store === 'Local shop' ? pricingMode : 'pack',
        discountAmount: Math.max(0, Number(discountAmount) || 0),
        inStock,
        pinCode: pinCode || undefined,
        dataSource: store === 'Local shop' ? 'Local shop quote' : 'Manual user check',
        isVerifiedLive: false,
      },
      matchedItem?.name,
    );
    if (!res.ok) return;
    setPrice('');
    setDiscountAmount('0');
    pushToast('Store price saved.', 'success');
  };

  const buildShoppingPlanText = (): string => {
    const rec = basketResult.recommendedBasket;
    if (!rec) return '';
    const lines: string[] = [];
    if (isDemoMode) {
      lines.push('⚠️ SAMPLE / DEMO OUTPUT — Not live store prices or real delivery fees.');
    }
    lines.push(
      `PaisaBachao Smart Basket${isDemoMode ? ' (Sample Demo)' : ''} — ${rec.label} (${formatMoney(rec.totalPayable, currency)})`,
    );
    for (const s of rec.stores) {
      lines.push(`\n• ${s.store} — ${formatMoney(s.totalPayable, currency)}`);
      for (const it of s.items) {
        lines.push(`  - ${it.itemName} (${it.quantity} ${it.unit}): ${formatMoney(it.lineTotal, currency)}`);
      }
      if (s.deliveryFee > 0) {
        lines.push(
          `  - Delivery fee${isDemoMode ? ' (sample demo fee)' : ''}: ${formatMoney(s.deliveryFee, currency)}`,
        );
      }
      if (s.platformFee > 0) {
        lines.push(
          `  - Platform fee${isDemoMode ? ' (sample demo fee)' : ''}: ${formatMoney(s.platformFee, currency)}`,
        );
      }
    }
    if (isDemoMode) {
      lines.push(
        '\nNote: All item prices, discounts, delivery fees and platform fees above are sample/demo figures for illustration only. Verify actual prices in your store app before ordering.',
      );
    }
    return lines.join('\n');
  };

  const handleCopyShoppingList = async () => {
    const text = buildShoppingPlanText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      pushToast('Shopping plan copied!', 'success');
    } catch {
      pushToast('Could not copy automatically.', 'error');
    }
  };

  const handleShareShoppingList = async () => {
    const text = buildShoppingPlanText();
    if (!text) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: 'PaisaBachao Smart Basket', text });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyShoppingList();
  };

  const handleSaveComparison = async () => {
    const rec = basketResult.recommendedBasket;
    if (!rec) return;
    const res = await saveBasketComparison({
      name: isDemoMode ? 'Sample 5-Item Comparison' : activeList?.name || 'Grocery Comparison',
      recommendedLabel: rec.label,
      totalPayable: rec.totalPayable,
      bestSingleStoreLabel: basketResult.cheapestSingleStore?.label ?? null,
      bestSingleStoreTotal: basketResult.cheapestSingleStore?.totalPayable ?? null,
      estimatedSavingsVsBestSingle: basketResult.estimatedSavingsVsBestSingleStore,
      itemCount: effectiveBasketItems.length,
      storesSummary: rec.stores.map((s) => ({
        store: s.store,
        totalPayable: s.totalPayable,
        items: s.items.map((it) => `${it.itemName} (${it.quantity} ${it.unit})`),
      })),
    });
    if (res.ok) pushToast('Comparison saved to history.', 'success');
  };

  const localTotalCost = realListItems.reduce((sum, it) => {
    if (it.localShopPrice === null || it.localShopPrice === undefined) return sum;
    return sum + it.localShopPrice * it.quantity;
  }, 0);

  return (
    <div className="space-y-5">
      {/* Header + Demo Trigger */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-[#E8F8F0] px-2.5 py-0.5 text-[11px] font-bold text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200">
            {step === 'list'
              ? 'Step 1 of 3 · Grocery List'
              : step === 'prices'
                ? 'Step 2 of 3 · Compare Prices'
                : 'Step 3 of 3 · Smart Basket Results'}
          </div>
          <h1 className="pb-heading-screen">
            {step === 'list' ? t(lang, 'grocery') : t(lang, 'compare')}
          </h1>
          <p className="pb-secondary-text">
            {lang === 'hi'
              ? 'आइटम जोड़ें, स्टोर के दाम मिलाएं और सही फाइनल बिल देखें।'
              : lang === 'hg'
                ? 'Items jodein, store daam compare karein aur sahi final bill dekhein.'
                : 'Build your basket, compare store rates with fees & coupons, and see the lowest valid total.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link to="/app/scanner" className="pb-btn-secondary text-xs">
            <Camera className="h-4 w-4 text-[#087F5B]" /> {t(lang, 'scanBillShortcut')}
          </Link>
          {!isDemoMode ? (
            <button
              type="button"
              onClick={handleStartSampleDemo}
              className="pb-btn-secondary border-[#087F5B]/30 bg-[#E8F8F0] text-xs font-bold text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200"
            >
              <Sparkles className="h-4 w-4 text-[#087F5B]" />
              {t(lang, 'trySampleList')}
            </button>
          ) : null}
        </div>
      </div>

      {/* Isolated Sample Preview Banner */}
      {isDemoMode ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
            <div>
              <div className="font-bold">{t(lang, 'demoBanner')}</div>
              <p className="text-xs opacity-90">
                Sample prices are labeled &ldquo;Sample price&rdquo; and never claimed as live feed prices.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExitDemo}
            className="pb-btn-secondary shrink-0 text-xs"
          >
            {t(lang, 'exitDemo')}
          </button>
        </div>
      ) : null}

      {/* 3-Step Flow Stepper */}
      <div
        role="tablist"
        aria-label="Smart Basket steps"
        className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-1.5"
      >
        {(
          [
            ['list', t(lang, 'step1List')],
            ['prices', t(lang, 'step2Prices')],
            ['bill', t(lang, 'step3Bill')],
          ] as const
        ).map(([key, label]) => {
          const active = step === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              aria-current={active ? 'step' : undefined}
              onClick={() => setStep(key)}
              className={`min-h-[44px] rounded-xl px-2 py-2 text-center text-xs sm:text-sm font-bold transition-colors ${
                active
                  ? 'bg-[#087F5B] text-white shadow-sm ring-2 ring-[#087F5B]/30'
                  : 'text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* STEP 1: ADD ITEMS */}
      {step === 'list' ? (
        <div className="space-y-4">
          {isDemoMode ? (
            <div className="pb-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="pb-heading-section">Sample 5-Item Ration List</h2>
                <button
                  type="button"
                  onClick={handleExitDemo}
                  className="text-xs font-bold text-[#087F5B] hover:underline"
                >
                  {t(lang, 'exitDemo')}
                </button>
              </div>
              <ul className="divide-y divide-[var(--pb-border)]">
                {demoDataset.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-3 text-sm">
                    <span className="font-bold">{item.name}</span>
                    <span className="rounded-lg bg-[var(--pb-surface-muted)] px-2.5 py-1 text-xs font-bold">
                      {item.quantity} {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <form onSubmit={handleAddItem} className="pb-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="pb-heading-section">
                    {activeList?.name || 'Monthly Household Groceries'} ({realListItems.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setListsPanelOpen((v) => !v)}
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                  >
                    Previous / New List
                    {listsPanelOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {listsPanelOpen ? (
                  <div className="rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-4 space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {data.shoppingLists.map((list) => {
                        const active = activeList?.id === list.id;
                        return (
                          <button
                            key={list.id}
                            type="button"
                            onClick={() => setSelectedListId(list.id)}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                              active
                                ? 'border-[#087F5B] bg-[#087F5B] text-white'
                                : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
                            }`}
                          >
                            <span>{list.name}</span>
                            {list.isShared ? <Share2 className="h-3.5 w-3.5" /> : null}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-[var(--pb-border)] pt-3">
                      <input
                        type="text"
                        value={newListName}
                        onChange={(e) => setNewListName(e.target.value)}
                        placeholder="New list name (e.g. Weekly Sabzi)"
                        className="pb-input flex-1 min-w-[170px]"
                      />
                      <select
                        value={cloneSourceId}
                        onChange={(e) => setCloneSourceId(e.target.value)}
                        className="pb-input sm:w-48"
                      >
                        <option value="">Start empty list</option>
                        {data.shoppingLists.map((l) => (
                          <option key={l.id} value={l.id}>
                            Reuse: {l.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!newListName.trim()) return;
                          const res = await createShoppingList(
                            newListName.trim(),
                            false,
                            cloneSourceId || undefined,
                          );
                          if (res.ok) {
                            setNewListName('');
                            setCloneSourceId('');
                            pushToast('Shopping list created.', 'success');
                          }
                        }}
                        className="pb-btn-secondary w-full sm:w-auto text-xs"
                      >
                        <Copy className="h-4 w-4" /> Create List
                      </button>
                    </div>

                    {activeList ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pb-text-secondary)]">
                        <label className="inline-flex min-h-[44px] items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={activeList.isShared}
                            onChange={(e) =>
                              void toggleShoppingListShare(activeList.id, e.target.checked)
                            }
                            disabled={!data.familyGroup}
                            className="h-5 w-5 accent-[#087F5B]"
                          />
                          Share list with Family Group
                          {!data.familyGroup ? ' (create/join group first)' : ''}
                        </label>
                        {data.shoppingLists.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => void deleteShoppingList(activeList.id)}
                            className="min-h-[44px] px-2 font-bold text-[#C2413B] hover:underline"
                          >
                            Delete this list
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="grocery-item-name" className="mb-1 block text-xs font-semibold">
                      Item Name
                    </label>
                    <input
                      id="grocery-item-name"
                      type="text"
                      required
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder="e.g. Basmati Rice, Atta, Toor Dal"
                      className="pb-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="grocery-item-qty" className="mb-1 block text-xs font-semibold">
                      Qty & Unit
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="grocery-item-qty"
                        type="number"
                        inputMode="decimal"
                        required
                        min="0.01"
                        step="0.01"
                        value={qty}
                        onChange={(e) => setQty(e.target.value)}
                        className="pb-input w-24"
                      />
                      <select
                        aria-label="Item unit"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="pb-input flex-1"
                      >
                        {GROCERY_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowItemOptional((v) => !v)}
                    className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[var(--pb-text-secondary)] hover:text-[#087F5B]"
                  >
                    {showItemOptional ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    Optional: Brand & local kirana rate
                  </button>
                  {showItemOptional ? (
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        placeholder="Preferred brand (optional)"
                        className="pb-input"
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={localPrice}
                        onChange={(e) => setLocalPrice(e.target.value)}
                        placeholder="Local kirana ₹ / unit (optional)"
                        className="pb-input"
                      />
                    </div>
                  ) : null}
                </div>

                <button type="submit" className="pb-btn-primary w-full sm:w-auto">
                  <Plus className="h-4 w-4" /> Add Item
                </button>

                <div className="border-t border-[var(--pb-border)] pt-3">
                  <div className="mb-2 text-xs font-semibold text-[var(--pb-text-secondary)]">
                    Frequently purchased staples:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {COMMON_INDIAN_GROCERIES.slice(0, 8).map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => void handleQuickAdd(preset)}
                        className="min-h-[44px] rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-3 py-2 text-xs font-bold hover:border-[#087F5B]"
                      >
                        + {preset.name} ({preset.unit})
                      </button>
                    ))}
                  </div>
                </div>
              </form>

              {/* Current Items */}
              <div className="pb-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-base font-bold">Your Items ({realListItems.length})</div>
                  {localTotalCost > 0 ? (
                    <div className="rounded-xl bg-[#E8F8F0] px-3 py-1.5 text-xs font-bold text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200">
                      Local kirana est: {formatMoney(localTotalCost, currency)}
                    </div>
                  ) : null}
                </div>

                {realListItems.length === 0 ? (
                  <EmptyState
                    icon={ShoppingBasket}
                    title="Your grocery list is empty"
                    description="Add items above, scan a bill, or try the 5-item sample grocery list."
                    action={
                      <button
                        type="button"
                        onClick={handleStartSampleDemo}
                        className="pb-btn-secondary text-xs"
                      >
                        <Sparkles className="h-4 w-4 text-[#087F5B]" />
                        {t(lang, 'trySampleList')}
                      </button>
                    }
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {realListItems.map((it) => (
                      <li
                        key={it.id}
                        className={`rounded-2xl border border-[var(--pb-border)] p-3.5 ${
                          it.purchased ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => void toggleItemPurchased(it.id)}
                              aria-label={`Mark ${it.name} purchased`}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#087F5B]"
                            >
                              {it.purchased ? (
                                <CheckSquare className="h-5 w-5" />
                              ) : (
                                <Square className="h-5 w-5" />
                              )}
                            </button>
                            <div className="min-w-0 pt-1">
                              <div className={`font-bold text-sm sm:text-base ${it.purchased ? 'line-through' : ''}`}>
                                {it.name}
                              </div>
                              <div className="text-xs text-[var(--pb-text-secondary)]">
                                {it.quantity} {it.unit}
                                {it.preferredBrand ? ` • ${it.preferredBrand}` : ''}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => void deleteShoppingItem(it.id)}
                            aria-label={`Delete ${it.name}`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#C2413B]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--pb-border)] pt-2.5 text-xs">
                          <label htmlFor={`local-price-${it.id}`} className="font-semibold text-[var(--pb-text-secondary)]">
                            Local Kirana ₹/{it.unit}:
                          </label>
                          <input
                            key={`${it.id}-${it.localShopPrice ?? 'empty'}`}
                            id={`local-price-${it.id}`}
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.01"
                            defaultValue={it.localShopPrice ?? ''}
                            placeholder="Optional ₹"
                            onBlur={async (e) => {
                              const raw = e.target.value.trim();
                              const val = raw ? Math.max(0, Number(raw)) : null;
                              if (val === (it.localShopPrice ?? null)) return;
                              const res = await updateItemLocalPrice(it.id, val);
                              if (res.ok && val !== null) {
                                await upsertPriceQuote(
                                  {
                                    itemId: it.id,
                                    store: 'Local shop',
                                    price: val,
                                    packQuantity: 1,
                                    packUnit: it.unit,
                                    pricingMode: 'loose',
                                    discountAmount: 0,
                                    inStock: true,
                                    pinCode: data.profile.pinCode || undefined,
                                    dataSource: 'Local shop quote',
                                    isVerifiedLive: false,
                                  },
                                  it.name,
                                );
                              } else if (res.ok && val === null) {
                                const existingLocalQuote = data.priceQuotes.find(
                                  (q) => q.itemId === it.id && q.store === 'Local shop',
                                );
                                if (existingLocalQuote) {
                                  await deletePriceQuote(existingLocalQuote.id);
                                }
                              }
                            }}
                            className="pb-input min-h-[44px] w-28 px-3 py-1.5 text-sm font-bold"
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          {effectiveBasketItems.length > 0 ? (
            <button
              type="button"
              onClick={() => setStep('prices')}
              className="pb-btn-primary w-full"
            >
              {t(lang, 'nextStorePrices')} →
            </button>
          ) : null}
        </div>
      ) : null}

      {/* STEP 2: COMPARE PRICES & STORE RULES */}
      {step === 'prices' ? (
        <div className="space-y-4">
          {basketResult.unitIssues.length > 0 ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 space-y-2 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
            >
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-5 w-5 shrink-0 text-[#B45309]" />
                {t(lang, 'fixUnitHeading')}
              </div>
              <ul className="space-y-2 text-xs">
                {basketResult.unitIssues.map((issue, idx) => (
                  <li
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 p-2.5 dark:bg-slate-900/70"
                  >
                    <span>{issue.message}</span>
                    {!isDemoMode && issue.store ? (
                      <button
                        type="button"
                        onClick={() => {
                          setItemId(issue.itemId);
                          setStore(issue.store!);
                          setPackQty(String(issue.packQuantity ?? 1));
                          setPackUnit(issue.itemUnit || 'kg');
                        }}
                        className="pb-btn-secondary min-h-[40px] px-3 text-xs"
                      >
                        Fix Unit
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {!isDemoMode ? (
            <form onSubmit={handleSaveQuote} className="pb-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="pb-heading-section">Enter Store Price</h2>
                <div className="flex items-center gap-1.5 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-3 py-1">
                  <MapPin className="h-4 w-4 text-[#087F5B]" />
                  <input
                    type="text"
                    maxLength={6}
                    inputMode="numeric"
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    onBlur={() => {
                      if (pinCode.length === 6 || pinCode.length === 0) {
                        void updateProfile({ pinCode });
                      }
                    }}
                    placeholder="PIN (opt)"
                    aria-label="6-digit delivery PIN code"
                    className="min-h-[38px] w-24 bg-transparent text-xs font-bold focus:outline-none"
                  />
                </div>
              </div>

              {realListItems.length === 0 ? (
                <EmptyState
                  icon={ShoppingBasket}
                  title="Add items to your list first"
                  description="Go back to Step 1 to add items, or try the 5-item sample list."
                  action={
                    <button
                      type="button"
                      onClick={() => setStep('list')}
                      className="pb-btn-secondary text-xs"
                    >
                      Go to 1. Add Items
                    </button>
                  }
                />
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="quote-item" className="mb-1 block text-xs font-semibold">
                        Item
                      </label>
                      <select
                        id="quote-item"
                        value={itemId}
                        onChange={(e) => setItemId(e.target.value)}
                        required
                        className="pb-input"
                      >
                        {realListItems.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} ({it.quantity} {it.unit})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="quote-store" className="mb-1 block text-xs font-semibold">
                        Store
                      </label>
                      <select
                        id="quote-store"
                        value={store}
                        onChange={(e) => setStore(e.target.value)}
                        className="pb-input"
                      >
                        {DEFAULT_STORES.map((s) => (
                          <option key={s} value={s}>
                            {s === 'Local shop' ? 'Local Kirana Store' : s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="quote-price" className="mb-1 block text-xs font-semibold">
                        Pack / Rate Price (₹)
                      </label>
                      <input
                        id="quote-price"
                        type="number"
                        inputMode="decimal"
                        required
                        min={0}
                        step="0.01"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="e.g. 50"
                        className="pb-input font-bold"
                      />
                    </div>

                    <div>
                      <label htmlFor="quote-pack-qty" className="mb-1 block text-xs font-semibold">
                        Pack Size & Unit
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="quote-pack-qty"
                          type="number"
                          inputMode="decimal"
                          min="0.01"
                          step="0.01"
                          value={packQty}
                          onChange={(e) => setPackQty(e.target.value)}
                          className="pb-input w-24"
                        />
                        <select
                          aria-label="Pack unit"
                          value={packUnit}
                          onChange={(e) => setPackUnit(e.target.value)}
                          className="pb-input flex-1"
                        >
                          {GROCERY_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowQuoteOptional((v) => !v)}
                      className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[var(--pb-text-secondary)]"
                    >
                      {showQuoteOptional ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                      Optional: Discount, Loose/Pack & Stock status
                    </button>
                    {showQuoteOptional ? (
                      <div className="mt-2 grid gap-3 sm:grid-cols-3">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          value={discountAmount}
                          onChange={(e) => setDiscountAmount(e.target.value)}
                          placeholder="Pack discount ₹"
                          className="pb-input"
                        />
                        <select
                          value={pricingMode}
                          onChange={(e) => setPricingMode(e.target.value as 'pack' | 'loose')}
                          className="pb-input"
                        >
                          <option value="pack">Sealed Pack (round up packs)</option>
                          <option value="loose">Loose Weight (exact pro-rata)</option>
                        </select>
                        <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={inStock}
                            onChange={(e) => setInStock(e.target.checked)}
                            className="h-5 w-5 accent-[#087F5B]"
                          />
                          In stock
                        </label>
                      </div>
                    ) : null}
                  </div>

                  <button type="submit" className="pb-btn-primary w-full sm:w-auto">
                    <Plus className="h-4 w-4" /> Save Store Price
                  </button>
                </>
              )}
            </form>
          ) : null}

          {/* Recorded Quotes */}
          <div className="pb-card p-5 space-y-3">
            <h2 className="pb-heading-section">Store Quotes ({effectiveQuotes.length})</h2>
            {effectiveQuotes.length === 0 ? (
              <p className="text-xs text-[var(--pb-text-secondary)]">
                No store prices entered yet. Add prices above to compare stores.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {effectiveQuotes.map((q) => {
                  const item = effectiveBasketItems.find((it) => it.id === q.itemId);
                  const net = Math.max(0, q.price - (q.discountAmount ?? 0));
                  const src = getQuoteSourceLabel(q, lang);
                  return (
                    <li
                      key={q.id || `${q.itemId}-${q.store}`}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--pb-border)] p-3.5 text-sm"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="font-bold">
                          {item?.name || 'Item'} —{' '}
                          <span className="text-[#087F5B] dark:text-emerald-300">{q.store}</span>
                        </div>
                        <div className="text-xs text-[var(--pb-text-secondary)]">
                          {formatMoney(net, currency)} for {q.packQuantity ?? 1}{' '}
                          {q.packUnit ?? item?.unit ?? 'pack'} •{' '}
                          {q.inStock !== false ? (
                            <span className="font-semibold text-[#087F5B]">In Stock</span>
                          ) : (
                            <span className="font-semibold text-[#C2413B]">Out of Stock</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--pb-text-secondary)]">
                          <Clock className="h-3 w-3" />
                          <span
                            className={`rounded px-1.5 py-0.5 font-bold ${
                              src.isOutdated
                                ? 'bg-amber-100 text-[#B45309]'
                                : 'bg-[var(--pb-surface-muted)]'
                            }`}
                          >
                            {src.label}
                          </span>
                          <span>• {formatCheckedLabel(q.checkedAt)}</span>
                        </div>
                      </div>
                      {!isDemoMode && q.id ? (
                        <button
                          type="button"
                          onClick={() => void deletePriceQuote(q.id!)}
                          aria-label="Delete quote"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#C2413B]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Store Fees, Handling, Coupons & Membership Rules */}
          {!isDemoMode ? (
            <div className="pb-card overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedFeesOpen((v) => !v)}
                aria-expanded={advancedFeesOpen}
                className="flex min-h-[54px] w-full items-center justify-between gap-3 px-5 py-3 text-left"
              >
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Truck className="h-4 w-4 text-[#087F5B]" />
                  <span>{t(lang, 'advancedStoreSettings')}</span>
                  {configuredRulesCount > 0 ? (
                    <span className="rounded-lg bg-[#E8F8F0] px-2 py-0.5 text-[11px] font-bold text-[#065F46]">
                      {configuredRulesCount} active
                    </span>
                  ) : null}
                </div>
                {advancedFeesOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {advancedFeesOpen ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await upsertStoreConfig({
                      store: cfgStore,
                      deliveryFee: Math.max(0, Number(deliveryFee) || 0),
                      platformFee: Math.max(0, Number(platformFee) || 0),
                      handlingFee: Math.max(0, Number(handlingFee) || 0),
                      minOrderAmount: Math.max(0, Number(minOrderAmount) || 0),
                      freeDeliveryAbove: freeAbove.trim() ? Math.max(0, Number(freeAbove)) : null,
                      discountAmount: Math.max(0, Number(storeDiscount) || 0),
                      couponCode: couponCode.trim() || null,
                      couponMinOrder: couponMinOrder.trim() ? Math.max(0, Number(couponMinOrder)) : null,
                      couponPercent: couponPercent.trim()
                        ? Math.min(100, Math.max(0, Number(couponPercent)))
                        : null,
                      couponMaxDiscount: couponMaxDiscount.trim()
                        ? Math.max(0, Number(couponMaxDiscount))
                        : null,
                      membershipFreeDelivery,
                      membershipNote: membershipNote.trim(),
                    });
                    if (res.ok) pushToast(`Updated rules for ${cfgStore}.`, 'success');
                  }}
                  className="border-t border-[var(--pb-border)] p-5 space-y-4"
                >
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="mb-1 block text-xs font-semibold">Store</label>
                      <select
                        value={cfgStore}
                        onChange={(e) => setCfgStore(e.target.value)}
                        className="pb-input"
                      >
                        {DEFAULT_STORES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Delivery Fee (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={deliveryFee}
                        onChange={(e) => setDeliveryFee(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Platform Fee (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={platformFee}
                        onChange={(e) => setPlatformFee(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Handling Charge (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={handlingFee}
                        onChange={(e) => setHandlingFee(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Min Order Value (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={minOrderAmount}
                        onChange={(e) => setMinOrderAmount(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Free Delivery Above (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={freeAbove}
                        onChange={(e) => setFreeAbove(e.target.value)}
                        placeholder="e.g. 499"
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Flat Discount (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={storeDiscount}
                        onChange={(e) => setStoreDiscount(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Coupon Code (opt)</label>
                      <input
                        type="text"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                        placeholder="e.g. SAVE10"
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Coupon Min Order (₹)</label>
                      <input
                        type="number"
                        min={0}
                        value={couponMinOrder}
                        onChange={(e) => setCouponMinOrder(e.target.value)}
                        placeholder="e.g. 500"
                        className="pb-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Coupon % & Max Cap</label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={couponPercent}
                          onChange={(e) => setCouponPercent(e.target.value)}
                          placeholder="%"
                          className="pb-input w-20"
                        />
                        <input
                          type="number"
                          min={0}
                          value={couponMaxDiscount}
                          onChange={(e) => setCouponMaxDiscount(e.target.value)}
                          placeholder="Max ₹"
                          className="pb-input flex-1"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-3">
                      <label className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold">
                        <input
                          type="checkbox"
                          checked={membershipFreeDelivery}
                          onChange={(e) => setMembershipFreeDelivery(e.target.checked)}
                          className="h-5 w-5 accent-[#087F5B]"
                        />
                        Store Membership active (waives delivery fee)
                      </label>
                      <input
                        type="text"
                        value={membershipNote}
                        onChange={(e) => setMembershipNote(e.target.value)}
                        placeholder="Membership note (e.g. Swiggy One / BB Star)"
                        className="pb-input flex-1 min-w-[200px]"
                      />
                    </div>
                  </div>
                  <button type="submit" className="pb-btn-secondary">
                    Save Store Rules
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}

          {/* Product Price History */}
          {data.priceHistory.length > 0 ? (
            <div className="pb-card p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold">
                <History className="h-4 w-4 text-[#087F5B]" />
                Recent Recorded Price History ({data.priceHistory.length})
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {data.priceHistory.slice(0, 6).map((h) => (
                  <div key={h.id} className="rounded-xl bg-[var(--pb-surface-muted)] p-2.5">
                    <div className="font-bold">
                      {h.itemName} • {h.store}
                    </div>
                    <div className="text-[var(--pb-text-secondary)]">
                      {formatMoneyClean(h.price, currency)} / {h.packQuantity} {h.packUnit} ({formatCheckedLabel(h.checkedAt)})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Honest Provider Architecture Info */}
          <div className="pb-card overflow-hidden">
            <button
              type="button"
              onClick={() => setProviderInfoOpen((v) => !v)}
              aria-expanded={providerInfoOpen}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-5 py-3 text-left"
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[var(--pb-text-secondary)]">
                <Server className="h-4 w-4 text-[#087F5B]" />
                <span>Store Integration & Source Policy</span>
              </div>
              {providerInfoOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {providerInfoOpen ? (
              <div className="border-t border-[var(--pb-border)] p-5 space-y-3">
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  PaisaBachao never uses unauthorized scraping or fake live prices. Stores without authorized API credentials clearly display &ldquo;Manual Only&rdquo;.
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {(providerStatuses.length
                    ? providerStatuses
                    : DEFAULT_STORES.map((s) => ({
                        store: s,
                        mode: 'manual_only',
                        configured: s === 'Local shop',
                        supportsPinCode: true,
                        requiresPartnerApproval: s !== 'Local shop',
                        officialDocsUrl: OFFICIAL_STORE_URLS[s] ?? null,
                        message:
                          s === 'Local shop'
                            ? 'Local kirana prices entered by you.'
                            : 'No open live storefront API; manual quote entry active.',
                      }))
                  ).map((p) => (
                    <div
                      key={p.store}
                      className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span>{p.store}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] ${
                            p.mode === 'authorized_api' && p.configured
                              ? 'bg-[#E8F8F0] text-[#065F46]'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {p.mode === 'authorized_api' && p.configured ? 'Connected API' : 'Manual Only'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--pb-text-secondary)]">{p.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {effectiveBasketItems.length > 0 ? (
            <button
              type="button"
              onClick={() => setStep('bill')}
              className="pb-btn-primary w-full"
            >
              {t(lang, 'nextFinalBill')} →
            </button>
          ) : null}
        </div>
      ) : null}

      {/* STEP 3: RESULTS */}
      {step === 'bill' ? (
        <div className="space-y-4">
          <div className="pb-card p-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPreference('max_savings')}
                className={`min-h-[44px] rounded-xl px-3.5 text-xs font-bold ${
                  preference === 'max_savings'
                    ? 'bg-[#087F5B] text-white'
                    : 'border border-[var(--pb-border)]'
                }`}
              >
                {t(lang, 'lowestFinalBill')}
              </button>
              <button
                type="button"
                onClick={() => setPreference('fewer_deliveries')}
                className={`min-h-[44px] rounded-xl px-3.5 text-xs font-bold ${
                  preference === 'fewer_deliveries'
                    ? 'bg-[#087F5B] text-white'
                    : 'border border-[var(--pb-border)]'
                }`}
              >
                {t(lang, 'fewerDeliveries')}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <label className="inline-flex min-h-[44px] items-center gap-2">
                <input
                  type="checkbox"
                  checked={enforceMinOrder}
                  onChange={(e) => setEnforceMinOrder(e.target.checked)}
                  className="h-5 w-5 accent-[#087F5B]"
                />
                Enforce min order
              </label>
              {!isDemoMode && realListItems.some((it) => it.purchased) ? (
                <label className="inline-flex min-h-[44px] items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includePurchased}
                    onChange={(e) => setIncludePurchased(e.target.checked)}
                    className="h-5 w-5 accent-[#087F5B]"
                  />
                  Include purchased
                </label>
              ) : null}
            </div>
          </div>

          {basketResult.status === 'empty_items' ? (
            <div className="pb-card p-6">
              <EmptyState
                icon={Scale}
                title="No grocery items yet"
                description="Add items in Step 1 or try our 5-item sample grocery list."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={() => setStep('list')} className="pb-btn-primary text-xs">
                      1. Add Items
                    </button>
                    <button type="button" onClick={handleStartSampleDemo} className="pb-btn-secondary text-xs">
                      <Sparkles className="h-4 w-4 text-[#087F5B]" /> {t(lang, 'trySampleList')}
                    </button>
                  </div>
                }
              />
            </div>
          ) : basketResult.status === 'unit_mismatch' ? (
            <div
              role="alert"
              className="pb-card border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 space-y-3 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
            >
              <div className="flex items-center gap-2 font-bold text-base">
                <AlertTriangle className="h-5 w-5 text-[#B45309]" />
                {t(lang, 'fixUnitHeading')}
              </div>
              <ul className="list-disc pl-5 text-xs space-y-1">
                {basketResult.unitIssues.map((u, idx) => (
                  <li key={idx}>{u.message}</li>
                ))}
              </ul>
              <button type="button" onClick={() => setStep('prices')} className="pb-btn-primary text-xs">
                Fix in 2. Compare
              </button>
            </div>
          ) : basketResult.status === 'missing_quotes' ? (
            <div className="pb-card border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 space-y-3 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
              <div className="flex items-center gap-2 font-bold text-base">
                <AlertTriangle className="h-5 w-5 text-[#B45309]" />
                Missing in-stock store prices
              </div>
              <p className="text-xs">
                Unavailable items are never silently treated as free. Add at least one in-stock quote for:
              </p>
              <ul className="list-disc pl-5 text-xs font-semibold space-y-1">
                {basketResult.missingItems.map((m) => (
                  <li key={m.itemId}>
                    {m.itemName} (
                    {m.reason === 'all_out_of_stock'
                      ? `out of stock at ${m.outOfStockStores.join(', ')}`
                      : 'no store price entered'}
                    )
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => setStep('prices')} className="pb-btn-primary text-xs">
                Add Prices in Step 2
              </button>
            </div>
          ) : basketResult.status === 'no_valid_basket' ? (
            <div
              role="alert"
              className="pb-card border-2 border-red-300 bg-red-50 p-5 text-sm text-red-950 space-y-3 dark:border-red-800 dark:bg-red-950/50 dark:text-red-100"
            >
              <div className="flex items-center gap-2 text-lg font-extrabold text-[#C2413B]">
                <ShieldAlert className="h-5 w-5 shrink-0" />
                {t(lang, 'orderNotPossible')}
              </div>
              <p className="text-xs">
                No store combination satisfies all minimum order requirements. Invalid minimum-order combinations are never recommended.
              </p>
              {basketResult.shortfallSummary.map((sf) => (
                <div
                  key={sf.store}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs dark:bg-slate-900"
                >
                  <span className="font-bold">{sf.store}</span>
                  <span>
                    Subtotal {formatMoney(sf.subtotal, currency)} / Min{' '}
                    {formatMoney(sf.minOrderAmount, currency)} —{' '}
                    <strong className="text-[#C2413B]">
                      Shortfall {formatMoney(sf.shortfall, currency)}
                    </strong>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {/* 3 Clear Recommendations: 1. Lowest Total Price | 2. Best Single Store | 3. Best Multi-Store */}
              <div className="grid gap-3 md:grid-cols-3">
                {basketResult.recommendedBasket ? (
                  <div className="rounded-2xl border-2 border-[#087F5B] bg-[#E8F8F0]/70 p-4 dark:bg-emerald-950/40">
                    <div className="flex items-center justify-between text-xs font-extrabold uppercase text-[#065F46] dark:text-emerald-300">
                      <span>1. {t(lang, 'lowestFinalBill')}</span>
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div className="mt-1 text-2xl sm:text-3xl font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-200">
                      {formatMoney(basketResult.recommendedBasket.totalPayable, currency)}
                    </div>
                    <div className="mt-1 text-xs font-bold">{basketResult.recommendedBasket.label}</div>
                    {basketResult.estimatedSavingsVsWorstSingleStore > 0 ? (
                      <div className="mt-2 inline-block rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#087F5B] dark:bg-slate-900">
                        Potential saving: {formatMoney(basketResult.estimatedSavingsVsWorstSingleStore, currency)}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {basketResult.cheapestSingleStore ? (
                  <div className="pb-card p-4">
                    <div className="text-xs font-extrabold uppercase text-[var(--pb-text-secondary)]">
                      2. {t(lang, 'bestSingleStore')}
                    </div>
                    <div className="mt-1 text-2xl font-extrabold tabular-nums">
                      {formatMoney(basketResult.cheapestSingleStore.totalPayable, currency)}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {basketResult.cheapestSingleStore.label} (1 delivery)
                    </div>
                  </div>
                ) : (
                  <div className="pb-card p-4">
                    <div className="text-xs font-extrabold uppercase text-[var(--pb-text-secondary)]">
                      2. {t(lang, 'bestSingleStore')}
                    </div>
                    <p className="mt-2 text-xs text-[var(--pb-text-secondary)]">
                      No single store has all items in stock while meeting its minimum order.
                    </p>
                  </div>
                )}

                {basketResult.bestStrictMultiStore ? (
                  <div className="pb-card p-4">
                    <div className="text-xs font-extrabold uppercase text-[var(--pb-text-secondary)]">
                      3. {t(lang, 'bestMultiStore')}
                    </div>
                    <div className="mt-1 text-2xl font-extrabold tabular-nums">
                      {formatMoney(basketResult.bestStrictMultiStore.totalPayable, currency)}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--pb-text-secondary)]">
                      {basketResult.bestStrictMultiStore.label} ({basketResult.bestStrictMultiStore.storeCount} stores)
                    </div>
                  </div>
                ) : (
                  <div className="pb-card p-4">
                    <div className="text-xs font-extrabold uppercase text-[var(--pb-text-secondary)]">
                      3. {t(lang, 'bestMultiStore')}
                    </div>
                    <p className="mt-2 text-xs text-[var(--pb-text-secondary)]">
                      Single-store ordering is the most practical valid choice for these items.
                    </p>
                  </div>
                )}
              </div>

              {/* Action Bar: Copy | Share | Save Comparison */}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void handleCopyShoppingList()} className="pb-btn-secondary text-xs">
                  <Copy className="h-4 w-4" /> Copy Shopping List
                </button>
                <button type="button" onClick={() => void handleShareShoppingList()} className="pb-btn-secondary text-xs">
                  <Share2 className="h-4 w-4" /> Share List
                </button>
                <button type="button" onClick={() => void handleSaveComparison()} className="pb-btn-primary text-xs">
                  <Bookmark className="h-4 w-4" /> Save Comparison
                </button>
              </div>

              {/* Store-by-store Exact Breakdown + Mark Purchased + Official Store Links */}
              {basketResult.recommendedBasket ? (
                <div className="space-y-3">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--pb-text-secondary)]">
                    Which items to buy from each store
                  </h2>
                  {basketResult.recommendedBasket.stores.map((sb) => {
                    const isOpen = expandedStores[sb.store] ?? true;
                    const officialUrl = safeExternalUrl(OFFICIAL_STORE_URLS[sb.store]);
                    return (
                      <div key={sb.store} className="pb-card overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedStores((prev) => ({ ...prev, [sb.store]: !isOpen }))
                          }
                          aria-expanded={isOpen}
                          className="flex min-h-[60px] w-full items-center justify-between gap-3 p-4 text-left hover:bg-[var(--pb-surface-muted)]"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-extrabold">{sb.store}</span>
                              <span className="rounded-md bg-[var(--pb-surface-muted)] px-2 py-0.5 text-[11px] font-bold">
                                {sb.items.length} items
                              </span>
                              {sb.membershipFreeDeliveryApplied ? (
                                <span className="rounded-md bg-[#E8F8F0] px-2 py-0.5 text-[10px] font-bold text-[#065F46]">
                                  Membership Free Delivery
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
                              {sb.meetsMinOrder
                                ? sb.minOrderAmount > 0
                                  ? `Clears min ₹${sb.minOrderAmount}`
                                  : 'No min order'
                                : `Shortfall ₹${sb.minOrderShortfall.toFixed(2)}`}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-lg font-extrabold tabular-nums text-[#087F5B]">
                              {formatMoney(sb.totalPayable, currency)}
                            </span>
                            {isOpen ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                          </div>
                        </button>

                        {isOpen ? (
                          <div className="border-t border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-4 space-y-3 text-xs">
                            <ul className="space-y-2">
                              {sb.items.map((it) => {
                                const realIt = !isDemoMode
                                  ? realListItems.find((r) => r.id === it.itemId)
                                  : null;
                                const src = getQuoteSourceLabel(it, lang);
                                return (
                                  <li key={it.itemId} className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2 min-w-0">
                                      {realIt ? (
                                        <button
                                          type="button"
                                          onClick={() => void toggleItemPurchased(realIt.id)}
                                          aria-label={`Mark ${it.itemName} purchased`}
                                          className="mt-0.5 text-[#087F5B]"
                                        >
                                          {realIt.purchased ? (
                                            <CheckSquare className="h-4 w-4" />
                                          ) : (
                                            <Square className="h-4 w-4" />
                                          )}
                                        </button>
                                      ) : null}
                                      <div className="min-w-0">
                                        <div className="font-bold">
                                          {it.itemName} ({it.quantity} {it.unit})
                                        </div>
                                        <div className="text-[11px] text-[var(--pb-text-secondary)]">
                                          {it.packsRequired} × {it.packQuantity} {it.packUnit} @{' '}
                                          {formatMoney(it.netPackPrice, currency)} • {src.label}
                                        </div>
                                      </div>
                                    </div>
                                    <span className="shrink-0 font-extrabold tabular-nums">
                                      {formatMoney(it.lineTotal, currency)}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>

                            <div className="border-t border-[var(--pb-border)] pt-2.5 space-y-1">
                              <div className="flex justify-between">
                                <span>Items subtotal</span>
                                <span className="font-bold tabular-nums">
                                  {formatMoney(sb.itemsSubtotal, currency)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Delivery + Platform + Handling</span>
                                <span className="font-bold tabular-nums">
                                  {formatMoney(sb.deliveryFee + sb.platformFee + sb.handlingFee, currency)}
                                </span>
                              </div>
                              {sb.storeDiscount + sb.couponDiscount > 0 ? (
                                <div className="flex justify-between text-[#087F5B]">
                                  <span>
                                    Discounts{sb.couponAppliedCode ? ` (${sb.couponAppliedCode})` : ''}
                                  </span>
                                  <span className="font-bold tabular-nums">
                                    -{formatMoney(sb.storeDiscount + sb.couponDiscount, currency)}
                                  </span>
                                </div>
                              ) : null}
                            </div>

                            {officialUrl ? (
                              <a
                                href={officialUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[48px] items-center gap-1.5 font-bold text-[#065F46] hover:underline dark:text-emerald-300"
                              >
                                Open {sb.store} Official Store <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Incomplete Stores Notice (Never compared as complete baskets!) */}
              {basketResult.incompleteSingleStores.length > 0 ? (
                <div className="pb-card p-4 space-y-2 border-amber-200 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20">
                  <div className="text-xs font-extrabold uppercase text-[#B45309]">
                    Incomplete Store Baskets (Excluded from single-store winners)
                  </div>
                  <ul className="space-y-1 text-xs text-[var(--pb-text-secondary)]">
                    {basketResult.incompleteSingleStores.map((inc) => (
                      <li key={inc.store}>
                        <strong>{inc.store}</strong> covers {inc.coveredCount}/{inc.totalCount} items (missing:{' '}
                        {inc.missingItemNames.join(', ')}) — cannot be compared as a complete basket.
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Complete Single-Store Options */}
              {basketResult.singleStoreBaskets.length > 0 ? (
                <div className="pb-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSingleStores((v) => !v)}
                    aria-expanded={showSingleStores}
                    className="flex min-h-[52px] w-full items-center justify-between px-5 py-3 text-left text-sm font-bold"
                  >
                    <span>
                      All Complete Single-Store Totals ({basketResult.singleStoreBaskets.length})
                    </span>
                    {showSingleStores ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {showSingleStores ? (
                    <div className="border-t border-[var(--pb-border)] p-4 space-y-2.5">
                      {basketResult.singleStoreBaskets.map((sb) => (
                        <div
                          key={sb.label}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pb-border)] p-3 text-xs sm:text-sm"
                        >
                          <div>
                            <div className="font-bold">{sb.label}</div>
                            <div className="text-xs text-[var(--pb-text-secondary)]">
                              Items {formatMoney(sb.itemsSubtotal, currency)} + Fees{' '}
                              {formatMoney(sb.totalDeliveryAndPlatformFees, currency)}
                              {!sb.meetsAllMinOrders ? ` • ${sb.minOrderWarnings[0]}` : ''}
                            </div>
                          </div>
                          <div className="text-base font-extrabold tabular-nums">
                            {formatMoney(sb.totalPayable, currency)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Saved Comparisons History */}
              {data.savedComparisons.length > 0 ? (
                <div className="pb-card p-5 space-y-3">
                  <h3 className="text-sm font-bold">Saved Comparisons ({data.savedComparisons.length})</h3>
                  <div className="space-y-2">
                    {data.savedComparisons.slice(0, 5).map((sc) => (
                      <div
                        key={sc.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--pb-surface-muted)] px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-bold">
                            {sc.name} — {sc.recommendedLabel}
                          </div>
                          <div className="text-[var(--pb-text-secondary)]">
                            Total {formatMoney(sc.totalPayable, currency)} • {sc.itemCount} items •{' '}
                            {formatCheckedLabel(sc.createdAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void deleteSavedComparison(sc.id)}
                          aria-label="Delete saved comparison"
                          className="p-2 text-[#C2413B]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
