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
});
