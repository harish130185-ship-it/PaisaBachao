import { describe, expect, it } from 'vitest';
import { optimizeSmartBasket } from '@shared/smartBasket';

describe('optimizeSmartBasket', () => {
  it('handles trap case where cheapest individual items cost more than single-store after fees', () => {
    const result = optimizeSmartBasket({
      items: [
        { id: 'atta', name: 'Atta 5kg', quantity: 1, unit: 'pack' },
        { id: 'oil', name: 'Mustard Oil 1L', quantity: 1, unit: 'bottle' },
      ],
      quotes: [
        { itemId: 'atta', store: 'Blinkit', price: 100, inStock: true },
        { itemId: 'atta', store: 'Zepto', price: 120, inStock: true },
        { itemId: 'oil', store: 'Zepto', price: 100, inStock: true },
        { itemId: 'oil', store: 'Blinkit', price: 120, inStock: true },
      ],
      storeConfigs: [
        { store: 'Blinkit', deliveryFee: 40, platformFee: 10, minOrderAmount: 0 },
        { store: 'Zepto', deliveryFee: 40, platformFee: 10, minOrderAmount: 0 },
      ],
    });

    expect(result.status).toBe('ok');
    // Naive item-by-item split: 100 + 100 + 50 + 50 = 300
    expect(result.naiveItemCheapestTotal).toBe(300);
    // Single-store Blinkit: 100 + 120 + 50 = 270
    expect(result.recommendedBasket?.totalPayable).toBe(270);
    expect(result.recommendedBasket?.storeCount).toBe(1);
    expect(result.estimatedSavingsVsNaiveItemPick).toBe(30);
  });

  it('chooses multi-store split when item savings outweigh second delivery fee', () => {
    const result = optimizeSmartBasket({
      items: [
        { id: 'rice', name: 'Basmati Rice 5kg', quantity: 1, unit: 'pack' },
        { id: 'ghee', name: 'Cow Ghee 1L', quantity: 1, unit: 'jar' },
      ],
      quotes: [
        { itemId: 'rice', store: 'Amazon', price: 300, inStock: true },
        { itemId: 'rice', store: 'BigBasket', price: 420, inStock: true },
        { itemId: 'ghee', store: 'BigBasket', price: 300, inStock: true },
        { itemId: 'ghee', store: 'Amazon', price: 420, inStock: true },
      ],
      storeConfigs: [
        { store: 'Amazon', deliveryFee: 30, platformFee: 0, minOrderAmount: 0 },
        { store: 'BigBasket', deliveryFee: 30, platformFee: 0, minOrderAmount: 0 },
      ],
      preference: 'max_savings',
    });

    expect(result.status).toBe('ok');
    expect(result.cheapestSingleStore?.totalPayable).toBe(750);
    expect(result.cheapestMultiStore?.totalPayable).toBe(660);
    expect(result.recommendedBasket?.storeCount).toBe(2);
    expect(result.estimatedSavingsVsBestSingleStore).toBe(90);
  });

  it('respects minimum order restrictions and rejects infeasible low-value splits', () => {
    const result = optimizeSmartBasket({
      items: [
        { id: 'salt', name: 'Tata Salt 1kg', quantity: 1, unit: 'pack' },
        { id: 'tea', name: 'Tata Tea 500g', quantity: 1, unit: 'pack' },
      ],
      quotes: [
        { itemId: 'salt', store: 'JioMart', price: 25, inStock: true },
        { itemId: 'salt', store: 'Local shop', price: 28, inStock: true },
        { itemId: 'tea', store: 'Local shop', price: 220, inStock: true },
        { itemId: 'tea', store: 'JioMart', price: 260, inStock: true },
      ],
      storeConfigs: [
        { store: 'JioMart', deliveryFee: 0, platformFee: 0, minOrderAmount: 400 },
        { store: 'Local shop', deliveryFee: 0, platformFee: 0, minOrderAmount: 0 },
      ],
      enforceMinOrder: true,
    });

    expect(result.status).toBe('ok');
    // Splitting Salt @ JioMart (₹25 < ₹400 minOrder) is invalid; Local shop clears minOrder
    expect(result.recommendedBasket?.meetsAllMinOrders).toBe(true);
    expect(result.recommendedBasket?.stores[0]?.store).toBe('Local shop');
    expect(result.recommendedBasket?.totalPayable).toBe(248);
  });

  it('switches between max_savings and fewer_deliveries preferences properly', () => {
    const common = {
      items: [
        { id: 'dal', name: 'Toor Dal 2kg', quantity: 1 },
        { id: 'sugar', name: 'Sugar 2kg', quantity: 1 },
      ],
      quotes: [
        { itemId: 'dal', store: 'BigBasket', price: 200, inStock: true },
        { itemId: 'dal', store: 'Flipkart', price: 250, inStock: true },
        { itemId: 'sugar', store: 'Flipkart', price: 90, inStock: true },
        { itemId: 'sugar', store: 'BigBasket', price: 110, inStock: true },
      ],
      storeConfigs: [
        { store: 'BigBasket', deliveryFee: 10, platformFee: 0, minOrderAmount: 0 },
        { store: 'Flipkart', deliveryFee: 10, platformFee: 0, minOrderAmount: 0 },
      ],
    };

    const maxSav = optimizeSmartBasket({ ...common, preference: 'max_savings' });
    const fewerDel = optimizeSmartBasket({ ...common, preference: 'fewer_deliveries' });

    // Multi-store = 200 + 90 + 10 + 10 = 310; Single-store BigBasket = 200 + 110 + 10 = 320
    expect(maxSav.recommendedBasket?.totalPayable).toBe(310);
    expect(maxSav.recommendedBasket?.storeCount).toBe(2);

    expect(fewerDel.recommendedBasket?.totalPayable).toBe(320);
    expect(fewerDel.recommendedBasket?.storeCount).toBe(1);
  });

  it('applies freeDeliveryAbove waiver and flags out-of-stock items clearly', () => {
    const freeRes = optimizeSmartBasket({
      items: [{ id: 'oil', name: 'Oil 5L', quantity: 1 }],
      quotes: [{ itemId: 'oil', store: 'Amazon', price: 650, discountAmount: 50, inStock: true }],
      storeConfigs: [
        {
          store: 'Amazon',
          deliveryFee: 40,
          platformFee: 5,
          minOrderAmount: 0,
          freeDeliveryAbove: 499,
          discountAmount: 20,
        },
      ],
    });

    expect(freeRes.status).toBe('ok');
    // Net item = 600 (>= 499 so delivery fee waived!), store discount 20, platform fee 5 -> 585
    expect(freeRes.recommendedBasket?.totalPayable).toBe(585);

    const oosRes = optimizeSmartBasket({
      items: [{ id: 'milk', name: 'Milk', quantity: 1 }],
      quotes: [{ itemId: 'milk', store: 'Blinkit', price: 60, inStock: false }],
    });
    expect(oosRes.status).toBe('missing_quotes');
    expect(oosRes.missingItems[0]?.reason).toBe('all_out_of_stock');
  });

  it('normalizes pack sizes across units (1 kg vs 2 x 500 g packs) and volume units (L vs ml)', () => {
    const riceRes = optimizeSmartBasket({
      items: [{ id: 'rice', name: 'Basmati Rice', quantity: 1, unit: 'kg' }],
      quotes: [
        { itemId: 'rice', store: 'Blinkit', price: 30, packQuantity: 500, packUnit: 'g', inStock: true },
        { itemId: 'rice', store: 'BigBasket', price: 50, packQuantity: 1, packUnit: 'kg', inStock: true },
      ],
    });

    expect(riceRes.status).toBe('ok');
    expect(riceRes.recommendedBasket?.totalPayable).toBe(50);
    expect(riceRes.recommendedBasket?.stores[0]?.store).toBe('BigBasket');
    expect(riceRes.recommendedBasket?.assignments[0]?.packsRequired).toBe(1);

    const blinkitOption = riceRes.singleStoreBaskets.find((b) => b.label === 'Blinkit');
    expect(blinkitOption?.totalPayable).toBe(60);
    expect(blinkitOption?.assignments[0]?.packsRequired).toBe(2);

    const milkRes = optimizeSmartBasket({
      items: [{ id: 'milk', name: 'Full Cream Milk', quantity: 2, unit: 'L' }],
      quotes: [
        { itemId: 'milk', store: 'Zepto', price: 28, packQuantity: 500, packUnit: 'ml', inStock: true },
        { itemId: 'milk', store: 'Blinkit', price: 60, packQuantity: 1, packUnit: 'L', inStock: true },
      ],
    });

    expect(milkRes.status).toBe('ok');
    expect(milkRes.recommendedBasket?.totalPayable).toBe(112);
    expect(milkRes.recommendedBasket?.stores[0]?.store).toBe('Zepto');
    expect(milkRes.recommendedBasket?.assignments[0]?.packsRequired).toBe(4);
  });

  it('flags missing or incompatible units for user correction instead of guessing', () => {
    const incompatible = optimizeSmartBasket({
      items: [{ id: 'rice', name: 'Basmati Rice', quantity: 1, unit: 'kg' }],
      quotes: [
        { itemId: 'rice', store: 'Blinkit', price: 30, packQuantity: 500, packUnit: 'ml', inStock: true },
      ],
    });

    expect(incompatible.status).toBe('unit_mismatch');
    expect(incompatible.recommendedBasket).toBeNull();
    expect(incompatible.unitIssues[0]?.reason).toBe('incompatible_units');

    const missingPackUnit = optimizeSmartBasket({
      items: [{ id: 'rice', name: 'Basmati Rice', quantity: 1, unit: 'kg' }],
      quotes: [
        { itemId: 'rice', store: 'Blinkit', price: 30, packQuantity: 500, inStock: true },
      ],
    });

    expect(missingPackUnit.status).toBe('unit_mismatch');
    expect(missingPackUnit.recommendedBasket).toBeNull();
    expect(missingPackUnit.unitIssues[0]?.reason).toBe('missing_pack_unit');

    const missingItemUnit = optimizeSmartBasket({
      items: [{ id: 'rice', name: 'Basmati Rice', quantity: 1, unit: '' }],
      quotes: [
        { itemId: 'rice', store: 'Blinkit', price: 30, packQuantity: 500, packUnit: 'g', inStock: true },
      ],
    });

    expect(missingItemUnit.status).toBe('unit_mismatch');
    expect(missingItemUnit.recommendedBasket).toBeNull();
    expect(missingItemUnit.unitIssues[0]?.reason).toBe('missing_item_unit');
  });

  it('regression: shifts item from cheaper store to satisfy minimum order instead of picking invalid ₹150 split', () => {
    const result = optimizeSmartBasket({
      items: [
        { id: 'A', name: 'Item A', quantity: 1, unit: 'pack' },
        { id: 'B', name: 'Item B', quantity: 1, unit: 'pack' },
        { id: 'C', name: 'Item C', quantity: 1, unit: 'pack' },
      ],
      quotes: [
        { itemId: 'A', store: 'X', price: 60, packQuantity: 1, packUnit: 'pack', inStock: true },
        { itemId: 'B', store: 'Y', price: 60, packQuantity: 1, packUnit: 'pack', inStock: true },
        { itemId: 'C', store: 'X', price: 40, packQuantity: 1, packUnit: 'pack', inStock: true },
        { itemId: 'C', store: 'Y', price: 30, packQuantity: 1, packUnit: 'pack', inStock: true },
      ],
      storeConfigs: [
        { store: 'X', deliveryFee: 0, platformFee: 0, minOrderAmount: 100 },
        { store: 'Y', deliveryFee: 0, platformFee: 0, minOrderAmount: 0 },
      ],
      enforceMinOrder: true,
    });

    expect(result.status).toBe('ok');
    expect(result.naiveItemCheapestTotal).toBe(150);
    expect(result.recommendedBasket).not.toBeNull();
    expect(result.recommendedBasket?.meetsAllMinOrders).toBe(true);
    expect(result.recommendedBasket?.totalPayable).toBe(160);
    const storeX = result.recommendedBasket?.stores.find((s) => s.store === 'X');
    const storeY = result.recommendedBasket?.stores.find((s) => s.store === 'Y');
    expect(storeX?.itemsSubtotal).toBe(100);
    expect(storeX?.meetsMinOrder).toBe(true);
    expect(storeY?.itemsSubtotal).toBe(60);
  });

  it('returns no_valid_basket with shortfall and never recommends an invalid basket when min order is impossible', () => {
    const result = optimizeSmartBasket({
      items: [
        { id: 'A', name: 'Item A', quantity: 1, unit: 'pack' },
        { id: 'B', name: 'Item B', quantity: 1, unit: 'pack' },
        { id: 'C', name: 'Item C', quantity: 1, unit: 'pack' },
      ],
      quotes: [
        { itemId: 'A', store: 'X', price: 60, packQuantity: 1, packUnit: 'pack', inStock: true },
        { itemId: 'B', store: 'Y', price: 60, packQuantity: 1, packUnit: 'pack', inStock: true },
        { itemId: 'C', store: 'X', price: 40, packQuantity: 1, packUnit: 'pack', inStock: true },
        { itemId: 'C', store: 'Y', price: 30, packQuantity: 1, packUnit: 'pack', inStock: true },
      ],
      storeConfigs: [
        { store: 'X', deliveryFee: 0, platformFee: 0, minOrderAmount: 200 },
        { store: 'Y', deliveryFee: 0, platformFee: 0, minOrderAmount: 0 },
      ],
      enforceMinOrder: true,
    });

    expect(result.status).toBe('no_valid_basket');
    expect(result.recommendedBasket).toBeNull();
    expect(result.cheapestMultiStore).toBeNull();
    expect(result.cheapestSingleStore).toBeNull();
    expect(result.shortfallSummary).toEqual([
      { store: 'X', subtotal: 100, minOrderAmount: 200, shortfall: 100 },
    ]);
  });

  it('handles handling charges, conditional coupon min-order/max-cap, loose kirana mode, and incomplete stores', () => {
    const result = optimizeSmartBasket({
      items: [
        { id: 'rice', name: 'Basmati Rice', quantity: 1.5, unit: 'kg' },
        { id: 'tea', name: 'Tea', quantity: 1, unit: 'pack' },
      ],
      quotes: [
        // Local shop loose mode: 1.5 kg @ ₹80/kg = ₹120 exact (not 2 kg = ₹160)
        {
          id: 'q1',
          itemId: 'rice',
          store: 'Local Kirana Store',
          price: 80,
          packQuantity: 1,
          packUnit: 'kg',
          pricingMode: 'loose',
          inStock: true,
        },
        {
          id: 'q2',
          itemId: 'rice',
          store: 'Blinkit',
          price: 100,
          packQuantity: 1,
          packUnit: 'kg',
          inStock: true,
        },
        // Only Blinkit has Tea (Local shop incomplete — must NOT be picked as complete single store!)
        {
          id: 'q3',
          itemId: 'tea',
          store: 'Blinkit',
          price: 200,
          packQuantity: 1,
          packUnit: 'pack',
          inStock: true,
        },
      ],
      storeConfigs: [
        {
          store: 'Blinkit',
          deliveryFee: 25,
          platformFee: 5,
          handlingFee: 10,
          minOrderAmount: 199,
          couponCode: 'SAVE10',
          couponMinOrder: 300,
          couponPercent: 10,
          couponMaxDiscount: 50,
        },
      ],
    });

    expect(result.status).toBe('ok');
    expect(result.incompleteSingleStores).toHaveLength(1);
    expect(result.incompleteSingleStores[0]?.store).toBe('Local shop');
    expect(result.incompleteSingleStores[0]?.missingItemNames).toEqual(['Tea']);

    // Single store Blinkit: Rice 2 packs (200) + Tea (200) = 400 >= 300 -> 10% coupon = 40 off + fees (25+5+10=40) = 400
    expect(result.cheapestSingleStore?.totalPayable).toBe(400);
    // Multi-store: Rice @ Local shop (120) + Tea @ Blinkit (200 + fees 40, no coupon because 200 < 300) = 360
    expect(result.bestStrictMultiStore?.totalPayable).toBe(360);
    expect(result.recommendedBasket?.totalPayable).toBe(360);
  });
});
