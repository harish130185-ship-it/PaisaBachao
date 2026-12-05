import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Plus,
  Scale,
  Server,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { optimizeSmartBasket, type BasketPreference } from '@shared/smartBasket';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import { apiFetch } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { DEFAULT_STORES } from '@/types/domain';

interface ProviderStatusDto {
  store: string;
  mode: string;
  configured: boolean;
  supportsPinCode: boolean;
  requiresPartnerApproval: boolean;
  officialDocsUrl: string | null;
  message: string;
}

export const ComparePage: React.FC = () => {
  const {
    data,
    upsertPriceQuote,
    deletePriceQuote,
    upsertStoreConfig,
    updateProfile,
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const [selectedListId, setSelectedListId] = useState(data.shoppingLists[0]?.id || 'list-default');
  const [pinCode, setPinCode] = useState(data.profile.pinCode || '');
  const [providerStatuses, setProviderStatuses] = useState<ProviderStatusDto[]>([]);
  const [preference, setPreference] = useState<BasketPreference>('max_savings');
  const [enforceMinOrder, setEnforceMinOrder] = useState(true);

  // Quote Entry State
  const listItems = useMemo(
    () => data.shoppingItems.filter((it) => it.listId === selectedListId),
    [data.shoppingItems, selectedListId],
  );
  const [itemId, setItemId] = useState(listItems[0]?.id || '');
  const [store, setStore] = useState(DEFAULT_STORES[0]);
  const [price, setPrice] = useState('');
  const [packQty, setPackQty] = useState('1');
  const [packUnit, setPackUnit] = useState('pack');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [inStock, setInStock] = useState(true);

  // Store Fee Config State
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
    if (!itemId && listItems[0]) {
      setItemId(listItems[0].id);
    }
  }, [listItems, itemId]);

  useEffect(() => {
    apiFetch<{ providers: ProviderStatusDto[] }>('/api/providers/status')
      .then((res) => setProviderStatuses(res.providers))
      .catch(() => {
        // Offline / static preview fallback
      });
  }, []);

  const basketResult = useMemo(
    () =>
      optimizeSmartBasket({
        items: listItems.map((it) => ({
          id: it.id,
          name: it.name,
          quantity: it.quantity,
          unit: it.unit,
        })),
        quotes: data.priceQuotes,
        storeConfigs: data.storeConfigs,
        preference,
        enforceMinOrder,
      }),
    [listItems, data.priceQuotes, data.storeConfigs, preference, enforceMinOrder],
  );

  const listQuotes = useMemo(() => {
    const ids = new Set(listItems.map((it) => it.id));
    return data.priceQuotes.filter((q) => ids.has(q.itemId));
  }, [listItems, data.priceQuotes]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Price Comparison & Smart Basket</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Compare per-unit price, delivery & platform fees, minimum orders, and optimal multi-store vs single-store baskets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedListId}
              onChange={(e) => setSelectedListId(e.target.value)}
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium dark:border-slate-700 dark:bg-slate-900"
            >
              {data.shoppingLists.map((l) => (
                <option key={l.id} value={l.id}>
                  List: {l.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900">
              <MapPin className="h-4 w-4 text-brand-600" />
              <input
                type="text"
                maxLength={6}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onBlur={() => {
                  if (pinCode.length === 6 || pinCode.length === 0) {
                    updateProfile({ pinCode });
                  }
                }}
                placeholder="PIN code"
                aria-label="6-digit Indian PIN code"
                className="w-24 bg-transparent text-sm focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Modular Provider Integration Status */}
        <div className="pb-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Server className="h-4 w-4 text-brand-600" />
            Store Provider Adapter Status (Authorized APIs vs Manual Entry)
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            PaisaBachao never scrapes blocked storefronts or fabricates live prices. Unconfigured providers stay in transparent manual comparison mode with data source and timestamp labels.
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {(providerStatuses.length
              ? providerStatuses
              : DEFAULT_STORES.map((s) => ({
                  store: s,
                  mode: 'manual_only',
                  configured: s === 'Local shop',
                  supportsPinCode: true,
                  requiresPartnerApproval: s !== 'Local shop',
                  officialDocsUrl: null,
                  message: s === 'Local shop' ? 'Manual kirana prices active' : 'Manual quote entry enabled',
                }))
            ).map((p) => (
              <div
                key={p.store}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{p.store}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                      p.mode === 'authorized_api'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {p.mode === 'authorized_api' ? 'Live API' : 'Manual / Verified'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{p.message}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Smart Basket Results */}
        <div className="pb-card p-6 space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <Scale className="h-5 w-5 text-brand-600" />
                Smart Basket Optimizer
              </h2>
              <p className="text-xs text-slate-500">
                Accounts for item prices, discounts, store delivery charges, platform fees, and minimum order thresholds.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPreference('max_savings')}
                className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  preference === 'max_savings'
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                Prioritize Max Savings
              </button>
              <button
                type="button"
                onClick={() => setPreference('fewer_deliveries')}
                className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  preference === 'fewer_deliveries'
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                Prioritize Fewer Deliveries
              </button>
              <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={enforceMinOrder}
                  onChange={(e) => setEnforceMinOrder(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                Enforce min order rules
              </label>
            </div>
          </div>

          {basketResult.status === 'empty_items' ? (
            <EmptyState
              icon={Scale}
              title="No grocery items in this list"
              description="Add items on the Grocery Lists page first to optimize your basket."
            />
          ) : basketResult.status === 'missing_quotes' ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4" /> Missing in-stock price quotes
              </div>
              <p className="mt-1 text-xs">
                Enter at least one in-stock store quote below for these items before Smart Basket can compare total checkout costs:
              </p>
              <ul className="mt-2 list-disc pl-5 text-xs font-medium">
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
            </div>
          ) : (
            <div className="space-y-5">
              {basketResult.outOfStockWarnings.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                  {basketResult.outOfStockWarnings.join(' ')}
                </div>
              ) : null}

              {/* Top Summary Cards */}
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-2xl border-2 border-brand-500 bg-brand-50/70 p-4 dark:bg-brand-950/40">
                  <div className="flex items-center justify-between text-xs font-bold uppercase text-brand-800 dark:text-brand-300">
                    <span>Recommended Basket</span>
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-brand-700 dark:text-brand-200">
                    {formatMoney(basketResult.recommendedBasket?.totalPayable ?? 0, currency)}
                  </div>
                  <div className="mt-1 text-xs font-medium text-brand-900 dark:text-brand-100">
                    {basketResult.recommendedBasket?.label} ({basketResult.recommendedBasket?.storeCount}{' '}
                    {basketResult.recommendedBasket?.storeCount === 1 ? 'delivery' : 'deliveries'})
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="text-xs font-bold uppercase text-slate-500">
                    Cheapest Single-Store Basket
                  </div>
                  <div className="mt-1 text-2xl font-extrabold">
                    {basketResult.cheapestSingleStore
                      ? formatMoney(basketResult.cheapestSingleStore.totalPayable, currency)
                      : 'No single store covers all'}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {basketResult.cheapestSingleStore
                      ? `${basketResult.cheapestSingleStore.label} (incl. ₹${basketResult.cheapestSingleStore.totalDeliveryAndPlatformFees.toFixed(2)} fees)`
                      : 'Use multi-store split for full coverage'}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="text-xs font-bold uppercase text-slate-500">
                    Estimated Savings vs Naive / Highest
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
                    {formatMoney(basketResult.estimatedSavingsVsNaiveItemPick, currency)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Saved vs naive per-item pick (₹{basketResult.naiveItemCheapestTotal?.toFixed(2) ?? '0.00'}) •{' '}
                    {formatMoney(basketResult.estimatedSavingsVsBestSingleStore, currency)} vs best single store
                  </div>
                </div>
              </div>

              {basketResult.recommendedBasket && !basketResult.recommendedBasket.meetsAllMinOrders ? (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <strong>Minimum order restriction notice:</strong>{' '}
                    {basketResult.recommendedBasket.minOrderWarnings.join(' ')}
                  </div>
                </div>
              ) : null}

              {/* Store-wise breakdown of Recommended Basket */}
              {basketResult.recommendedBasket ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {basketResult.recommendedBasket.stores.map((sb) => (
                    <div key={sb.store} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                        <div>
                          <div className="font-bold text-base">{sb.store}</div>
                          <div className="text-xs text-slate-500">
                            {sb.meetsMinOrder
                              ? `Clears min order (₹${sb.minOrderAmount})`
                              : `Below min order by ₹${sb.minOrderShortfall.toFixed(2)}`}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-extrabold text-brand-700 dark:text-brand-300">
                            {formatMoney(sb.totalPayable, currency)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Items {formatMoney(sb.itemsSubtotal, currency)} + Fees{' '}
                            {formatMoney(sb.deliveryFee + sb.platformFee, currency)}
                            {sb.storeDiscount > 0 ? ` - Disc ${formatMoney(sb.storeDiscount, currency)}` : ''}
                          </div>
                        </div>
                      </div>
                      <ul className="space-y-1.5 text-xs">
                        {sb.items.map((it) => (
                          <li key={it.itemId} className="flex justify-between">
                            <span>
                              {it.itemName} ({it.quantity} {it.unit})
                            </span>
                            <span className="font-semibold">{formatMoney(it.lineTotal, currency)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* All Single-Store Comparisons */}
              {basketResult.singleStoreBaskets.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                        <th className="py-2 pr-3">Single-Store Option</th>
                        <th className="py-2 pr-3">Items Subtotal</th>
                        <th className="py-2 pr-3">Delivery + Platform Fees</th>
                        <th className="py-2 pr-3">Min Order Status</th>
                        <th className="py-2 text-right">Final Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {basketResult.singleStoreBaskets.map((sb) => (
                        <tr key={sb.label}>
                          <td className="py-2.5 pr-3 font-semibold">{sb.label}</td>
                          <td className="py-2.5 pr-3">{formatMoney(sb.itemsSubtotal, currency)}</td>
                          <td className="py-2.5 pr-3">
                            {formatMoney(sb.totalDeliveryAndPlatformFees, currency)}
                          </td>
                          <td className="py-2.5 pr-3 text-xs">
                            {sb.meetsAllMinOrders ? (
                              <span className="text-emerald-700 dark:text-emerald-300">OK</span>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-300">
                                {sb.minOrderWarnings[0]}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 text-right font-bold">
                            {formatMoney(sb.totalPayable, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Add Price Quote & Store Fees */}
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!itemId || !price) return;
              await upsertPriceQuote({
                itemId,
                store,
                price: Math.max(0, Number(price) || 0),
                packQuantity: Math.max(0.001, Number(packQty) || 1),
                packUnit,
                discountAmount: Math.max(0, Number(discountAmount) || 0),
                inStock,
                pinCode: pinCode || undefined,
                dataSource: store === 'Local shop' ? 'Local shop quote' : 'Manual user check',
                isVerifiedLive: false,
              });
              setPrice('');
              setDiscountAmount('0');
              pushToast('Observed price quote saved.', 'success');
            }}
            className="pb-card p-6 space-y-4"
          >
            <h2 className="text-lg font-bold">Enter Observed / Verified Price Quote</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
                required
                className="pb-input"
              >
                {listItems.length === 0 ? (
                  <option value="">Add grocery items first</option>
                ) : (
                  listItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.quantity} {it.unit})
                    </option>
                  ))
                )}
              </select>
              <select value={store} onChange={(e) => setStore(e.target.value)} className="pb-input">
                {DEFAULT_STORES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Quoted price ₹"
                className="pb-input"
              />
              <input
                type="number"
                min={0}
                step="0.01"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                placeholder="Instant discount ₹"
                className="pb-input"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={packQty}
                  onChange={(e) => setPackQty(e.target.value)}
                  placeholder="Pack size"
                  className="pb-input"
                />
                <input
                  type="text"
                  value={packUnit}
                  onChange={(e) => setPackUnit(e.target.value)}
                  placeholder="Unit (kg/L/pack)"
                  className="pb-input"
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={inStock}
                  onChange={(e) => setInStock(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                In stock at PIN {pinCode || 'default'}
              </label>
            </div>
            <button type="submit" disabled={listItems.length === 0} className="pb-btn-primary">
              <Plus className="h-4 w-4" /> Save Quote
            </button>
          </form>

          {/* Store Fee & Min Order Config */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await upsertStoreConfig({
                store: cfgStore,
                deliveryFee: Math.max(0, Number(deliveryFee) || 0),
                platformFee: Math.max(0, Number(platformFee) || 0),
                minOrderAmount: Math.max(0, Number(minOrderAmount) || 0),
                freeDeliveryAbove: freeAbove.trim() ? Math.max(0, Number(freeAbove)) : null,
                discountAmount: Math.max(0, Number(storeDiscount) || 0),
              });
              pushToast(`Updated fee rules for ${cfgStore}.`, 'success');
            }}
            className="pb-card p-6 space-y-4"
          >
            <h2 className="text-lg font-bold">Store Delivery, Platform & Min-Order Rules</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={cfgStore}
                onChange={(e) => setCfgStore(e.target.value)}
                className="pb-input sm:col-span-2"
              >
                {DEFAULT_STORES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <div>
                <label className="mb-1 block text-xs font-medium">Delivery Fee (₹)</label>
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
                <label className="mb-1 block text-xs font-medium">Platform / Handling Fee (₹)</label>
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
                <label className="mb-1 block text-xs font-medium">Min Order Value (₹)</label>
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
                <label className="mb-1 block text-xs font-medium">Free Delivery Above (₹, optional)</label>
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
                <label className="mb-1 block text-xs font-medium">Store Cart Discount / Coupon (₹)</label>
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
            <button type="submit" className="pb-btn-secondary">
              Save Store Fee Rules
            </button>
          </form>
        </div>

        {/* Recorded Quotes Table */}
        <div className="pb-card p-6 space-y-3">
          <h2 className="text-lg font-bold">Recorded Price Quotes ({listQuotes.length})</h2>
          {listQuotes.length === 0 ? (
            <p className="text-sm text-slate-500">No quotes entered for this list yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Store</th>
                    <th className="py-2 pr-3">Net Price</th>
                    <th className="py-2 pr-3">Price / Unit</th>
                    <th className="py-2 pr-3">Availability</th>
                    <th className="py-2 pr-3">Source & Updated</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {listQuotes.map((q) => {
                    const item = listItems.find((it) => it.id === q.itemId);
                    const net = Math.max(0, q.price - q.discountAmount);
                    const perUnit = net / Math.max(0.001, q.packQuantity);
                    return (
                      <tr key={q.id}>
                        <td className="py-2.5 pr-3 font-medium">{item?.name || 'Item'}</td>
                        <td className="py-2.5 pr-3">{q.store}</td>
                        <td className="py-2.5 pr-3 font-semibold">{formatMoney(net, currency)}</td>
                        <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-400">
                          {formatMoney(perUnit, currency)} / {q.packUnit}
                        </td>
                        <td className="py-2.5 pr-3 text-xs">
                          {q.inStock ? (
                            <span className="text-emerald-700 dark:text-emerald-300">In Stock</span>
                          ) : (
                            <span className="text-red-600">Out of Stock</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-500">
                          <div>{q.dataSource}</div>
                          <div>{q.checkedAt.slice(0, 10)}{q.pinCode ? ` • PIN ${q.pinCode}` : ''}</div>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => deletePriceQuote(q.id)}
                            aria-label="Delete quote"
                            className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
};
