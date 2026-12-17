import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Percent, Plus, Tag, Trash2 } from 'lucide-react';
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

const COPY = {
  en: {
    back: 'Back to Home',
    title: 'Offers, Bank Deals & Coupons',
    subtitle:
      'Expired offers are hidden automatically. Sponsored entries are always labeled separately from standard recommendations.',
    showExpired: 'Show expired offers for cleanup',
    addTitle: 'Save Offer or Coupon',
    titlePh: 'Offer title (e.g. 10% Instant Bank Discount)',
    merchantPh: 'Merchant / Bank (e.g. BigBasket, HDFC)',
    couponPh: 'Coupon code (optional)',
    urlPh: 'Official source URL (https://...)',
    termsPh: 'Terms & conditions (min spend, card type...)',
    sponsoredCheck: 'Mark as Sponsored Offer',
    saveBtn: 'Save Offer',
    savedToast: 'Offer saved.',
    all: 'ALL',
    emptyTitle: 'No active offers in this category',
    emptyDesc: 'Save verified merchant or bank offers above to track expiry dates and terms.',
    merchant: 'Merchant',
    sponsored: 'Sponsored',
    recommended: 'Recommended',
    termsLabel: 'T&C',
    verified: 'Verified',
    expires: 'Expires',
    ongoing: 'Ongoing / Check site',
    sourceLink: 'Source Link',
    noSource: 'No source link',
  },
  hi: {
    back: 'होम पर वापस जाएं',
    title: 'ऑफर्स, बैंक डील्स और कूपन',
    subtitle:
      'एक्सपायर हो चुके ऑफर्स अपने आप छुप जाते हैं। स्पॉन्सर्ड ऑफर्स को अलग से दिखाया जाता है।',
    showExpired: 'पुराने/एक्सपायर ऑफर्स भी दिखाएं',
    addTitle: 'नया ऑफर या कूपन सेव करें',
    titlePh: 'ऑफर का नाम (जैसे 10% बैंक डिस्काउंट)',
    merchantPh: 'स्टोर या बैंक (जैसे BigBasket, HDFC)',
    couponPh: 'कूपन कोड (वैकल्पिक)',
    urlPh: 'आधिकारिक लिंक (https://...)',
    termsPh: 'शर्तें (न्यूनतम खर्च, कार्ड आदि)',
    sponsoredCheck: 'स्पॉन्सर्ड ऑफर के रूप में चिह्नित करें',
    saveBtn: 'ऑफर सेव करें',
    savedToast: 'ऑफर सेव हो गया।',
    all: 'सभी',
    emptyTitle: 'इस श्रेणी में कोई सक्रिय ऑफर नहीं है',
    emptyDesc: 'तारीख और शर्तें ट्रैक करने के लिए ऊपर अपना ऑफर जोड़ें।',
    merchant: 'स्टोर/बैंक',
    sponsored: 'स्पॉन्सर्ड',
    recommended: 'सुझावित',
    termsLabel: 'शर्तें',
    verified: 'सत्यापित',
    expires: 'समाप्ति',
    ongoing: 'जारी / साइट जांचें',
    sourceLink: 'आधिकारिक लिंक',
    noSource: 'लिंक उपलब्ध नहीं',
  },
  hg: {
    back: 'Home par wapas jaayein',
    title: 'Offers, Bank Deals aur Coupons',
    subtitle:
      'Expired offers automatically chhup jaate hain. Sponsored deals ko alag label mein dikhaya jata hai.',
    showExpired: 'Expired offers bhi dikhayein',
    addTitle: 'Offer ya Coupon Save Karein',
    titlePh: 'Offer title (jaise 10% Bank Discount)',
    merchantPh: 'Store / Bank (jaise BigBasket, HDFC)',
    couponPh: 'Coupon code (optional)',
    urlPh: 'Official URL (https://...)',
    termsPh: 'Terms & conditions (min spend, card...)',
    sponsoredCheck: 'Sponsored Offer mark karein',
    saveBtn: 'Offer Save Karein',
    savedToast: 'Offer save ho gaya.',
    all: 'ALL',
    emptyTitle: 'Is category mein koi active offer nahi hai',
    emptyDesc: 'Expiry aur terms track karne ke liye upar verified offer save karein.',
    merchant: 'Merchant',
    sponsored: 'Sponsored',
    recommended: 'Recommended',
    termsLabel: 'T&C',
    verified: 'Verified',
    expires: 'Expires',
    ongoing: 'Ongoing / Site check karein',
    sourceLink: 'Official Link',
    noSource: 'Link nahi hai',
  },
} as const;

export const OffersPage: React.FC = () => {
  const { data, addOffer, deleteOffer, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const copy = lang === 'gu' ? COPY.en : COPY[lang];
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
    pushToast(copy.savedToast, 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              to="/app"
              className="mb-2 inline-flex min-h-[48px] items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline dark:text-brand-300"
            >
              <ArrowLeft className="h-4 w-4" /> {copy.back}
            </Link>
            <h1 className="pb-screen-title">{copy.title}</h1>
            <p className="mt-1 text-sm text-[var(--pb-text-muted)]">{copy.subtitle}</p>
          </div>
          <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-4 text-sm font-medium">
            <input
              type="checkbox"
              checked={showExpired}
              onChange={(e) => setShowExpired(e.target.checked)}
              className="h-5 w-5 accent-brand-600"
            />
            {copy.showExpired}
          </label>
        </div>

        {/* Save Offer Form */}
        <form onSubmit={handleAdd} className="pb-card space-y-4 p-5 sm:p-6">
          <h2 className="pb-section-title">{copy.addTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={copy.titlePh}
              className="pb-input"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as OfferCategory)}
              aria-label="Offer Category"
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
              placeholder={copy.merchantPh}
              className="pb-input"
            />
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder={copy.couponPh}
              className="pb-input"
            />
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder={copy.urlPh}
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
              placeholder={copy.termsPh}
              className="pb-input sm:col-span-2"
            />
            <label className="flex min-h-[48px] cursor-pointer items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={isSponsored}
                onChange={(e) => setIsSponsored(e.target.checked)}
                className="h-5 w-5 accent-brand-600"
              />
              {copy.sponsoredCheck}
            </label>
          </div>
          <button type="submit" className="pb-btn-primary">
            <Plus className="h-5 w-5" /> {copy.saveBtn}
          </button>
        </form>

        {/* Category Filter */}
        <div className="flex flex-wrap gap-2">
          {(['ALL', ...OFFER_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCatFilter(c)}
              className={`min-h-[48px] rounded-xl px-4 text-sm font-semibold transition ${
                catFilter === c
                  ? 'bg-brand-600 text-white'
                  : 'border border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {c === 'ALL' ? copy.all : c}
            </button>
          ))}
        </div>

        {visibleOffers.length === 0 ? (
          <EmptyState icon={Percent} title={copy.emptyTitle} description={copy.emptyDesc} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {visibleOffers.map((offer) => {
              const safeUrl = safeExternalUrl(offer.sourceUrl);
              const expired = Boolean(offer.expiryDate && offer.expiryDate < today);
              return (
                <div key={offer.id} className="pb-card flex flex-col justify-between space-y-3 p-5">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-lg bg-brand-100 px-2.5 py-1 text-xs font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
                        {offer.category}
                      </span>
                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold uppercase ${
                          offer.isSponsored
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                            : 'bg-black/5 text-[var(--pb-text-muted)] dark:bg-white/10'
                        }`}
                      >
                        {offer.isSponsored ? copy.sponsored : copy.recommended}
                      </span>
                    </div>

                    <h3 className="text-base font-bold">{offer.title}</h3>
                    <div className="text-sm font-medium text-[var(--pb-text-muted)]">
                      {copy.merchant}: {offer.merchant}
                    </div>

                    {offer.couponCode ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-brand-500 bg-brand-50/70 px-3 py-1 font-mono text-sm font-bold text-brand-800 dark:bg-brand-950/60 dark:text-brand-200">
                        <Tag className="h-4 w-4" /> {offer.couponCode}
                      </div>
                    ) : null}

                    {offer.description ? (
                      <p className="text-sm text-[var(--pb-text-muted)]">{offer.description}</p>
                    ) : null}

                    {offer.terms ? (
                      <p className="text-xs text-[var(--pb-text-muted)]">
                        {copy.termsLabel}: {offer.terms}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-2 border-t border-[var(--pb-border)] pt-3 text-xs text-[var(--pb-text-muted)]">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span>
                        {copy.verified}: {offer.lastVerifiedDate}
                      </span>
                      <span className={expired ? 'font-bold text-[#C2413B]' : ''}>
                        {offer.expiryDate ? `${copy.expires}: ${offer.expiryDate}` : copy.ongoing}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[48px] items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300"
                        >
                          {copy.sourceLink} <ExternalLink className="h-4 w-4" />
                        </a>
                      ) : (
                        <span>{copy.noSource}</span>
                      )}
                      {offer.isUserOwned ? (
                        <button
                          type="button"
                          onClick={() => deleteOffer(offer.id)}
                          aria-label={`Delete ${offer.title}`}
                          className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl text-[#C2413B] hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-5 w-5" />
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
