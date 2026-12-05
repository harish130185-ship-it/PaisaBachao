import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  Copy,
  Plus,
  Share2,
  ShoppingBasket,
  Square,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import { formatMoney } from '@/lib/format';
import { COMMON_INDIAN_GROCERIES, GROCERY_UNITS } from '@/types/domain';

export const GroceryPage: React.FC = () => {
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
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const [selectedListId, setSelectedListId] = useState<string>(data.shoppingLists[0]?.id || 'list-default');
  const activeList =
    data.shoppingLists.find((l) => l.id === selectedListId) ?? data.shoppingLists[0];

  const [newListName, setNewListName] = useState('');
  const [cloneSourceId, setCloneSourceId] = useState('');

  const [itemName, setItemName] = useState('');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<string>('kg');
  const [brand, setBrand] = useState('');
  const [localPrice, setLocalPrice] = useState('');

  const itemsInList = useMemo(
    () => (activeList ? data.shoppingItems.filter((it) => it.listId === activeList.id) : []),
    [data.shoppingItems, activeList],
  );

  const localTotalCost = itemsInList.reduce((sum, it) => {
    if (it.localShopPrice === null || it.localShopPrice === undefined) return sum;
    return sum + it.localShopPrice * it.quantity;
  }, 0);

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !itemName.trim()) return;
    const numericQty = Math.max(0.01, Number(qty) || 1);
    const parsedLocal = localPrice.trim() ? Math.max(0, Number(localPrice)) : null;

    await addShoppingItem({
      listId: activeList.id,
      name: itemName.trim(),
      quantity: numericQty,
      unit,
      preferredBrand: brand.trim(),
      isCustom: true,
      purchased: false,
      localShopPrice: parsedLocal,
    });

    setItemName('');
    setQty('1');
    setBrand('');
    setLocalPrice('');
    pushToast('Item added to shopping list.', 'success');
  };

  const handleQuickAdd = async (preset: (typeof COMMON_INDIAN_GROCERIES)[number]) => {
    if (!activeList) return;
    await addShoppingItem({
      listId: activeList.id,
      name: preset.name,
      quantity: 1,
      unit: preset.unit,
      preferredBrand: preset.defaultBrand,
      isCustom: false,
      purchased: false,
      localShopPrice: null,
    });
    pushToast(`Added ${preset.name}.`, 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Smart Grocery & Shopping Lists</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Manage multiple Indian ration lists, reuse previous lists, record local kirana prices, and compare baskets.
            </p>
          </div>
          <Link to="/app/compare" className="pb-btn-primary text-xs">
            Compare in Smart Basket
          </Link>
        </div>

        {/* List Selector & Create / Reuse */}
        <div className="pb-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {data.shoppingLists.map((list) => {
              const active = activeList?.id === list.id;
              return (
                <button
                  key={list.id}
                  type="button"
                  onClick={() => setSelectedListId(list.id)}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold ${
                    active
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{list.name}</span>
                  {list.isShared ? <Share2 className="h-3.5 w-3.5" /> : null}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newListName.trim()) return;
              await createShoppingList(newListName.trim(), false, cloneSourceId || undefined);
              setNewListName('');
              setCloneSourceId('');
              pushToast('Shopping list created.', 'success');
            }}
            className="flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800"
          >
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="New list name (e.g. Weekly Sabzi or Diwali Ration)"
              className="pb-input flex-1 min-w-[200px]"
            />
            <select
              value={cloneSourceId}
              onChange={(e) => setCloneSourceId(e.target.value)}
              className="pb-input max-w-[240px]"
            >
              <option value="">Start empty list</option>
              {data.shoppingLists.map((l) => (
                <option key={l.id} value={l.id}>
                  Reuse items from: {l.name}
                </option>
              ))}
            </select>
            <button type="submit" className="pb-btn-secondary">
              <Copy className="h-4 w-4" /> Create / Reuse List
            </button>
          </form>

          {activeList ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={activeList.isShared}
                    onChange={(e) => toggleShoppingListShare(activeList.id, e.target.checked)}
                    disabled={!data.familyGroup}
                    className="h-4 w-4 accent-brand-600"
                  />
                  Share list with Family Group
                  {!data.familyGroup ? ' (create/join a family group first)' : ''}
                </label>
              </div>
              {data.shoppingLists.length > 1 ? (
                <button
                  type="button"
                  onClick={() => deleteShoppingList(activeList.id)}
                  className="text-red-600 hover:underline"
                >
                  Delete this list
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Add Item + Indian Staples Quick Add */}
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleAddItem} className="pb-card p-6 space-y-4 lg:col-span-2">
            <h2 className="text-lg font-bold">Add Product to List</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Product name (e.g. Chakki Fresh Atta)"
                className="pb-input"
              />
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Preferred brand (optional, e.g. Aashirvaad)"
                className="pb-input"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  placeholder="Qty"
                  className="pb-input"
                />
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="pb-input max-w-[120px]"
                >
                  {GROCERY_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="number"
                min={0}
                step="0.01"
                value={localPrice}
                onChange={(e) => setLocalPrice(e.target.value)}
                placeholder="Local shop price ₹ / unit (optional)"
                className="pb-input"
              />
            </div>
            <button type="submit" className="pb-btn-primary">
              <Plus className="h-4 w-4" /> Add to {activeList?.name}
            </button>
          </form>

          <div className="pb-card p-6 space-y-3">
            <h2 className="text-base font-bold">Quick-Add Indian Staples</h2>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_INDIAN_GROCERIES.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => handleQuickAdd(preset)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium hover:border-brand-400 hover:bg-brand-50 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-brand-950"
                >
                  + {preset.name} ({preset.unit})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* List Items Table */}
        <div className="pb-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">
                {activeList?.name} ({itemsInList.length} items)
              </h2>
              <p className="text-xs text-slate-500">
                Purchased: {itemsInList.filter((i) => i.purchased).length} / {itemsInList.length}
              </p>
            </div>
            <div className="rounded-xl bg-brand-50 px-4 py-2 text-sm font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
              Recorded Local Shop Total: {formatMoney(localTotalCost, currency)}
            </div>
          </div>

          {itemsInList.length === 0 ? (
            <EmptyState
              icon={ShoppingBasket}
              title="This shopping list is empty"
              description="Add items above or click any Indian grocery staple to start comparing prices."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                    <th className="py-3 pr-3">Bought</th>
                    <th className="py-3 pr-3">Product</th>
                    <th className="py-3 pr-3">Brand</th>
                    <th className="py-3 pr-3">Qty</th>
                    <th className="py-3 pr-3">Local Shop ₹ / unit</th>
                    <th className="py-3 pr-3">Subtotal</th>
                    <th className="py-3 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {itemsInList.map((it) => {
                    const sub =
                      it.localShopPrice !== null && it.localShopPrice !== undefined
                        ? it.localShopPrice * it.quantity
                        : null;
                    return (
                      <tr key={it.id} className={it.purchased ? 'opacity-60' : ''}>
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => toggleItemPurchased(it.id)}
                            aria-label={`Mark ${it.name} purchased`}
                            className="rounded-lg p-1 text-brand-700 dark:text-brand-300"
                          >
                            {it.purchased ? (
                              <CheckSquare className="h-5 w-5" />
                            ) : (
                              <Square className="h-5 w-5" />
                            )}
                          </button>
                        </td>
                        <td className={`py-3 pr-3 font-medium ${it.purchased ? 'line-through' : ''}`}>
                          {it.name}
                        </td>
                        <td className="py-3 pr-3 text-slate-600 dark:text-slate-400">
                          {it.preferredBrand || 'Any'}
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          {it.quantity} {it.unit}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              defaultValue={it.localShopPrice ?? ''}
                              placeholder="Enter ₹"
                              onBlur={async (e) => {
                                const raw = e.target.value.trim();
                                const val = raw ? Math.max(0, Number(raw)) : null;
                                await updateItemLocalPrice(it.id, val);
                                if (val !== null) {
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
                              className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                            />
                          </div>
                        </td>
                        <td className="py-3 pr-3 font-semibold">
                          {sub !== null ? formatMoney(sub, currency) : '—'}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => deleteShoppingItem(it.id)}
                            aria-label={`Delete ${it.name}`}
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
