import { describe, expect, it } from 'vitest';
import {
  migrateV1ObjectToV2,
  runSafeBrowserV1Migration,
  V1_BACKUP_KEY,
  V1_MIGRATED_FLAG,
  V1_STORAGE_KEY,
} from '@/lib/migrationV1';

describe('PaisaBachao V1 to V2 migration', () => {
  it('safely converts V1 LocalStorage schema to V2 structure', () => {
    const v2 = migrateV1ObjectToV2({
      budget: 42000,
      lang: 'hi',
      family: ['Me', 'Maa', 'Papa'],
      expenses: [
        { name: 'Ration', amount: 1850, category: 'Grocery', member: 'Maa', date: '2026-12-01' },
      ],
      items: [{ id: 'item-1', name: 'Atta 5kg', qty: 2 }],
      quotes: [{ item: 'item-1', store: 'BigBasket', price: 240, date: '2026-12-02' }],
      fees: { BigBasket: 30 },
      plans: [{ operator: 'Jio', price: 299, days: 28, data: '1.5GB/day' }],
      offers: [{ name: 'HDFC 10%', url: 'https://example.com', expiry: '2026-12-31' }],
      watch: [{ name: 'Mixer', target: 2500, price: 2900 }],
    });

    expect(v2.profile.monthlyBudget).toBe(42000);
    expect(v2.profile.preferredLanguage).toBe('hi');
    expect(v2.localFamilyLabels).toEqual(['Me', 'Maa', 'Papa']);
    expect(v2.expenses[0]?.description).toBe('Ration');
    expect(v2.shoppingItems[0]?.quantity).toBe(2);
    expect(v2.priceQuotes[0]?.itemId).toBe('item-1');
    expect(v2.storeConfigs.find((c) => c.store === 'BigBasket')?.deliveryFee).toBe(30);
    expect(v2.rechargePlans[0]?.operator).toBe('Jio');
    expect(v2.offers[0]?.title).toBe('HDFC 10%');
    expect(v2.wishlist[0]?.targetPrice).toBe(2500);
  });

  it('preserves immutable V1 backup key during browser migration', () => {
    const store = new Map<string, string>();
    const rawV1 = JSON.stringify({ budget: 30000, expenses: [], items: [] });
    store.set(V1_STORAGE_KEY, rawV1);

    const mockStorage = {
      length: 1,
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    } as Storage;

    const migrated = runSafeBrowserV1Migration(mockStorage);
    expect(migrated?.profile.monthlyBudget).toBe(30000);
    expect(store.get(V1_BACKUP_KEY)).toBe(rawV1);
    expect(store.get(V1_MIGRATED_FLAG)).toBeTruthy();
  });
});
