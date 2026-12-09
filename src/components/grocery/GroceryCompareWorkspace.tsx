import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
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
import { formatMoney } from '@/lib/format';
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
    updateProfile,
    pushToast,
  } = useData();

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;

  const [step, setStep] = useState<GroceryFlowStep>(initialStep);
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
  const [discountAmount, setDiscountAmount] = useState('0');
  const [inStock, setInStock] = useState(true);
  const [pinCode, setPinCode] = useState(data.profile.pinCode || '');
  const [showQuoteOptional, setShowQuoteOptional] = useState(false);

  // Advanced Store Fee Settings (collapsed unless needed!)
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
        minOrderAmount: 0,
        freeDeliveryAbove: null,
        discountAmount: 0,
      },
    [data.storeConfigs, cfgStore],
  );
  const [deliveryFee, setDeliveryFee] = useState(String(currentStoreCfg.deliveryFee));
  const [platformFee, setPlatformFee] = useState(String(currentStoreCfg.platformFee));
  const [minOrderAmount, setMinOrderAmount] = useState(String(currentStoreCfg.minOrderAmount));
  const [freeAbove, setFreeAbove] = useState(
    currentStoreCfg.freeDeliveryAbove !== null ? String(currentStoreCfg.freeDeliveryAbove) : '',
  );
  const [storeDiscount, setStoreDiscount] = useState(String(currentStoreCfg.discountAmount));

  // Comparison options & expandable store cards
  const [preference, setPreference] = useState<BasketPreference>('max_savings');
  const [enforceMinOrder, setEnforceMinOrder] = useState(true);
  const [expandedStores, setExpandedStores] = useState<Record<string, boolean>>({});
  const [showSingleStores, setShowSingleStores] = useState(false);

  useEffect(() => {
    setDeliveryFee(String(currentStoreCfg.deliveryFee));
    setPlatformFee(String(currentStoreCfg.platformFee));
    setMinOrderAmount(String(currentStoreCfg.minOrderAmount));
    setFreeAbove(
      currentStoreCfg.freeDeliveryAbove !== null ? String(currentStoreCfg.freeDeliveryAbove) : '',
    );
    setStoreDiscount(String(currentStoreCfg.discountAmount));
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
        // Offline / static preview fallback
      });
  }, []);

  // Effective dataset (either isolated 5-item demo OR real user list)
  const effectiveBasketItems: BasketInputItem[] = useMemo(() => {
    if (demoDataset) return demoDataset.items;
    return realListItems.map((it) => ({
      id: it.id,
      name: it.name,
      quantity: it.quantity,
      unit: it.unit,
    }));
  }, [demoDataset, realListItems]);

  const effectiveQuotes: BasketQuote[] = useMemo(() => {
    if (demoDataset) return demoDataset.quotes;
    const ids = new Set(realListItems.map((it) => it.id));
    return data.priceQuotes.filter((q) => ids.has(q.itemId));
  }, [demoDataset, realListItems, data.priceQuotes]);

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
          c.minOrderAmount > 0 ||
          c.discountAmount > 0 ||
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
    const res = await upsertPriceQuote({
      itemId,
      store,
      price: Math.max(0, Number(price) || 0),
      packQuantity: Math.max(0.001, Number(packQty) || 1),
      packUnit: cleanPackUnit,
      discountAmount: Math.max(0, Number(discountAmount) || 0),
      inStock,
      pinCode: pinCode || undefined,
      dataSource: store === 'Local shop' ? 'Local shop quote' : 'Manual user check',
      isVerifiedLive: false,
    });
    if (!res.ok) return;
    setPrice('');
    setDiscountAmount('0');
    pushToast('Store price saved.', 'success');
  };

  const toggleStoreExpanded = (storeName: string) => {
    setExpandedStores((prev) => ({ ...prev, [storeName]: !prev[storeName] }));
  };

  const localTotalCost = realListItems.reduce((sum, it) => {
    if (it.localShopPrice === null || it.localShopPrice === undefined) return sum;
    return sum + it.localShopPrice * it.quantity;
  }, 0);

  const showFewerDeliveriesCard =
    basketResult.status === 'ok' &&
    basketResult.fewerDeliveriesBasket !== null &&
    basketResult.cheapestMultiStore !== null &&
    (basketResult.fewerDeliveriesBasket.storeCount <
      basketResult.cheapestMultiStore.storeCount ||
      basketResult.fewerDeliveriesBasket.label !== basketResult.cheapestMultiStore.label);

  return (
    <div className="space-y-5">
      {/* Header + Demo Trigger */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            {t(lang, 'grocery')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {lang === 'hi'
              ? 'लिस्ट बनाएं, स्टोर के दाम जोड़ें और असली फाइनल बिल देखें।'
              : lang === 'hg'
                ? 'List banao, store prices daalo aur sabse kam final bill dekho.'
                : 'Build your list, enter store prices, and compare final payable bills.'}
          </p>
        </div>

        {!isDemoMode ? (
          <button
            type="button"
            onClick={handleStartSampleDemo}
            className="pb-btn-secondary shrink-0 border-brand-300 bg-brand-50/70 text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-200"
          >
            <Sparkles className="h-4 w-4 text-brand-600" />
            {t(lang, 'trySampleList')}
          </button>
        ) : null}
      </div>

      {/* Demo Banner — strictly isolated, never auto-saved */}
      {isDemoMode ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-bold">{t(lang, 'demoBanner')}</div>
              <p className="text-xs opacity-90">
                {lang === 'hi'
                  ? 'यह केवल डेमो प्रीव्यू है।'
                  : lang === 'hg'
                    ? 'Aap abhi 5 items ka demo preview dekh rahe hain.'
                    : 'Previewing 5 Indian grocery items across Blinkit, BigBasket & Local shop.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExitDemo}
            className="pb-btn-secondary shrink-0 border-amber-400 bg-white text-xs text-amber-950 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-100"
          >
            {t(lang, 'exitDemo')}
          </button>
        </div>
      ) : null}

      {/* 3-Step Flow Stepper: 1. List banao -> 2. Store prices add karo -> 3. Final bill dekho */}
      <div
        role="tablist"
        aria-label="Grocery comparison steps"
        className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900"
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
              onClick={() => setStep(key)}
              className={`min-h-[44px] rounded-xl px-2 py-2 text-center text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* STEP 1: LIST BANAO */}
      {step === 'list' ? (
        <div className="space-y-4">
          {isDemoMode ? (
            <div className="pb-card p-4 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">Sample 5-Item Ration List (Demo)</h2>
                <button
                  type="button"
                  onClick={handleExitDemo}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  {t(lang, 'exitDemo')}
                </button>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {demoDataset.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-3 text-sm">
                    <span className="font-semibold">{item.name}</span>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold dark:bg-slate-800">
                      {item.quantity} {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              {/* Add Product Form */}
              <form onSubmit={handleAddItem} className="pb-card p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base sm:text-lg font-bold">
                    {activeList?.name || 'Monthly Household Groceries'} ({realListItems.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setListsPanelOpen((v) => !v)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    Switch / New List
                    {listsPanelOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {/* Collapsible Multi-List & Family Share Manager */}
                {listsPanelOpen ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-950">
                    <div className="flex flex-wrap gap-2">
                      {data.shoppingLists.map((list) => {
                        const active = activeList?.id === list.id;
                        return (
                          <button
                            key={list.id}
                            type="button"
                            onClick={() => setSelectedListId(list.id)}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                              active
                                ? 'border-brand-600 bg-brand-600 text-white'
                                : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                            }`}
                          >
                            <span>{list.name}</span>
                            {list.isShared ? <Share2 className="h-3.5 w-3.5" /> : null}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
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
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <label className="inline-flex min-h-[44px] items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={activeList.isShared}
                            onChange={(e) =>
                              void toggleShoppingListShare(activeList.id, e.target.checked)
                            }
                            disabled={!data.familyGroup}
                            className="h-5 w-5 accent-brand-600"
                          />
                          Share list with Family Group
                          {!data.familyGroup ? ' (join/create group first)' : ''}
                        </label>
                        {data.shoppingLists.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => void deleteShoppingList(activeList.id)}
                            className="min-h-[44px] px-2 text-red-600 hover:underline"
                          >
                            Delete this list
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Simple Item Input */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="grocery-item-name" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                    <label htmlFor="grocery-item-qty" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                    className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-slate-600 hover:text-brand-700 dark:text-slate-300"
                  >
                    {showItemOptional ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    Optional: Brand & local kirana price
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
                        placeholder="Local shop ₹ / unit (optional)"
                        className="pb-input"
                      />
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className="pb-btn-primary w-full sm:w-auto">
                    <Plus className="h-4 w-4" /> Add Item
                  </button>
                </div>

                {/* Quick-Add Staples */}
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="mb-2 text-xs font-semibold text-slate-500">
                    Quick-add staples:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {COMMON_INDIAN_GROCERIES.slice(0, 8).map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => void handleQuickAdd(preset)}
                        className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-brand-400 hover:bg-brand-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        + {preset.name} ({preset.unit})
                      </button>
                    ))}
                  </div>
                </div>
              </form>

              {/* Current Items List (Mobile-friendly Cards) */}
              <div className="pb-card p-4 sm:p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold">
                    Your Items ({realListItems.length})
                  </div>
                  {localTotalCost > 0 ? (
                    <div className="rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
                      Local shop total: {formatMoney(localTotalCost, currency)}
                    </div>
                  ) : null}
                </div>

                {realListItems.length === 0 ? (
                  <EmptyState
                    icon={ShoppingBasket}
                    title="Your grocery list is empty"
                    description="Add items above, tap a quick staple, or try the 5-item sample list."
                    action={
                      <button
                        type="button"
                        onClick={handleStartSampleDemo}
                        className="pb-btn-secondary text-xs"
                      >
                        <Sparkles className="h-4 w-4 text-brand-600" />
                        {t(lang, 'trySampleList')}
                      </button>
                    }
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {realListItems.map((it) => (
                      <li
                        key={it.id}
                        className={`rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800 ${
                          it.purchased ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => void toggleItemPurchased(it.id)}
                              aria-label={`Mark ${it.name} purchased`}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-brand-700 hover:bg-brand-50 dark:text-brand-300"
                            >
                              {it.purchased ? (
                                <CheckSquare className="h-5 w-5" />
                              ) : (
                                <Square className="h-5 w-5" />
                              )}
                            </button>
                            <div className="min-w-0 pt-1">
                              <div
                                className={`font-semibold text-sm sm:text-base ${
                                  it.purchased ? 'line-through' : ''
                                }`}
                              >
                                {it.name}
                              </div>
                              <div className="text-xs text-slate-500">
                                {it.quantity} {it.unit}
                                {it.preferredBrand ? ` • ${it.preferredBrand}` : ''}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => void deleteShoppingItem(it.id)}
                            aria-label={`Delete ${it.name}`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                          <label
                            htmlFor={`local-price-${it.id}`}
                            className="text-slate-500 font-medium"
                          >
                            Local shop ₹/{it.unit}:
                          </label>
                          <input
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
                              const res = await updateItemLocalPrice(it.id, val);
                              if (res.ok && val !== null) {
                                await upsertPriceQuote({
                                  itemId: it.id,
                                  store: 'Local shop',
                                  price: val,
                                  packQuantity: 1,
                                  packUnit: it.unit,
                                  discountAmount: 0,
                                  inStock: true,
                                  pinCode: data.profile.pinCode || undefined,
                                  dataSource: 'Local shop record',
                                  isVerifiedLive: false,
                                });
                              }
                            }}
                            className="min-h-[44px] w-28 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold dark:border-slate-700 dark:bg-slate-950"
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          {/* Step 1 -> Step 2 CTA */}
          {effectiveBasketItems.length > 0 ? (
            <button
              type="button"
              onClick={() => setStep('prices')}
              className="pb-btn-primary min-h-[48px] w-full"
            >
              {t(lang, 'nextStorePrices')} →
            </button>
          ) : null}
        </div>
      ) : null}

      {/* STEP 2: STORE PRICES ADD KARO */}
      {step === 'prices' ? (
        <div className="space-y-4">
          {basketResult.unitIssues.length > 0 ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 space-y-2 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
            >
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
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
                        className="min-h-[44px] rounded-xl border border-amber-400 px-3 text-xs font-bold text-amber-900 dark:text-amber-200"
                      >
                        Fix Unit
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Add Store Quote Card (real mode) */}
          {!isDemoMode ? (
            <form onSubmit={handleSaveQuote} className="pb-card p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold">Add Store Price</h2>
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 dark:border-slate-700 dark:bg-slate-950">
                  <MapPin className="h-4 w-4 text-brand-600" />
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
                    aria-label="6-digit Indian PIN code"
                    className="min-h-[38px] w-20 bg-transparent text-xs font-medium focus:outline-none"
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
                      Go to 1. Build List
                    </button>
                  }
                />
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="quote-item" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                      <label htmlFor="quote-store" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="quote-price" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Pack Price (₹)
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
                        className="pb-input"
                      />
                    </div>

                    <div>
                      <label htmlFor="quote-pack-qty" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                          placeholder="1"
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
                      className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-slate-600 hover:text-brand-700 dark:text-slate-300"
                    >
                      {showQuoteOptional ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                      Optional: Discount & Stock status
                    </button>
                    {showQuoteOptional ? (
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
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
                        <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={inStock}
                            onChange={(e) => setInStock(e.target.checked)}
                            className="h-5 w-5 accent-brand-600"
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

          {/* Recorded Quotes List */}
          <div className="pb-card p-4 sm:p-6 space-y-3">
            <h2 className="text-base font-bold">
              Store Quotes ({effectiveQuotes.length})
            </h2>
            {effectiveQuotes.length === 0 ? (
              <p className="text-xs text-slate-500">
                No store prices entered yet. Add prices above to compare stores.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {effectiveQuotes.map((q) => {
                  const item = effectiveBasketItems.find((it) => it.id === q.itemId);
                  const net = Math.max(0, q.price - (q.discountAmount ?? 0));
                  return (
                    <li
                      key={q.id || `${q.itemId}-${q.store}`}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 p-3.5 text-sm dark:border-slate-800"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {item?.name || 'Item'} — <span className="text-brand-700 dark:text-brand-300">{q.store}</span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          {formatMoney(net, currency)} for {q.packQuantity ?? 1} {q.packUnit ?? item?.unit ?? 'pack'} •{' '}
                          {q.inStock !== false ? (
                            <span className="text-emerald-700 dark:text-emerald-300">In Stock</span>
                          ) : (
                            <span className="text-red-600">Out of Stock</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <Clock className="h-3 w-3" />
                          <span>
                            {q.isVerifiedLive ? t(lang, 'connectedApi') : t(lang, 'manualRate')} •{' '}
                            {t(lang, 'lastChecked')}: {formatCheckedLabel(q.checkedAt)}
                          </span>
                        </div>
                      </div>
                      {!isDemoMode && q.id ? (
                        <button
                          type="button"
                          onClick={() => void deletePriceQuote(q.id!)}
                          aria-label="Delete quote"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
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

          {/* Collapsible Advanced Store Fees & Min-Order Rules */}
          {!isDemoMode ? (
            <div className="pb-card overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedFeesOpen((v) => !v)}
                aria-expanded={advancedFeesOpen}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-6"
              >
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Truck className="h-4 w-4 text-brand-600" />
                  <span>{t(lang, 'advancedStoreSettings')}</span>
                  {configuredRulesCount > 0 ? (
                    <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                      {configuredRulesCount} active
                    </span>
                  ) : null}
                </div>
                {advancedFeesOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                )}
              </button>

              {advancedFeesOpen ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await upsertStoreConfig({
                      store: cfgStore,
                      deliveryFee: Math.max(0, Number(deliveryFee) || 0),
                      platformFee: Math.max(0, Number(platformFee) || 0),
                      minOrderAmount: Math.max(0, Number(minOrderAmount) || 0),
                      freeDeliveryAbove: freeAbove.trim()
                        ? Math.max(0, Number(freeAbove))
                        : null,
                      discountAmount: Math.max(0, Number(storeDiscount) || 0),
                    });
                    if (res.ok) {
                      pushToast(`Updated fee rules for ${cfgStore}.`, 'success');
                    }
                  }}
                  className="border-t border-slate-100 p-4 sm:p-6 space-y-4 dark:border-slate-800"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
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
                      <label className="mb-1 block text-xs font-semibold">
                        Free Delivery Above (₹, optional)
                      </label>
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
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold">
                        Store Cart Discount (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={storeDiscount}
                        onChange={(e) => setStoreDiscount(e.target.value)}
                        className="pb-input"
                      />
                    </div>
                  </div>
                  <button type="submit" className="pb-btn-secondary w-full sm:w-auto">
                    Save Store Rules
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}

          {/* Collapsible Price Source Status — never claims unconfigured providers are Live */}
          <div className="pb-card overflow-hidden">
            <button
              type="button"
              onClick={() => setProviderInfoOpen((v) => !v)}
              aria-expanded={providerInfoOpen}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-6"
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                <Server className="h-4 w-4 text-brand-600" />
                <span>Store Price Source Info (Manual vs API)</span>
              </div>
              {providerInfoOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
              )}
            </button>

            {providerInfoOpen ? (
              <div className="border-t border-slate-100 p-4 sm:p-6 space-y-3 dark:border-slate-800">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Unconfigured store integrations never show fake live prices — manual entries display their last checked timestamp.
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
                        officialDocsUrl: null,
                        message:
                          s === 'Local shop'
                            ? 'Local kirana prices entered by you.'
                            : 'No live storefront API connected; manual quote entry active.',
                      }))
                  ).map((p) => (
                    <div
                      key={p.store}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span>{p.store}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] ${
                            p.mode === 'authorized_api' && p.configured
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {p.mode === 'authorized_api' && p.configured
                            ? 'Connected API'
                            : 'Manual Only'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{p.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Step 2 -> Step 3 CTA */}
          {effectiveBasketItems.length > 0 ? (
            <button
              type="button"
              onClick={() => setStep('bill')}
              className="pb-btn-primary min-h-[48px] w-full"
            >
              {t(lang, 'nextFinalBill')} →
            </button>
          ) : null}
        </div>
      ) : null}

      {/* STEP 3: FINAL BILL DEKHO */}
      {step === 'bill' ? (
        <div className="space-y-4">
          {/* Preferences & Min-Order Toggle Bar */}
          <div className="pb-card p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPreference('max_savings')}
                className={`min-h-[44px] rounded-xl px-3.5 text-xs font-semibold ${
                  preference === 'max_savings'
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                }`}
              >
                {t(lang, 'lowestFinalBill')}
              </button>
              <button
                type="button"
                onClick={() => setPreference('fewer_deliveries')}
                className={`min-h-[44px] rounded-xl px-3.5 text-xs font-semibold ${
                  preference === 'fewer_deliveries'
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                }`}
              >
                {t(lang, 'fewerDeliveries')}
              </button>
            </div>

            <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium px-1">
              <input
                type="checkbox"
                checked={enforceMinOrder}
                onChange={(e) => setEnforceMinOrder(e.target.checked)}
                className="h-5 w-5 accent-brand-600"
              />
              Min order check
            </label>
          </div>

          {basketResult.status === 'empty_items' ? (
            <div className="pb-card p-6">
              <EmptyState
                icon={Scale}
                title="No grocery items yet"
                description="Add items in Step 1 or try our 5-item sample list to preview the Smart Basket bill."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStep('list')}
                      className="pb-btn-primary text-xs"
                    >
                      1. Build List
                    </button>
                    <button
                      type="button"
                      onClick={handleStartSampleDemo}
                      className="pb-btn-secondary text-xs"
                    >
                      <Sparkles className="h-4 w-4 text-brand-600" />
                      {t(lang, 'trySampleList')}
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
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                {t(lang, 'fixUnitHeading')}
              </div>
              <p className="text-xs">
                Some items or store quotes have missing or incompatible units. Fix them before comparing final bills:
              </p>
              <ul className="list-disc pl-5 text-xs space-y-1">
                {basketResult.unitIssues.map((u, idx) => (
                  <li key={idx}>{u.message}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setStep('prices')}
                className="pb-btn-primary text-xs"
              >
                Fix in 2. Store Prices
              </button>
            </div>
          ) : basketResult.status === 'missing_quotes' ? (
            <div className="pb-card border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 space-y-3 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
              <div className="flex items-center gap-2 font-bold text-base">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                Missing in-stock store prices
              </div>
              <p className="text-xs">
                Add at least one in-stock store quote for these items to see the final bill:
              </p>
              <ul className="list-disc pl-5 text-xs font-medium space-y-1">
                {basketResult.missingItems.map((m) => (
                  <li key={m.itemId}>
                    {m.itemName} (
                    {m.reason === 'all_out_of_stock'
                      ? `out of stock at ${m.outOfStockStores.join(', ')}`
                      : 'no store prices entered yet'}
                    )
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setStep('prices')}
                className="pb-btn-primary text-xs"
              >
                Add Prices in Step 2
              </button>
            </div>
          ) : basketResult.status === 'no_valid_basket' ? (
            <div
              role="alert"
              className="pb-card border-2 border-red-300 bg-red-50 p-5 text-sm text-red-950 space-y-3 dark:border-red-800 dark:bg-red-950/50 dark:text-red-100"
            >
              <div className="flex items-center gap-2 text-lg font-extrabold text-red-700 dark:text-red-300">
                <ShieldAlert className="h-5 w-5 shrink-0" />
                {t(lang, 'orderNotPossible')}
              </div>
              <p className="text-xs">
                {lang === 'hi'
                  ? 'कोई भी स्टोर कॉम्बिनेशन मिनिमम ऑर्डर पूरा नहीं कर पा रहा है। अमान्य बास्केट सुझाया नहीं गया है।'
                  : lang === 'hg'
                    ? 'Koi bhi valid basket store ka minimum order poora nahi kar pa raha. Invalid basket recommend nahi kiya gaya.'
                    : 'No store combination satisfies all minimum order amounts. Invalid baskets are never recommended.'}
              </p>
              {basketResult.shortfallSummary.length > 0 ? (
                <div className="space-y-2">
                  {basketResult.shortfallSummary.map((sf) => (
                    <div
                      key={sf.store}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs dark:bg-slate-900"
                    >
                      <span className="font-bold">{sf.store}</span>
                      <span>
                        Subtotal {formatMoney(sf.subtotal, currency)} / Min{' '}
                        {formatMoney(sf.minOrderAmount, currency)} —{' '}
                        <strong className="text-red-600 dark:text-red-400">
                          Shortfall {formatMoney(sf.shortfall, currency)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2 pt-1">
                {!isDemoMode ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setStep('list')}
                      className="pb-btn-primary text-xs"
                    >
                      Add More Items
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdvancedFeesOpen(true);
                        setStep('prices');
                      }}
                      className="pb-btn-secondary text-xs"
                    >
                      Check Store Min Orders
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {basketResult.unitIssues.length > 0 ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                  <strong>Note:</strong> {basketResult.unitIssues.length} quote(s) skipped due to unit mismatch. Check Step 2 to fix them.
                </div>
              ) : null}

              {basketResult.outOfStockWarnings.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                  {basketResult.outOfStockWarnings.join(' ')}
                </div>
              ) : null}

              {/* Result Hero Cards: "Sabse kam final bill" + optional "Kam deliveries" */}
              <div className={`grid gap-3 ${showFewerDeliveriesCard ? 'md:grid-cols-2' : ''}`}>
                {basketResult.recommendedBasket ? (
                  <div className="rounded-2xl border-2 border-brand-500 bg-brand-50/70 p-4 sm:p-5 dark:bg-brand-950/40">
                    <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-brand-800 dark:text-brand-300">
                      <span>
                        {preference === 'fewer_deliveries'
                          ? t(lang, 'fewerDeliveries')
                          : t(lang, 'lowestFinalBill')}
                      </span>
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    </div>
                    <div className="mt-1 text-3xl font-extrabold tabular-nums text-brand-700 dark:text-brand-200">
                      {formatMoney(basketResult.recommendedBasket.totalPayable, currency)}
                    </div>
                    <div className="mt-1 text-xs sm:text-sm font-semibold text-brand-950 dark:text-brand-100">
                      {basketResult.recommendedBasket.label} •{' '}
                      {basketResult.recommendedBasket.storeCount}{' '}
                      {basketResult.recommendedBasket.storeCount === 1 ? 'delivery' : 'deliveries'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-brand-900/80 dark:text-brand-200/80">
                      <span>
                        Items {formatMoney(basketResult.recommendedBasket.itemsSubtotal, currency)}
                      </span>
                      <span>•</span>
                      <span>
                        Fees{' '}
                        {formatMoney(
                          basketResult.recommendedBasket.totalDeliveryAndPlatformFees,
                          currency,
                        )}
                      </span>
                      {basketResult.estimatedSavingsVsBestSingleStore > 0 ? (
                        <span className="rounded-md bg-white px-2 py-0.5 font-bold text-brand-700 dark:bg-slate-900 dark:text-brand-300">
                          Saves {formatMoney(basketResult.estimatedSavingsVsBestSingleStore, currency)}{' '}
                          vs single store
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {showFewerDeliveriesCard &&
                basketResult.fewerDeliveriesBasket &&
                basketResult.cheapestMultiStore ? (
                  <div className="pb-card p-4 sm:p-5 flex flex-col justify-between space-y-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {preference === 'fewer_deliveries'
                          ? t(lang, 'lowestFinalBill')
                          : t(lang, 'fewerDeliveries')}
                      </div>
                      <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                        {formatMoney(
                          preference === 'fewer_deliveries'
                            ? basketResult.cheapestMultiStore.totalPayable
                            : basketResult.fewerDeliveriesBasket.totalPayable,
                          currency,
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        {preference === 'fewer_deliveries'
                          ? `${basketResult.cheapestMultiStore.label} (${basketResult.cheapestMultiStore.storeCount} deliveries)`
                          : `${basketResult.fewerDeliveriesBasket.label} (${basketResult.fewerDeliveriesBasket.storeCount} ${
                              basketResult.fewerDeliveriesBasket.storeCount === 1
                                ? 'delivery'
                                : 'deliveries'
                            })`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPreference(
                          preference === 'fewer_deliveries' ? 'max_savings' : 'fewer_deliveries',
                        )
                      }
                      className="pb-btn-secondary w-full text-xs"
                    >
                      {preference === 'fewer_deliveries'
                        ? `Switch to ${t(lang, 'lowestFinalBill')}`
                        : `Switch to ${t(lang, 'fewerDeliveries')}`}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Expandable Store-wise Breakdown */}
              {basketResult.recommendedBasket ? (
                <div className="space-y-3">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                    Store-wise Breakdown (Tap to expand)
                  </h2>
                  {basketResult.recommendedBasket.stores.map((sb) => {
                    const isOpen = Boolean(expandedStores[sb.store]);
                    return (
                      <div key={sb.store} className="pb-card overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleStoreExpanded(sb.store)}
                          aria-expanded={isOpen}
                          className="flex min-h-[60px] w-full items-center justify-between gap-3 p-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-bold text-slate-900 dark:text-white">
                                {sb.store}
                              </span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {sb.items.length} {sb.items.length === 1 ? 'item' : 'items'}
                              </span>
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {sb.meetsMinOrder
                                ? sb.minOrderAmount > 0
                                  ? `Clears min ₹${sb.minOrderAmount}`
                                  : 'No min order'
                                : `Shortfall ₹${sb.minOrderShortfall.toFixed(2)}`}
                              {sb.lastCheckedAt
                                ? ` • ${t(lang, 'lastChecked')}: ${formatCheckedLabel(sb.lastCheckedAt)}`
                                : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div className="text-lg font-extrabold tabular-nums text-brand-700 dark:text-brand-300">
                                {formatMoney(sb.totalPayable, currency)}
                              </div>
                            </div>
                            {isOpen ? (
                              <ChevronUp className="h-5 w-5 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-5 w-5 text-slate-400" />
                            )}
                          </div>
                        </button>

                        {isOpen ? (
                          <div className="border-t border-slate-100 bg-slate-50/60 p-4 space-y-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                            <ul className="space-y-2">
                              {sb.items.map((it) => (
                                <li
                                  key={it.itemId}
                                  className="flex items-start justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                                      {it.itemName} ({it.quantity} {it.unit})
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {it.packsRequired} × {it.packQuantity} {it.packUnit} @{' '}
                                      {formatMoney(it.netPackPrice, currency)} •{' '}
                                      {it.isVerifiedLive
                                        ? t(lang, 'connectedApi')
                                        : t(lang, 'manualRate')}
                                      {it.checkedAt
                                        ? ` (${formatCheckedLabel(it.checkedAt)})`
                                        : ''}
                                    </div>
                                  </div>
                                  <span className="shrink-0 font-bold tabular-nums">
                                    {formatMoney(it.lineTotal, currency)}
                                  </span>
                                </li>
                              ))}
                            </ul>

                            <div className="border-t border-slate-200 pt-2.5 space-y-1 text-xs dark:border-slate-800">
                              <div className="flex justify-between">
                                <span className="text-slate-600 dark:text-slate-400">
                                  Items subtotal
                                </span>
                                <span className="font-semibold tabular-nums">
                                  {formatMoney(sb.itemsSubtotal, currency)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-slate-600 dark:text-slate-400">
                                  Delivery + platform fees
                                </span>
                                <span className="font-semibold tabular-nums">
                                  {formatMoney(sb.deliveryFee + sb.platformFee, currency)}
                                </span>
                              </div>
                              {sb.storeDiscount > 0 ? (
                                <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
                                  <span>Store discount</span>
                                  <span className="font-semibold tabular-nums">
                                    -{formatMoney(sb.storeDiscount, currency)}
                                  </span>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Single-Store Comparison Cards (Expandable) */}
              {basketResult.singleStoreBaskets.length > 0 ? (
                <div className="pb-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSingleStores((v) => !v)}
                    aria-expanded={showSingleStores}
                    className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left text-sm font-bold sm:px-6"
                  >
                    <span>
                      Compare Single-Store Options ({basketResult.singleStoreBaskets.length})
                    </span>
                    {showSingleStores ? (
                      <ChevronUp className="h-4 w-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-500" />
                    )}
                  </button>

                  {showSingleStores ? (
                    <div className="border-t border-slate-100 p-4 space-y-2.5 dark:border-slate-800">
                      {basketResult.singleStoreBaskets.map((sb) => (
                        <div
                          key={sb.label}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs sm:text-sm dark:border-slate-800"
                        >
                          <div>
                            <div className="font-bold">{sb.label}</div>
                            <div className="text-xs text-slate-500">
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
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
