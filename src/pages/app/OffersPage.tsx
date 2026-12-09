import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Percent, Plus, Tag, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import { apiFetch } from '@/lib/api';
import { safeExternalUrl, todayIso } from '@/lib/format';
import type { OfferCategory, OfferEntry } from '@/types/domain';

const OFFER_CATEGORIES: OfferCategory[] = [
  'Shopping',
  'Grocery',
  'Recharge',
  'Bank',
  'Coupon',
  'Gift Card',
];

export const OffersPage: React.FC = () => {
  const { data, addOffer, deleteOffer, pushToast } = useData();
  const today = todayIso();

  const [publicOffers, setPublicOffers] = useState<OfferEntry[]>([]);
  const [catFilter, setCatFilter] = useState<'ALL' | OfferCategory>('ALL');
  const [showExpired, setShowExpired] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<OfferCategory>('Grocery');
  const [merchant, setMerchant] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [terms, setTerms] = useState('');
  const [isSponsored, setIsSponsored] = useState(false);

  useEffect(() => {
    apiFetch<{ offers: OfferEntry[] }>('/api/offers/public')
      .then((res) => setPublicOffers(res.offers ?? []))
      .catch(() => {
        // Offline fallback
      });
  }, []);

  const visibleOffers = useMemo(() => {
    const userOwned = data.offers.map((o) => ({ ...o, isUserOwned: true }));
    const pub = publicOffers.map((o) => ({ ...o, isUserOwned: false }));
    return [...userOwned, ...pub].filter((offer) => {
      if (catFilter !== 'ALL' && offer.category !== catFilter) return false;
      const expired = Boolean(offer.expiryDate && offer.expiryDate < today);
      if (!showExpired && expired) return false;
      return true;
    });
  }, [data.offers, publicOffers, catFilter, showExpired, today]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !merchant.trim()) return;
    const res = await addOffer({
      title: title.trim(),
      category,
      merchant: merchant.trim(),
      couponCode: couponCode.trim() || null,
      description: '',
      terms: terms.trim(),
      sourceUrl: sourceUrl.trim(),
      expiryDate: expiryDate || null,
      isSponsored,
    });
    if (!res.ok) return;
    setTitle('');
    setMerchant('');
    setCouponCode('');
    setSourceUrl('');
    setExpiryDate('');
    setTerms('');
    setIsSponsored(false);
    pushToast('Offer saved.', 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Offers, Bank Deals & Coupons</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Expired offers are hidden automatically. Sponsored entries are always labeled separately from standard recommendations.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={showExpired}
              onChange={(e) => setShowExpired(e.target.checked)}
              className="h-4 w-4 accent-brand-600"
            />
            Show expired offers for cleanup
          </label>
        </div>

        {/* Save Offer Form */}
        <form onSubmit={handleAdd} className="pb-card p-6 space-y-4">
          <h2 className="text-lg font-bold">Save Offer or Coupon</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Offer title (e.g. 10% Instant Bank Discount)"
              className="pb-input"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as OfferCategory)}
              className="pb-input"
            >
              {OFFER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Merchant / Bank (e.g. BigBasket, HDFC)"
              className="pb-input"
            />
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Coupon code (optional)"
              className="pb-input"
            />
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="Official source URL (https://...)"
              className="pb-input"
            />
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              aria-label="Expiry date"
              className="pb-input"
            />
            <input
              type="text"
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              placeholder="Terms & conditions (min spend, card type...)"
              className="pb-input sm:col-span-2"
            />
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={isSponsored}
                onChange={(e) => setIsSponsored(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              Mark as Sponsored Offer
            </label>
          </div>
          <button type="submit" className="pb-btn-primary">
            <Plus className="h-4 w-4" /> Save Offer
          </button>
        </form>

        {/* Category Filter */}
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', ...OFFER_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCatFilter(c)}
              className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold ${
                catFilter === c
                  ? 'bg-brand-600 text-white'
                  : 'border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {visibleOffers.length === 0 ? (
          <EmptyState
            icon={Percent}
            title="No active offers in this category"
            description="Save verified merchant or bank offers above to track expiry dates and terms."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {visibleOffers.map((offer) => {
              const safeUrl = safeExternalUrl(offer.sourceUrl);
              const expired = Boolean(offer.expiryDate && offer.expiryDate < today);
              return (
                <div key={offer.id} className="pb-card flex flex-col justify-between p-5 space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-lg bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
                        {offer.category}
                      </span>
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase ${
                          offer.isSponsored
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {offer.isSponsored ? 'Sponsored' : 'Recommended'}
                      </span>
                    </div>

                    <h3 className="font-bold text-base">{offer.title}</h3>
                    <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Merchant: {offer.merchant}
                    </div>

                    {offer.couponCode ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-brand-400 bg-brand-50/50 px-2.5 py-1 font-mono text-xs font-bold text-brand-800 dark:text-brand-200">
                        <Tag className="h-3.5 w-3.5" /> {offer.couponCode}
                      </div>
                    ) : null}

                    {offer.description ? (
                      <p className="text-xs text-slate-600 dark:text-slate-400">{offer.description}</p>
                    ) : null}

                    {offer.terms ? (
                      <p className="text-[11px] text-slate-500">T&C: {offer.terms}</p>
                    ) : null}
                  </div>

                  <div className="border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 space-y-2">
                    <div className="flex justify-between">
                      <span>Verified: {offer.lastVerifiedDate}</span>
                      <span className={expired ? 'font-bold text-red-600' : ''}>
                        {offer.expiryDate ? `Expires: ${offer.expiryDate}` : 'Ongoing / Check site'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
                        >
                          Source Link <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : (
                        <span>No source link</span>
                      )}
                      {offer.isUserOwned ? (
                        <button
                          type="button"
                          onClick={() => deleteOffer(offer.id)}
                          aria-label={`Delete ${offer.title}`}
                          className="text-red-500 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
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
