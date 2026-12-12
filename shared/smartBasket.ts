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
  pricingMode?: 'pack' | 'loose';
  discountAmount?: number;
  inStock?: boolean;
  pinCode?: string;
  dataSource?: string;
  isVerifiedLive?: boolean;
  checkedAt?: string;
}

export interface StoreFeeConfig {
  store: string;
  deliveryFee: number;
  platformFee: number;
  handlingFee?: number;
  minOrderAmount: number;
  freeDeliveryAbove?: number | null;
  discountAmount?: number;
  couponCode?: string | null;
  couponMinOrder?: number | null;
  couponPercent?: number | null;
  couponMaxDiscount?: number | null;
  membershipFreeDelivery?: boolean;
  membershipNote?: string;
}

export type BasketPreference = 'max_savings' | 'fewer_deliveries';

export type UnitIssueReason =
  | 'missing_item_unit'
  | 'missing_pack_unit'
  | 'incompatible_units'
  | 'invalid_pack_quantity';

export interface UnitIssue {
  itemId: string;
  itemName: string;
  itemUnit: string;
  quoteId?: string;
  store?: string;
  packQuantity?: number;
  packUnit?: string;
  reason: UnitIssueReason;
  message: string;
}

export interface AssignedItemQuote {
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
  store: string;
  packQuantity: number;
  packUnit: string;
  pricingMode: 'pack' | 'loose';
  packsRequired: number;
  packPrice: number;
  packDiscount: number;
  netPackPrice: number;
  unitPrice: number;
  unitDiscount: number;
  netUnitPrice: number;
  lineTotal: number;
  dataSource: string;
  isVerifiedLive: boolean;
  checkedAt?: string;
}

export interface StoreBasketBreakdown {
  store: string;
  items: AssignedItemQuote[];
  itemsSubtotal: number;
  deliveryFee: number;
  platformFee: number;
  handlingFee: number;
  storeDiscount: number;
  couponDiscount: number;
  couponAppliedCode?: string | null;
  membershipFreeDeliveryApplied: boolean;
  totalPayable: number;
  minOrderAmount: number;
  meetsMinOrder: boolean;
  minOrderShortfall: number;
  lastCheckedAt?: string;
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
  reason: 'no_quotes' | 'all_out_of_stock' | 'unit_mismatch';
  outOfStockStores: string[];
}

export interface StoreShortfallInfo {
  store: string;
  subtotal: number;
  minOrderAmount: number;
  shortfall: number;
}

export interface IncompleteStoreNotice {
  store: string;
  coveredCount: number;
  totalCount: number;
  missingItemNames: string[];
  partialSubtotal: number;
}

export type SmartBasketStatus =
  | 'ok'
  | 'empty_items'
  | 'missing_quotes'
  | 'unit_mismatch'
  | 'no_valid_basket';

export interface SmartBasketResult {
  status: SmartBasketStatus;
  preference: BasketPreference;
  missingItems: MissingAvailabilityWarning[];
  unitIssues: UnitIssue[];
  outOfStockWarnings: string[];
  singleStoreBaskets: BasketSolution[];
  incompleteSingleStores: IncompleteStoreNotice[];
  cheapestSingleStore: BasketSolution | null;
  cheapestMultiStore: BasketSolution | null;
  bestStrictMultiStore: BasketSolution | null;
  fewerDeliveriesBasket: BasketSolution | null;
  recommendedBasket: BasketSolution | null;
  shortfallSummary: StoreShortfallInfo[];
  naiveItemCheapestTotal: number | null;
  estimatedSavingsVsBestSingleStore: number;
  estimatedSavingsVsWorstSingleStore: number;
  estimatedSavingsVsNaiveItemPick: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function canonicalizeStoreName(raw: string): string {
  const cleaned = raw.trim();
  const lower = cleaned.toLowerCase();
  if (!lower) return 'Local shop';
  if (lower === 'local' || lower === 'local shop' || lower === 'local kirana' || lower === 'local kirana store' || lower === 'kirana') {
    return 'Local shop';
  }
  if (lower === 'swiggy' || lower === 'instamart' || lower === 'swiggy instamart') {
    return 'Swiggy Instamart';
  }
  if (lower === 'dmart' || lower === 'd-mart' || lower === 'dmart ready') {
    return 'DMart';
  }
  if (lower === 'bigbasket' || lower === 'big basket' || lower === 'bb now') {
    return 'BigBasket';
  }
  if (lower === 'jiomart' || lower === 'jio mart') {
    return 'JioMart';
  }
  if (lower === 'blinkit') return 'Blinkit';
  if (lower === 'zepto') return 'Zepto';
  if (lower === 'amazon' || lower === 'amazon fresh' || lower === 'amazon india') return 'Amazon';
  if (lower === 'flipkart' || lower === 'flipkart grocery' || lower === 'flipkart minutes') return 'Flipkart';
  return cleaned;
}

type UnitFamily = 'mass' | 'volume' | 'count' | 'container';

interface UnitDescriptor {
  canonical: string;
  family: UnitFamily;
  toBaseFactor: number;
}

const UNIT_MAP: Record<string, UnitDescriptor> = {
  g: { canonical: 'g', family: 'mass', toBaseFactor: 1 },
  gm: { canonical: 'g', family: 'mass', toBaseFactor: 1 },
  gms: { canonical: 'g', family: 'mass', toBaseFactor: 1 },
  gram: { canonical: 'g', family: 'mass', toBaseFactor: 1 },
  grams: { canonical: 'g', family: 'mass', toBaseFactor: 1 },
  kg: { canonical: 'kg', family: 'mass', toBaseFactor: 1000 },
  kgs: { canonical: 'kg', family: 'mass', toBaseFactor: 1000 },
  kilogram: { canonical: 'kg', family: 'mass', toBaseFactor: 1000 },
  kilograms: { canonical: 'kg', family: 'mass', toBaseFactor: 1000 },

  ml: { canonical: 'ml', family: 'volume', toBaseFactor: 1 },
  milliliter: { canonical: 'ml', family: 'volume', toBaseFactor: 1 },
  milliliters: { canonical: 'ml', family: 'volume', toBaseFactor: 1 },
  millilitre: { canonical: 'ml', family: 'volume', toBaseFactor: 1 },
  millilitres: { canonical: 'ml', family: 'volume', toBaseFactor: 1 },
  l: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  lt: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  ltr: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  ltrs: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  liter: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  liters: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  litre: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },
  litres: { canonical: 'L', family: 'volume', toBaseFactor: 1000 },

  pc: { canonical: 'pcs', family: 'count', toBaseFactor: 1 },
  pcs: { canonical: 'pcs', family: 'count', toBaseFactor: 1 },
  piece: { canonical: 'pcs', family: 'count', toBaseFactor: 1 },
  pieces: { canonical: 'pcs', family: 'count', toBaseFactor: 1 },
  unit: { canonical: 'pcs', family: 'count', toBaseFactor: 1 },
  units: { canonical: 'pcs', family: 'count', toBaseFactor: 1 },
  dozen: { canonical: 'dozen', family: 'count', toBaseFactor: 12 },
  doz: { canonical: 'dozen', family: 'count', toBaseFactor: 12 },

  pack: { canonical: 'pack', family: 'container', toBaseFactor: 1 },
  packs: { canonical: 'pack', family: 'container', toBaseFactor: 1 },
  pkt: { canonical: 'pack', family: 'container', toBaseFactor: 1 },
  packet: { canonical: 'pack', family: 'container', toBaseFactor: 1 },
  packets: { canonical: 'pack', family: 'container', toBaseFactor: 1 },
  bottle: { canonical: 'bottle', family: 'container', toBaseFactor: 1 },
  bottles: { canonical: 'bottle', family: 'container', toBaseFactor: 1 },
  box: { canonical: 'box', family: 'container', toBaseFactor: 1 },
  boxes: { canonical: 'box', family: 'container', toBaseFactor: 1 },
  jar: { canonical: 'jar', family: 'container', toBaseFactor: 1 },
  jars: { canonical: 'jar', family: 'container', toBaseFactor: 1 },
  tin: { canonical: 'tin', family: 'container', toBaseFactor: 1 },
  tins: { canonical: 'tin', family: 'container', toBaseFactor: 1 },
  pouch: { canonical: 'pouch', family: 'container', toBaseFactor: 1 },
  pouches: { canonical: 'pouch', family: 'container', toBaseFactor: 1 },
  bag: { canonical: 'bag', family: 'container', toBaseFactor: 1 },
  bags: { canonical: 'bag', family: 'container', toBaseFactor: 1 },
  sachet: { canonical: 'sachet', family: 'container', toBaseFactor: 1 },
  sachets: { canonical: 'sachet', family: 'container', toBaseFactor: 1 },
  bunch: { canonical: 'bunch', family: 'container', toBaseFactor: 1 },
  bunches: { canonical: 'bunch', family: 'container', toBaseFactor: 1 },
};

export function parseBasketUnit(raw?: string): UnitDescriptor | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/\./g, '');
  if (!cleaned) return null;
  return UNIT_MAP[cleaned] ?? null;
}

const defaultStoreConfig = (store: string): StoreFeeConfig => ({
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
});

function computeMaxPossibleStoreDiscount(maxSub: number, cfg: StoreFeeConfig): number {
  const flat = Math.max(0, cfg.discountAmount ?? 0);
  const couponPct = Math.max(0, cfg.couponPercent ?? 0);
  const couponMin = cfg.couponMinOrder ?? 0;
  let couponDisc = 0;
  if (couponPct > 0 && maxSub >= couponMin - 1e-6) {
    const rawCoupon = (maxSub * couponPct) / 100;
    const cap = cfg.couponMaxDiscount ?? null;
    couponDisc = cap !== null && cap >= 0 ? Math.min(rawCoupon, cap) : rawCoupon;
  }
  return round2(Math.min(maxSub, flat + couponDisc));
}

function computeStoreCost(subtotal: number, cfg: StoreFeeConfig): {
  deliveryFee: number;
  platformFee: number;
  handlingFee: number;
  storeDiscount: number;
  couponDiscount: number;
  couponAppliedCode: string | null;
  membershipFreeDeliveryApplied: boolean;
  totalPayable: number;
  minOrderAmount: number;
  meetsMinOrder: boolean;
  minOrderShortfall: number;
} {
  const sub = round2(subtotal);
  const flatDiscount = round2(Math.min(sub, Math.max(0, cfg.discountAmount ?? 0)));

  let couponDiscount = 0;
  let couponAppliedCode: string | null = null;
  const couponPct = Math.max(0, cfg.couponPercent ?? 0);
  const couponMin = Math.max(0, cfg.couponMinOrder ?? 0);
  if (couponPct > 0 && sub >= couponMin) {
    const rawPctDisc = round2((sub * couponPct) / 100);
    const cap = cfg.couponMaxDiscount ?? null;
    const capped = cap !== null && cap >= 0 ? Math.min(rawPctDisc, cap) : rawPctDisc;
    couponDiscount = round2(Math.min(Math.max(0, sub - flatDiscount), capped));
    if (couponDiscount > 0) {
      couponAppliedCode = cfg.couponCode ?? 'COUPON';
    }
  }

  const totalStoreDiscount = round2(flatDiscount + couponDiscount);
  const afterDiscount = round2(sub - totalStoreDiscount);

  const freeThreshold = cfg.freeDeliveryAbove ?? null;
  const membershipWaiver = Boolean(cfg.membershipFreeDelivery);
  const thresholdWaiver = freeThreshold !== null && freeThreshold >= 0 && sub >= freeThreshold;
  const deliveryFee =
    membershipWaiver || thresholdWaiver ? 0 : round2(Math.max(0, cfg.deliveryFee));
  const platformFee = round2(Math.max(0, cfg.platformFee));
  const handlingFee = round2(Math.max(0, cfg.handlingFee ?? 0));
  const minOrderAmount = round2(Math.max(0, cfg.minOrderAmount));
  const meetsMinOrder = sub >= minOrderAmount;
  const minOrderShortfall = meetsMinOrder ? 0 : round2(minOrderAmount - sub);
  const totalPayable = round2(afterDiscount + deliveryFee + platformFee + handlingFee);

  return {
    deliveryFee,
    platformFee,
    handlingFee,
    storeDiscount: flatDiscount,
    couponDiscount,
    couponAppliedCode,
    membershipFreeDeliveryApplied: membershipWaiver && (cfg.deliveryFee ?? 0) > 0,
    totalPayable,
    minOrderAmount,
    meetsMinOrder,
    minOrderShortfall,
  };
}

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
    const cost = computeStoreCost(sub, cfg);

    if (!cost.meetsMinOrder) {
      minOrderWarnings.push(
        `${store}: subtotal ₹${sub.toFixed(2)} is ₹${cost.minOrderShortfall.toFixed(2)} below minimum order ₹${cost.minOrderAmount.toFixed(2)}.`,
      );
    }

    let lastCheckedAt: string | undefined;
    for (const item of storeItems) {
      if (item.checkedAt && (!lastCheckedAt || item.checkedAt > lastCheckedAt)) {
        lastCheckedAt = item.checkedAt;
      }
    }

    itemsSubtotal = round2(itemsSubtotal + sub);
    totalFees = round2(totalFees + cost.deliveryFee + cost.platformFee + cost.handlingFee);
    totalDiscounts = round2(totalDiscounts + cost.storeDiscount + cost.couponDiscount);
    totalPayable = round2(totalPayable + cost.totalPayable);

    stores.push({
      store,
      items: storeItems,
      itemsSubtotal: sub,
      deliveryFee: cost.deliveryFee,
      platformFee: cost.platformFee,
      handlingFee: cost.handlingFee,
      storeDiscount: cost.storeDiscount,
      couponDiscount: cost.couponDiscount,
      couponAppliedCode: cost.couponAppliedCode,
      membershipFreeDeliveryApplied: cost.membershipFreeDeliveryApplied,
      totalPayable: cost.totalPayable,
      minOrderAmount: cost.minOrderAmount,
      meetsMinOrder: cost.meetsMinOrder,
      minOrderShortfall: cost.minOrderShortfall,
      lastCheckedAt,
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

function normalizeQuoteForItem(
  item: BasketInputItem,
  qty: number,
  q: BasketQuote,
): { assigned?: AssignedItemQuote; issue?: UnitIssue } {
  const canonicalStore = canonicalizeStoreName(q.store);
  const itemUnitProvided = item.unit !== undefined;
  const rawItemUnit = (item.unit ?? '').trim();
  const quoteUnitProvided = q.packUnit !== undefined;
  const rawQuoteUnit = (q.packUnit ?? '').trim();
  const packQtyProvided = q.packQuantity !== undefined;

  if (itemUnitProvided && !rawItemUnit) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: '',
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity,
        packUnit: q.packUnit,
        reason: 'missing_item_unit',
        message: `${item.name} is missing a unit (e.g. kg, g, L, ml, pack). Add the item unit instead of guessing.`,
      },
    };
  }

  if (quoteUnitProvided && !rawQuoteUnit) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: rawItemUnit || 'pack',
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity,
        packUnit: q.packUnit,
        reason: 'missing_pack_unit',
        message: `${item.name} quote at ${canonicalStore} is missing a pack unit. Select the store pack unit (e.g. g, kg, ml, L, pack).`,
      },
    };
  }

  if (packQtyProvided) {
    const pq = Number(q.packQuantity);
    if (!Number.isFinite(pq) || pq <= 0) {
      return {
        issue: {
          itemId: item.id,
          itemName: item.name,
          itemUnit: rawItemUnit || 'pack',
          quoteId: q.id,
          store: canonicalStore,
          packQuantity: q.packQuantity,
          packUnit: q.packUnit,
          reason: 'invalid_pack_quantity',
          message: `${item.name} quote at ${canonicalStore} has an invalid pack quantity.`,
        },
      };
    }
  }

  if (
    !itemUnitProvided &&
    ((quoteUnitProvided && rawQuoteUnit.toLowerCase() !== 'pack') ||
      (packQtyProvided && Number(q.packQuantity) !== 1))
  ) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: '',
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity,
        packUnit: q.packUnit,
        reason: 'missing_item_unit',
        message: `${item.name} is missing a unit while ${canonicalStore} specifies ${q.packQuantity ?? 1} ${rawQuoteUnit}. Add the item unit first.`,
      },
    };
  }

  if (
    packQtyProvided &&
    !quoteUnitProvided &&
    Number(q.packQuantity) !== 1 &&
    rawItemUnit.toLowerCase() !== 'pack'
  ) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: rawItemUnit,
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity,
        reason: 'missing_pack_unit',
        message: `${item.name} quote at ${canonicalStore} specifies pack size ${q.packQuantity} without a pack unit.`,
      },
    };
  }

  const effectiveItemUnitStr = rawItemUnit || 'pack';
  const itemDescriptor = parseBasketUnit(effectiveItemUnitStr);
  if (!itemDescriptor) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: effectiveItemUnitStr,
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity,
        packUnit: q.packUnit,
        reason: 'incompatible_units',
        message: `${item.name} uses unrecognized unit "${effectiveItemUnitStr}". Pick a standard unit (kg, g, L, ml, pcs, dozen, pack, bottle, box).`,
      },
    };
  }

  const effectiveQuoteUnitStr = rawQuoteUnit || itemDescriptor.canonical;
  const quoteDescriptor = parseBasketUnit(effectiveQuoteUnitStr);
  if (!quoteDescriptor) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: itemDescriptor.canonical,
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity,
        packUnit: effectiveQuoteUnitStr,
        reason: 'incompatible_units',
        message: `${item.name} quote at ${canonicalStore} uses unrecognized unit "${effectiveQuoteUnitStr}".`,
      },
    };
  }

  const sameFamily = itemDescriptor.family === quoteDescriptor.family;
  const sameContainer =
    itemDescriptor.family !== 'container' || itemDescriptor.canonical === quoteDescriptor.canonical;

  if (!sameFamily || !sameContainer) {
    return {
      issue: {
        itemId: item.id,
        itemName: item.name,
        itemUnit: itemDescriptor.canonical,
        quoteId: q.id,
        store: canonicalStore,
        packQuantity: q.packQuantity ?? 1,
        packUnit: quoteDescriptor.canonical,
        reason: 'incompatible_units',
        message: `Unit mismatch for ${item.name} at ${canonicalStore}: item needs "${itemDescriptor.canonical}" but store quote uses "${quoteDescriptor.canonical}".`,
      },
    };
  }

  const pricingMode: 'pack' | 'loose' = q.pricingMode === 'loose' ? 'loose' : 'pack';
  const packQty = packQtyProvided ? Number(q.packQuantity) : 1;
  const neededBase = qty * itemDescriptor.toBaseFactor;
  const packBase = packQty * quoteDescriptor.toBaseFactor;

  const packPrice = round2(Math.max(0, Number(q.price) || 0));
  const packDiscount = round2(Math.max(0, Number(q.discountAmount) || 0));
  const netPackPrice = round2(Math.max(0, packPrice - packDiscount));

  const packsRequired =
    pricingMode === 'loose'
      ? round2(neededBase / packBase)
      : Math.max(1, Math.ceil((neededBase - 1e-9) / packBase));

  const lineTotal = round2(packsRequired * netPackPrice);
  const unitPrice = round2((packPrice * packsRequired) / qty);
  const unitDiscount = round2((packDiscount * packsRequired) / qty);
  const netUnitPrice = round2(lineTotal / qty);

  return {
    assigned: {
      itemId: item.id,
      itemName: item.name,
      quantity: qty,
      unit: itemDescriptor.canonical,
      store: canonicalStore,
      packQuantity: packQty,
      packUnit: quoteDescriptor.canonical,
      pricingMode,
      packsRequired,
      packPrice,
      packDiscount,
      netPackPrice,
      unitPrice,
      unitDiscount,
      netUnitPrice,
      lineTotal,
      dataSource: q.dataSource ?? 'Manual entry',
      isVerifiedLive: Boolean(q.isVerifiedLive),
      checkedAt: q.checkedAt,
    },
  };
}

function makeSolutionLabel(assignments: AssignedItemQuote[]): string {
  const usedStores = Array.from(new Set(assignments.map((c) => c.store)));
  return usedStores.length === 1 ? usedStores[0] : `Smart split (${usedStores.join(' + ')})`;
}

function totalShortfall(sol: BasketSolution): number {
  return round2(sol.stores.reduce((acc, s) => acc + s.minOrderShortfall, 0));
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
      unitIssues: [],
      outOfStockWarnings: [],
      singleStoreBaskets: [],
      incompleteSingleStores: [],
      cheapestSingleStore: null,
      cheapestMultiStore: null,
      bestStrictMultiStore: null,
      fewerDeliveriesBasket: null,
      recommendedBasket: null,
      shortfallSummary: [],
      naiveItemCheapestTotal: null,
      estimatedSavingsVsBestSingleStore: 0,
      estimatedSavingsVsWorstSingleStore: 0,
      estimatedSavingsVsNaiveItemPick: 0,
    };
  }

  const configMap = new Map<string, StoreFeeConfig>();
  for (const cfg of storeConfigs) {
    const canon = canonicalizeStoreName(cfg.store);
    configMap.set(canon, { ...cfg, store: canon });
  }

  const outOfStockWarnings: string[] = [];
  const missingItems: MissingAvailabilityWarning[] = [];
  const unitIssues: UnitIssue[] = [];
  const itemOptions = new Map<string, AssignedItemQuote[]>();

  for (const item of items) {
    const qty = Math.max(0.01, Number(item.quantity) || 1);
    const matching = quotes.filter((q) => q.itemId === item.id);
    const outStores = matching
      .filter((q) => q.inStock === false)
      .map((q) => canonicalizeStoreName(q.store));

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

    const bestPerStore = new Map<string, AssignedItemQuote>();
    let itemUnitErrors = 0;

    for (const q of inStockQuotes) {
      const normalized = normalizeQuoteForItem(item, qty, q);
      if (normalized.issue) {
        unitIssues.push(normalized.issue);
        itemUnitErrors++;
        continue;
      }
      if (normalized.assigned) {
        const existing = bestPerStore.get(normalized.assigned.store);
        if (!existing || normalized.assigned.lineTotal < existing.lineTotal) {
          bestPerStore.set(normalized.assigned.store, normalized.assigned);
        }
      }
    }

    const validOptions = Array.from(bestPerStore.values()).sort((a, b) => a.lineTotal - b.lineTotal);
    if (!validOptions.length) {
      missingItems.push({
        itemId: item.id,
        itemName: item.name,
        reason: itemUnitErrors > 0 ? 'unit_mismatch' : 'no_quotes',
        outOfStockStores: outStores,
      });
      continue;
    }

    itemOptions.set(item.id, validOptions);
  }

  if (missingItems.length > 0) {
    const hasBlockingUnitMismatch = missingItems.some((m) => m.reason === 'unit_mismatch');
    return {
      status: hasBlockingUnitMismatch ? 'unit_mismatch' : 'missing_quotes',
      preference,
      missingItems,
      unitIssues,
      outOfStockWarnings,
      singleStoreBaskets: [],
      incompleteSingleStores: [],
      cheapestSingleStore: null,
      cheapestMultiStore: null,
      bestStrictMultiStore: null,
      fewerDeliveriesBasket: null,
      recommendedBasket: null,
      shortfallSummary: [],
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

  if (candidateStores.length > 12) {
    const storeScore = new Map<string, number>();
    for (const s of candidateStores) {
      const cfg = configMap.get(s) ?? defaultStoreConfig(s);
      let sumMin = cfg.deliveryFee + cfg.platformFee + (cfg.handlingFee ?? 0);
      for (const item of items) {
        const opt = itemOptions.get(item.id)?.find((o) => o.store === s);
        sumMin += opt ? opt.lineTotal : 1e6;
      }
      storeScore.set(s, sumMin);
    }
    candidateStores.sort((a, b) => (storeScore.get(a) ?? 1e9) - (storeScore.get(b) ?? 1e9));
    candidateStores = candidateStores.slice(0, 12);
  }

  const storeIndexMap = new Map<string, number>();
  candidateStores.forEach((s, idx) => storeIndexMap.set(s, idx));

  const storeCfgs = candidateStores.map((s) => configMap.get(s) ?? defaultStoreConfig(s));

  // 1. Complete Single-Store Solutions + Transparent Incomplete Store Notices
  const singleStoreBaskets: BasketSolution[] = [];
  const incompleteSingleStores: IncompleteStoreNotice[] = [];

  for (const store of candidateStores) {
    const assignments: AssignedItemQuote[] = [];
    const missingNames: string[] = [];
    for (const item of items) {
      const match = itemOptions.get(item.id)?.find((o) => o.store === store);
      if (!match) {
        missingNames.push(item.name);
      } else {
        assignments.push(match);
      }
    }
    if (missingNames.length === 0) {
      singleStoreBaskets.push(buildSolution(store, assignments, configMap));
    } else if (assignments.length > 0) {
      incompleteSingleStores.push({
        store,
        coveredCount: assignments.length,
        totalCount: items.length,
        missingItemNames: missingNames,
        partialSubtotal: round2(assignments.reduce((s, a) => s + a.lineTotal, 0)),
      });
    }
  }

  singleStoreBaskets.sort((a, b) => {
    if (enforceMinOrder && a.meetsAllMinOrders !== b.meetsAllMinOrders) {
      return a.meetsAllMinOrders ? -1 : 1;
    }
    return a.totalPayable - b.totalPayable;
  });

  const feasibleSingleStores = singleStoreBaskets.filter((b) => b.meetsAllMinOrders);
  const cheapestSingleStore = enforceMinOrder
    ? (feasibleSingleStores[0] ?? null)
    : (singleStoreBaskets[0] ?? null);

  // 2. Naive item-by-item cheapest baseline
  const naiveAssignments: AssignedItemQuote[] = [];
  for (const item of items) {
    const opts = itemOptions.get(item.id) ?? [];
    naiveAssignments.push(opts[0]);
  }
  const naiveSolution = buildSolution('Cheapest individual items', naiveAssignments, configMap);
  const naiveItemCheapestTotal = naiveSolution.totalPayable;

  // 3. Exact assignment optimization (Branch-and-Bound seeded with subset-repair solutions)
  const tracker: {
    bestFeasible: BasketSolution | null;
    bestStrictMultiFeasible: BasketSolution | null;
    bestStrictMultiAny: BasketSolution | null;
    bestFewerDeliveries: BasketSolution | null;
    bestOverallAny: BasketSolution | null;
    closestShortfallSol: BasketSolution | null;
    closestShortfallAmount: number;
  } = {
    bestFeasible: null,
    bestStrictMultiFeasible: null,
    bestStrictMultiAny: null,
    bestFewerDeliveries: null,
    bestOverallAny: null,
    closestShortfallSol: null,
    closestShortfallAmount: Infinity,
  };

  const recordCandidate = (assignments: AssignedItemQuote[]) => {
    const sol = buildSolution(makeSolutionLabel(assignments), assignments, configMap);

    if (
      !tracker.bestOverallAny ||
      sol.totalPayable < tracker.bestOverallAny.totalPayable ||
      (sol.totalPayable === tracker.bestOverallAny.totalPayable &&
        sol.storeCount < tracker.bestOverallAny.storeCount)
    ) {
      tracker.bestOverallAny = sol;
    }

    if (sol.storeCount >= 2) {
      if (
        !tracker.bestStrictMultiAny ||
        sol.totalPayable < tracker.bestStrictMultiAny.totalPayable ||
        (sol.totalPayable === tracker.bestStrictMultiAny.totalPayable &&
          sol.storeCount < tracker.bestStrictMultiAny.storeCount)
      ) {
        tracker.bestStrictMultiAny = sol;
      }
    }

    const sf = totalShortfall(sol);
    if (
      !tracker.closestShortfallSol ||
      sf < tracker.closestShortfallAmount ||
      (sf === tracker.closestShortfallAmount &&
        sol.totalPayable < tracker.closestShortfallSol.totalPayable)
    ) {
      tracker.closestShortfallSol = sol;
      tracker.closestShortfallAmount = sf;
    }

    if (sol.meetsAllMinOrders) {
      if (
        !tracker.bestFeasible ||
        sol.totalPayable < tracker.bestFeasible.totalPayable ||
        (sol.totalPayable === tracker.bestFeasible.totalPayable &&
          sol.storeCount < tracker.bestFeasible.storeCount)
      ) {
        tracker.bestFeasible = sol;
      }

      if (sol.storeCount >= 2) {
        if (
          !tracker.bestStrictMultiFeasible ||
          sol.totalPayable < tracker.bestStrictMultiFeasible.totalPayable ||
          (sol.totalPayable === tracker.bestStrictMultiFeasible.totalPayable &&
            sol.storeCount < tracker.bestStrictMultiFeasible.storeCount)
        ) {
          tracker.bestStrictMultiFeasible = sol;
        }
      }
    }

    if (!enforceMinOrder || sol.meetsAllMinOrders) {
      if (
        !tracker.bestFewerDeliveries ||
        sol.storeCount < tracker.bestFewerDeliveries.storeCount ||
        (sol.storeCount === tracker.bestFewerDeliveries.storeCount &&
          sol.totalPayable < tracker.bestFewerDeliveries.totalPayable)
      ) {
        tracker.bestFewerDeliveries = sol;
      }
    }
  };

  // Seed with subset-based min-order repair
  const numStores = candidateStores.length;
  const totalMasks = 1 << numStores;

  for (let mask = 1; mask < totalMasks; mask++) {
    const allowed = new Set<string>();
    for (let i = 0; i < numStores; i++) {
      if (mask & (1 << i)) allowed.add(candidateStores[i]);
    }

    const chosen: AssignedItemQuote[] = [];
    let coversAll = true;
    for (const item of items) {
      const opts = (itemOptions.get(item.id) ?? []).filter((o) => allowed.has(o.store));
      if (!opts.length) {
        coversAll = false;
        break;
      }
      chosen.push(opts[0]);
    }
    if (!coversAll) continue;

    recordCandidate([...chosen]);

    if (enforceMinOrder) {
      const repaired = [...chosen];
      for (let iter = 0; iter < items.length * 2; iter++) {
        const subMap = new Map<string, number>();
        for (const a of repaired) {
          subMap.set(a.store, round2((subMap.get(a.store) ?? 0) + a.lineTotal));
        }

        const underMinStores = Array.from(subMap.entries())
          .map(([store, sub]) => ({
            store,
            shortfall: Math.max(0, (configMap.get(store)?.minOrderAmount ?? 0) - sub),
          }))
          .filter((x) => x.shortfall > 0);

        if (!underMinStores.length) break;

        underMinStores.sort((a, b) => a.shortfall - b.shortfall);
        const targetStore = underMinStores[0].store;

        let bestMove: { idx: number; alt: AssignedItemQuote; score: number } | null = null;
        for (let idx = 0; idx < items.length; idx++) {
          const cur = repaired[idx];
          if (cur.store === targetStore) continue;

          const curStoreSub = subMap.get(cur.store) ?? 0;
          const curStoreMin = configMap.get(cur.store)?.minOrderAmount ?? 0;
          const alt = (itemOptions.get(items[idx].id) ?? []).find((o) => o.store === targetStore);
          if (!alt) continue;

          const remainingAtCur = round2(curStoreSub - cur.lineTotal);
          const breaksCurMin =
            remainingAtCur > 0 && curStoreSub >= curStoreMin && remainingAtCur < curStoreMin;
          const extraCost = alt.lineTotal - cur.lineTotal;
          const penalty = breaksCurMin ? 1e5 : 0;
          const score = penalty + extraCost / Math.max(0.01, alt.lineTotal);

          if (!bestMove || score < bestMove.score) {
            bestMove = { idx, alt, score };
          }
        }

        if (!bestMove) break;
        repaired[bestMove.idx] = bestMove.alt;
      }

      recordCandidate(repaired);
    }
  }

  // Exact Branch-and-Bound over flexible items
  const fixedAssignments: AssignedItemQuote[] = [];
  const flexList: Array<{ item: BasketInputItem; options: AssignedItemQuote[] }> = [];

  for (const item of items) {
    const opts = (itemOptions.get(item.id) ?? []).filter((o) => storeIndexMap.has(o.store));
    if (opts.length === 1) {
      fixedAssignments.push(opts[0]);
    } else {
      flexList.push({ item, options: opts });
    }
  }

  flexList.sort((a, b) => {
    if (a.options.length !== b.options.length) return a.options.length - b.options.length;
    const spreadA = a.options[a.options.length - 1].lineTotal - a.options[0].lineTotal;
    const spreadB = b.options[b.options.length - 1].lineTotal - b.options[0].lineTotal;
    return spreadB - spreadA;
  });

  const flexCount = flexList.length;
  const remMinItemCost = new Float64Array(flexCount + 1);
  const remMaxStoreAdd: Float64Array[] = Array.from(
    { length: flexCount + 1 },
    () => new Float64Array(numStores),
  );

  for (let i = flexCount - 1; i >= 0; i--) {
    const opts = flexList[i].options;
    remMinItemCost[i] = remMinItemCost[i + 1] + opts[0].lineTotal;
    for (let s = 0; s < numStores; s++) {
      remMaxStoreAdd[i][s] = remMaxStoreAdd[i + 1][s];
    }
    for (const o of opts) {
      const sIdx = storeIndexMap.get(o.store)!;
      remMaxStoreAdd[i][sIdx] += o.lineTotal;
    }
  }

  const subArr = new Float64Array(numStores);
  const usedCountArr = new Int32Array(numStores);
  let fixedItemSum = 0;

  for (const a of fixedAssignments) {
    const sIdx = storeIndexMap.get(a.store)!;
    subArr[sIdx] = round2(subArr[sIdx] + a.lineTotal);
    usedCountArr[sIdx]++;
    fixedItemSum = round2(fixedItemSum + a.lineTotal);
  }

  let initialActiveStores = 0;
  for (let s = 0; s < numStores; s++) {
    if (usedCountArr[s] > 0) initialActiveStores++;
  }

  const chosenFlex: AssignedItemQuote[] = new Array(flexCount);
  let nodesVisited = 0;
  const MAX_NODES = 250_000;

  const dfs = (idx: number, currentItemSum: number, activeStores: number) => {
    if (nodesVisited >= MAX_NODES) return;
    nodesVisited++;

    if (enforceMinOrder) {
      for (let s = 0; s < numStores; s++) {
        if (usedCountArr[s] > 0) {
          const minOrd = storeCfgs[s].minOrderAmount;
          if (minOrd > 0 && subArr[s] + remMaxStoreAdd[idx][s] < minOrd - 1e-6) {
            return;
          }
        }
      }
    }

    const primaryBest = enforceMinOrder ? tracker.bestFeasible : tracker.bestOverallAny;
    const multiBest = enforceMinOrder ? tracker.bestStrictMultiFeasible : tracker.bestStrictMultiAny;

    if (primaryBest !== null && tracker.bestFewerDeliveries !== null) {
      let lb = currentItemSum + remMinItemCost[idx];
      let reachableStoresCount = 0;

      for (let s = 0; s < numStores; s++) {
        const maxPossibleSub = subArr[s] + remMaxStoreAdd[idx][s];
        if (usedCountArr[s] > 0 || remMaxStoreAdd[idx][s] > 0) {
          reachableStoresCount++;
        }
        if (usedCountArr[s] > 0) {
          const cfg = storeCfgs[s];
          lb += Math.max(0, cfg.platformFee);
          lb += Math.max(0, cfg.handlingFee ?? 0);
          const freeAt = cfg.freeDeliveryAbove ?? null;
          if (!cfg.membershipFreeDelivery && (freeAt === null || maxPossibleSub < freeAt - 1e-6)) {
            lb += Math.max(0, cfg.deliveryFee);
          }
          lb -= computeMaxPossibleStoreDiscount(maxPossibleSub, cfg);
        } else if (remMaxStoreAdd[idx][s] > 0) {
          lb -= computeMaxPossibleStoreDiscount(maxPossibleSub, storeCfgs[s]);
        }
      }

      const cannotBeatCheapest = lb > primaryBest.totalPayable + 1e-6;
      const cannotBeatFewer =
        activeStores > tracker.bestFewerDeliveries.storeCount ||
        (activeStores === tracker.bestFewerDeliveries.storeCount &&
          lb > tracker.bestFewerDeliveries.totalPayable + 1e-6);
      const canStillBeMulti = reachableStoresCount >= 2;
      const cannotBeatMulti =
        !canStillBeMulti || (multiBest !== null && lb > multiBest.totalPayable + 1e-6);

      if (cannotBeatCheapest && cannotBeatFewer && cannotBeatMulti) {
        return;
      }
    }

    if (idx === flexCount) {
      recordCandidate([...fixedAssignments, ...chosenFlex]);
      return;
    }

    const opts = flexList[idx].options;
    for (let k = 0; k < opts.length; k++) {
      const opt = opts[k];
      const sIdx = storeIndexMap.get(opt.store)!;
      const wasUnused = usedCountArr[sIdx] === 0;
      const prevSub = subArr[sIdx];

      chosenFlex[idx] = opt;
      usedCountArr[sIdx]++;
      subArr[sIdx] = round2(prevSub + opt.lineTotal);

      dfs(idx + 1, round2(currentItemSum + opt.lineTotal), activeStores + (wasUnused ? 1 : 0));

      subArr[sIdx] = prevSub;
      usedCountArr[sIdx]--;
    }
  };

  dfs(0, fixedItemSum, initialActiveStores);

  if (enforceMinOrder && !tracker.bestFeasible) {
    const shortfallSummary: StoreShortfallInfo[] = (tracker.closestShortfallSol?.stores ?? [])
      .filter((s) => !s.meetsMinOrder)
      .map((s) => ({
        store: s.store,
        subtotal: s.itemsSubtotal,
        minOrderAmount: s.minOrderAmount,
        shortfall: s.minOrderShortfall,
      }));

    return {
      status: 'no_valid_basket',
      preference,
      missingItems: [],
      unitIssues,
      outOfStockWarnings,
      singleStoreBaskets,
      incompleteSingleStores,
      cheapestSingleStore: null,
      cheapestMultiStore: null,
      bestStrictMultiStore: null,
      fewerDeliveriesBasket: null,
      recommendedBasket: null,
      shortfallSummary,
      naiveItemCheapestTotal,
      estimatedSavingsVsBestSingleStore: 0,
      estimatedSavingsVsWorstSingleStore: 0,
      estimatedSavingsVsNaiveItemPick: 0,
    };
  }

  const cheapestMultiStore = enforceMinOrder ? tracker.bestFeasible : tracker.bestOverallAny;
  const bestStrictMultiStore = enforceMinOrder
    ? tracker.bestStrictMultiFeasible
    : tracker.bestStrictMultiAny;
  const fewerDeliveriesBasket =
    tracker.bestFewerDeliveries ?? cheapestSingleStore ?? cheapestMultiStore;

  const recommendedBasket =
    preference === 'fewer_deliveries' ? fewerDeliveriesBasket : cheapestMultiStore;

  const validSingleStores = enforceMinOrder ? feasibleSingleStores : singleStoreBaskets;
  const bestSinglePayable = cheapestSingleStore?.totalPayable ?? null;
  const worstSinglePayable =
    validSingleStores.length > 0
      ? Math.max(...validSingleStores.map((b) => b.totalPayable))
      : null;

  const recPayable = recommendedBasket?.totalPayable ?? 0;
  const estimatedSavingsVsBestSingleStore =
    recommendedBasket && bestSinglePayable !== null
      ? round2(Math.max(0, bestSinglePayable - recPayable))
      : 0;
  const estimatedSavingsVsWorstSingleStore =
    recommendedBasket && worstSinglePayable !== null
      ? round2(Math.max(0, worstSinglePayable - recPayable))
      : 0;
  const estimatedSavingsVsNaiveItemPick =
    recommendedBasket && naiveItemCheapestTotal !== null
      ? round2(Math.max(0, naiveItemCheapestTotal - recPayable))
      : 0;

  return {
    status: 'ok',
    preference,
    missingItems: [],
    unitIssues,
    outOfStockWarnings,
    singleStoreBaskets,
    incompleteSingleStores,
    cheapestSingleStore,
    cheapestMultiStore,
    bestStrictMultiStore,
    fewerDeliveriesBasket,
    recommendedBasket,
    shortfallSummary: [],
    naiveItemCheapestTotal,
    estimatedSavingsVsBestSingleStore,
    estimatedSavingsVsWorstSingleStore,
    estimatedSavingsVsNaiveItemPick,
  };
}
