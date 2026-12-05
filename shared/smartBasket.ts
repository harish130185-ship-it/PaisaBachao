export interface BasketInputItem {
  id: string;
  name: string;
  quantity: number;
  unit?: string;
}

export interface BasketQuote {
  id?: string;
  itemId: string;
  store: string;
  price: number;
  packQuantity?: number;
  packUnit?: string;
  discountAmount?: number;
  inStock?: boolean;
  pinCode?: string;
  dataSource?: string;
  checkedAt?: string;
}

export interface StoreFeeConfig {
  store: string;
  deliveryFee: number;
  platformFee: number;
  minOrderAmount: number;
  freeDeliveryAbove?: number | null;
  discountAmount?: number;
}

export type BasketPreference = 'max_savings' | 'fewer_deliveries';

export interface AssignedItemQuote {
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
  store: string;
  unitPrice: number;
  unitDiscount: number;
  netUnitPrice: number;
  lineTotal: number;
  dataSource: string;
  checkedAt?: string;
}

export interface StoreBasketBreakdown {
  store: string;
  items: AssignedItemQuote[];
  itemsSubtotal: number;
  deliveryFee: number;
  platformFee: number;
  storeDiscount: number;
  totalPayable: number;
  minOrderAmount: number;
  meetsMinOrder: boolean;
  minOrderShortfall: number;
}

export interface BasketSolution {
  label: string;
  storeCount: number;
  stores: StoreBasketBreakdown[];
  assignments: AssignedItemQuote[];
  itemsSubtotal: number;
  totalDeliveryAndPlatformFees: number;
  totalDiscounts: number;
  totalPayable: number;
  meetsAllMinOrders: boolean;
  minOrderWarnings: string[];
}

export interface MissingAvailabilityWarning {
  itemId: string;
  itemName: string;
  reason: 'no_quotes' | 'all_out_of_stock';
  outOfStockStores: string[];
}

export interface SmartBasketResult {
  status: 'ok' | 'empty_items' | 'missing_quotes';
  preference: BasketPreference;
  missingItems: MissingAvailabilityWarning[];
  outOfStockWarnings: string[];
  singleStoreBaskets: BasketSolution[];
  cheapestSingleStore: BasketSolution | null;
  cheapestMultiStore: BasketSolution | null;
  recommendedBasket: BasketSolution | null;
  naiveItemCheapestTotal: number | null;
  estimatedSavingsVsBestSingleStore: number;
  estimatedSavingsVsWorstSingleStore: number;
  estimatedSavingsVsNaiveItemPick: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const defaultStoreConfig = (store: string): StoreFeeConfig => ({
  store,
  deliveryFee: 0,
  platformFee: 0,
  minOrderAmount: 0,
  freeDeliveryAbove: null,
  discountAmount: 0,
});

function buildSolution(
  label: string,
  assignments: AssignedItemQuote[],
  configMap: Map<string, StoreFeeConfig>,
): BasketSolution {
  const byStore = new Map<string, AssignedItemQuote[]>();
  for (const a of assignments) {
    const existing = byStore.get(a.store);
    if (existing) existing.push(a);
    else byStore.set(a.store, [a]);
  }

  const stores: StoreBasketBreakdown[] = [];
  const minOrderWarnings: string[] = [];
  let itemsSubtotal = 0;
  let totalFees = 0;
  let totalDiscounts = 0;
  let totalPayable = 0;

  for (const [store, storeItems] of byStore.entries()) {
    const cfg = configMap.get(store) ?? defaultStoreConfig(store);
    const sub = round2(storeItems.reduce((acc, item) => acc + item.lineTotal, 0));
    const storeDiscount = round2(Math.min(sub, Math.max(0, cfg.discountAmount ?? 0)));
    const afterDiscount = round2(sub - storeDiscount);
    const freeThreshold = cfg.freeDeliveryAbove ?? null;
    const deliveryFee =
      freeThreshold !== null && freeThreshold >= 0 && sub >= freeThreshold
        ? 0
        : round2(Math.max(0, cfg.deliveryFee));
    const platformFee = round2(Math.max(0, cfg.platformFee));
    const minOrderAmount = round2(Math.max(0, cfg.minOrderAmount));
    const meetsMinOrder = sub >= minOrderAmount;
    const minOrderShortfall = meetsMinOrder ? 0 : round2(minOrderAmount - sub);
    const storeTotal = round2(afterDiscount + deliveryFee + platformFee);

    if (!meetsMinOrder) {
      minOrderWarnings.push(
        `${store}: subtotal ₹${sub.toFixed(2)} is ₹${minOrderShortfall.toFixed(2)} below minimum order ₹${minOrderAmount.toFixed(2)}.`,
      );
    }

    itemsSubtotal = round2(itemsSubtotal + sub);
    totalFees = round2(totalFees + deliveryFee + platformFee);
    totalDiscounts = round2(totalDiscounts + storeDiscount);
    totalPayable = round2(totalPayable + storeTotal);

    stores.push({
      store,
      items: storeItems,
      itemsSubtotal: sub,
      deliveryFee,
      platformFee,
      storeDiscount,
      totalPayable: storeTotal,
      minOrderAmount,
      meetsMinOrder,
      minOrderShortfall,
    });
  }

  stores.sort((a, b) => b.itemsSubtotal - a.itemsSubtotal);

  return {
    label,
    storeCount: stores.length,
    stores,
    assignments,
    itemsSubtotal,
    totalDeliveryAndPlatformFees: totalFees,
    totalDiscounts,
    totalPayable,
    meetsAllMinOrders: minOrderWarnings.length === 0,
    minOrderWarnings,
  };
}

export function optimizeSmartBasket(params: {
  items: BasketInputItem[];
  quotes: BasketQuote[];
  storeConfigs?: StoreFeeConfig[];
  preference?: BasketPreference;
  enforceMinOrder?: boolean;
}): SmartBasketResult {
  const {
    items,
    quotes,
    storeConfigs = [],
    preference = 'max_savings',
    enforceMinOrder = true,
  } = params;

  if (!items.length) {
    return {
      status: 'empty_items',
      preference,
      missingItems: [],
      outOfStockWarnings: [],
      singleStoreBaskets: [],
      cheapestSingleStore: null,
      cheapestMultiStore: null,
      recommendedBasket: null,
      naiveItemCheapestTotal: null,
      estimatedSavingsVsBestSingleStore: 0,
      estimatedSavingsVsWorstSingleStore: 0,
      estimatedSavingsVsNaiveItemPick: 0,
    };
  }

  const configMap = new Map<string, StoreFeeConfig>();
  for (const cfg of storeConfigs) {
    configMap.set(cfg.store, cfg);
  }

  const outOfStockWarnings: string[] = [];
  const missingItems: MissingAvailabilityWarning[] = [];
  const itemOptions = new Map<string, AssignedItemQuote[]>();

  for (const item of items) {
    const qty = Math.max(0.01, Number(item.quantity) || 1);
    const matching = quotes.filter((q) => q.itemId === item.id);
    const outStores = matching.filter((q) => q.inStock === false).map((q) => q.store);

    for (const oosStore of outStores) {
      outOfStockWarnings.push(`${item.name} is marked out of stock at ${oosStore}.`);
    }

    const inStockQuotes = matching.filter((q) => q.inStock !== false);
    if (!inStockQuotes.length) {
      missingItems.push({
        itemId: item.id,
        itemName: item.name,
        reason: matching.length ? 'all_out_of_stock' : 'no_quotes',
        outOfStockStores: outStores,
      });
      continue;
    }

    // Keep cheapest quote per store for each item
    const bestPerStore = new Map<string, AssignedItemQuote>();
    for (const q of inStockQuotes) {
      const unitPrice = round2(Math.max(0, Number(q.price) || 0));
      const unitDiscount = round2(Math.max(0, Number(q.discountAmount) || 0));
      const netUnitPrice = round2(Math.max(0, unitPrice - unitDiscount));
      const lineTotal = round2(netUnitPrice * qty);
      const candidate: AssignedItemQuote = {
        itemId: item.id,
        itemName: item.name,
        quantity: qty,
        unit: item.unit ?? 'pack',
        store: q.store,
        unitPrice,
        unitDiscount,
        netUnitPrice,
        lineTotal,
        dataSource: q.dataSource ?? 'Manual entry',
        checkedAt: q.checkedAt,
      };
      const existing = bestPerStore.get(q.store);
      if (!existing || candidate.lineTotal < existing.lineTotal) {
        bestPerStore.set(q.store, candidate);
      }
    }

    itemOptions.set(item.id, Array.from(bestPerStore.values()));
  }

  if (missingItems.length > 0) {
    return {
      status: 'missing_quotes',
      preference,
      missingItems,
      outOfStockWarnings,
      singleStoreBaskets: [],
      cheapestSingleStore: null,
      cheapestMultiStore: null,
      recommendedBasket: null,
      naiveItemCheapestTotal: null,
      estimatedSavingsVsBestSingleStore: 0,
      estimatedSavingsVsWorstSingleStore: 0,
      estimatedSavingsVsNaiveItemPick: 0,
    };
  }

  const candidateStoreSet = new Set<string>();
  for (const options of itemOptions.values()) {
    for (const opt of options) {
      candidateStoreSet.add(opt.store);
    }
  }
  let candidateStores = Array.from(candidateStoreSet);

  // Guard exponential subset search if > 14 stores exist in quotes
  if (candidateStores.length > 14) {
    const storeScore = new Map<string, number>();
    for (const s of candidateStores) {
      const cfg = configMap.get(s) ?? defaultStoreConfig(s);
      let sumMin = cfg.deliveryFee + cfg.platformFee;
      for (const item of items) {
        const opt = itemOptions.get(item.id)?.find((o) => o.store === s);
        sumMin += opt ? opt.lineTotal : 1e6;
      }
      storeScore.set(s, sumMin);
    }
    candidateStores.sort((a, b) => (storeScore.get(a) ?? 1e9) - (storeScore.get(b) ?? 1e9));
    candidateStores = candidateStores.slice(0, 14);
  }

  // 1. Single-store solutions
  const singleStoreBaskets: BasketSolution[] = [];
  for (const store of candidateStores) {
    const assignments: AssignedItemQuote[] = [];
    let coversAll = true;
    for (const item of items) {
      const match = itemOptions.get(item.id)?.find((o) => o.store === store);
      if (!match) {
        coversAll = false;
        break;
      }
      assignments.push(match);
    }
    if (coversAll) {
      singleStoreBaskets.push(buildSolution(store, assignments, configMap));
    }
  }

  singleStoreBaskets.sort((a, b) => {
    if (enforceMinOrder && a.meetsAllMinOrders !== b.meetsAllMinOrders) {
      return a.meetsAllMinOrders ? -1 : 1;
    }
    return a.totalPayable - b.totalPayable;
  });

  const feasibleSingleStores = singleStoreBaskets.filter((b) => b.meetsAllMinOrders);
  const cheapestSingleStore =
    (enforceMinOrder ? feasibleSingleStores[0] : singleStoreBaskets[0]) ??
    singleStoreBaskets[0] ??
    null;

  // 2. Naive item-by-item cheapest baseline (ignoring store fees when selecting per-item)
  const naiveAssignments: AssignedItemQuote[] = [];
  for (const item of items) {
    const opts = [...(itemOptions.get(item.id) ?? [])].sort((a, b) => a.lineTotal - b.lineTotal);
    naiveAssignments.push(opts[0]);
  }
  const naiveSolution = buildSolution('Cheapest individual items', naiveAssignments, configMap);
  const naiveItemCheapestTotal = naiveSolution.totalPayable;

  // 3. Exact subset enumeration for optimal multi-store & fewer-deliveries comparison
  let bestFeasible: BasketSolution | null = null;
  let bestOverallAny: BasketSolution | null = null;
  let bestFewerDeliveries: BasketSolution | null = null;

  const n = candidateStores.length;
  const totalMasks = 1 << n;

  for (let mask = 1; mask < totalMasks; mask++) {
    const allowed = new Set<string>();
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) allowed.add(candidateStores[i]);
    }

    const chosen: AssignedItemQuote[] = [];
    let feasibleSubset = true;
    for (const item of items) {
      const opts = (itemOptions.get(item.id) ?? [])
        .filter((o) => allowed.has(o.store))
        .sort((a, b) => a.lineTotal - b.lineTotal);
      if (!opts.length) {
        feasibleSubset = false;
        break;
      }
      chosen.push(opts[0]);
    }
    if (!feasibleSubset) continue;

    const usedStores = Array.from(new Set(chosen.map((c) => c.store)));
    const label = usedStores.length === 1 ? usedStores[0] : `Smart split (${usedStores.join(' + ')})`;
    const sol = buildSolution(label, chosen, configMap);

    if (
      !bestOverallAny ||
      sol.totalPayable < bestOverallAny.totalPayable ||
      (sol.totalPayable === bestOverallAny.totalPayable && sol.storeCount < bestOverallAny.storeCount)
    ) {
      bestOverallAny = sol;
    }

    if (sol.meetsAllMinOrders) {
      if (
        !bestFeasible ||
        sol.totalPayable < bestFeasible.totalPayable ||
        (sol.totalPayable === bestFeasible.totalPayable && sol.storeCount < bestFeasible.storeCount)
      ) {
        bestFeasible = sol;
      }
      if (
        !bestFewerDeliveries ||
        sol.storeCount < bestFewerDeliveries.storeCount ||
        (sol.storeCount === bestFewerDeliveries.storeCount &&
          sol.totalPayable < bestFewerDeliveries.totalPayable)
      ) {
        bestFewerDeliveries = sol;
      }
    }
  }

  const cheapestMultiStore = enforceMinOrder ? (bestFeasible ?? bestOverallAny) : bestOverallAny;

  let recommendedBasket: BasketSolution | null = null;
  if (preference === 'fewer_deliveries') {
    recommendedBasket =
      (enforceMinOrder ? bestFewerDeliveries : null) ?? cheapestSingleStore ?? cheapestMultiStore;
  } else {
    recommendedBasket = cheapestMultiStore;
  }

  const bestSinglePayable = cheapestSingleStore?.totalPayable ?? null;
  const worstSinglePayable =
    singleStoreBaskets.length > 0
      ? Math.max(...singleStoreBaskets.map((b) => b.totalPayable))
      : null;

  const recPayable = recommendedBasket?.totalPayable ?? 0;
  const estimatedSavingsVsBestSingleStore =
    bestSinglePayable !== null ? round2(Math.max(0, bestSinglePayable - recPayable)) : 0;
  const estimatedSavingsVsWorstSingleStore =
    worstSinglePayable !== null ? round2(Math.max(0, worstSinglePayable - recPayable)) : 0;
  const estimatedSavingsVsNaiveItemPick =
    naiveItemCheapestTotal !== null ? round2(Math.max(0, naiveItemCheapestTotal - recPayable)) : 0;

  return {
    status: 'ok',
    preference,
    missingItems: [],
    outOfStockWarnings,
    singleStoreBaskets,
    cheapestSingleStore,
    cheapestMultiStore,
    recommendedBasket,
    naiveItemCheapestTotal,
    estimatedSavingsVsBestSingleStore,
    estimatedSavingsVsWorstSingleStore,
    estimatedSavingsVsNaiveItemPick,
  };
}
