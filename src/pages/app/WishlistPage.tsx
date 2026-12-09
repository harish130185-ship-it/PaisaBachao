import React, { useState } from 'react';
import { BellOff, BellRing, ExternalLink, Heart, Info, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import { formatMoney, safeExternalUrl } from '@/lib/format';

export const WishlistPage: React.FC = () => {
  const {
    data,
    addWishlistItem,
    updateWishlistPrice,
    toggleWishlistPause,
    deleteWishlistItem,
    pushToast,
  } = useData();

  const currency = data.profile.currency;

  const [name, setName] = useState('');
  const [storeName, setStoreName] = useState('Amazon');
  const [productUrl, setProductUrl] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [currentPrice, setCurrentPrice] = useState('');
  const [notifyChannel, setNotifyChannel] = useState<'in_app' | 'email' | 'both'>('in_app');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetPrice);
    const current = Number(currentPrice);
    if (!name.trim() || !Number.isFinite(target) || !Number.isFinite(current)) return;

    const res = await addWishlistItem({
      name: name.trim(),
      storeName: storeName.trim(),
      productUrl: productUrl.trim() || undefined,
      targetPrice: Math.max(0, target),
      currentPrice: Math.max(0, current),
      notifyChannel,
      isPaused: false,
      dataSource: 'Manual price check',
    });

    if (!res.ok) return;
    setName('');
    setProductUrl('');
    setTargetPrice('');
    setCurrentPrice('');
    pushToast('Added to wishlist with target price.', 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Wishlist & Price Drop Alerts</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Track target prices, maintain verified price history, and pause or configure alert preferences.
          </p>
        </div>

        {/* Honest Capability Notice */}
        <div className="pb-card flex items-start gap-3 border-brand-200 bg-brand-50/50 p-4 text-xs text-brand-950 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          <div>
            <strong>Transparent price tracking:</strong> Scheduled background price-check jobs only run when an authorized live retailer API (such as Amazon Creators API) is configured on the backend. PaisaBachao never fakes automated alerts — update an observed price anytime below to log verified history and trigger target-reached indicators.
          </div>
        </div>

        {/* Add Wishlist Form */}
        <form onSubmit={handleAdd} className="pb-card p-6 space-y-4">
          <h2 className="text-lg font-bold">Watch a Product</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Product name (e.g. Mixer Grinder 750W)"
              className="pb-input"
            />
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="Store (e.g. Amazon, Flipkart)"
              className="pb-input"
            />
            <input
              type="url"
              value={productUrl}
              onChange={(e) => setProductUrl(e.target.value)}
              placeholder="Official product URL (optional)"
              className="pb-input"
            />
            <input
              type="number"
              required
              min={0}
              step="0.01"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder="Target price ₹"
              className="pb-input"
            />
            <input
              type="number"
              required
              min={0}
              step="0.01"
              value={currentPrice}
              onChange={(e) => setCurrentPrice(e.target.value)}
              placeholder="Current verified price ₹"
              className="pb-input"
            />
            <select
              value={notifyChannel}
              onChange={(e) => setNotifyChannel(e.target.value as 'in_app' | 'email' | 'both')}
              className="pb-input"
            >
              <option value="in_app">Alert: In-App</option>
              <option value="email">Alert: Email (when API active)</option>
              <option value="both">Alert: In-App + Email</option>
            </select>
          </div>
          <button type="submit" className="pb-btn-primary">
            <Plus className="h-4 w-4" /> Add to Wishlist
          </button>
        </form>

        {/* Wishlist Items */}
        {data.wishlist.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Your wishlist is empty"
            description="Add items you plan to buy later along with your target price to avoid impulse overspending."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.wishlist.map((item) => {
              const reached = item.currentPrice <= item.targetPrice;
              const safeUrl = safeExternalUrl(item.productUrl);

              return (
                <div key={item.id} className="pb-card p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-base">{item.name}</h3>
                      <div className="text-xs text-slate-500">
                        {item.storeName || 'Any store'} • Alert: {item.notifyChannel}
                      </div>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        item.isPaused
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : reached
                            ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'
                            : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                      }`}
                    >
                      {item.isPaused ? 'Paused' : reached ? 'Target Reached!' : 'Waiting'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-950">
                    <div>
                      <div className="text-xs text-slate-500">Target Price</div>
                      <div className="font-bold">{formatMoney(item.targetPrice, currency)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Latest Observed</div>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        defaultValue={item.currentPrice}
                        onBlur={async (e) => {
                          const val = Number(e.target.value);
                          if (Number.isFinite(val) && val >= 0 && val !== item.currentPrice) {
                            const r = await updateWishlistPrice(item.id, val);
                            if (r.ok) {
                              pushToast('Price history updated.', 'success');
                            }
                          }
                        }}
                        aria-label={`Update observed price for ${item.name}`}
                        className="mt-0.5 w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  </div>

                  {/* Verified Price History */}
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-slate-500">Verified Price History</div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.priceHistory.slice(-5).map((pt, i) => (
                        <span
                          key={i}
                          className="rounded-lg border border-slate-200 px-2 py-1 dark:border-slate-800"
                        >
                          {pt.date}: <strong>{formatMoney(pt.price, currency)}</strong>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
                      >
                        Product Link <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="text-slate-400">Source: {item.dataSource}</span>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleWishlistPause(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        {item.isPaused ? (
                          <>
                            <BellRing className="h-3.5 w-3.5" /> Resume
                          </>
                        ) : (
                          <>
                            <BellOff className="h-3.5 w-3.5" /> Pause
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteWishlistItem(item.id)}
                        aria-label={`Delete ${item.name}`}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
};
