import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BellOff,
  BellRing,
  ExternalLink,
  Heart,
  Info,
  Plus,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useData } from '@/context/DataContext';
import { formatMoney, safeExternalUrl } from '@/lib/format';

const COPY = {
  en: {
    back: 'Back to Home',
    title: 'Wishlist & Price Drop Alerts',
    subtitle:
      'Track target prices, maintain verified price history, and pause or configure alert preferences.',
    noticeTitle: 'Transparent price tracking:',
    noticeBody:
      'Scheduled background price-check jobs only run when an authorized live retailer API (such as Amazon Creators API) is configured on the backend. PaisaBachao never fakes automated alerts — update an observed price anytime below to log verified history and trigger target-reached indicators.',
    addTitle: 'Watch a Product',
    namePh: 'Product name (e.g. Mixer Grinder 750W)',
    storePh: 'Store (e.g. Amazon, Flipkart)',
    urlPh: 'Official product URL (optional)',
    targetPh: 'Target price ₹',
    currentPh: 'Current verified price ₹',
    inAppOpt: 'Alert: In-App',
    emailOpt: 'Alert: Email (when API active)',
    bothOpt: 'Alert: In-App + Email',
    addBtn: 'Add to Wishlist',
    addedToast: 'Added to wishlist with target price.',
    updatedToast: 'Price history updated.',
    emptyTitle: 'Your wishlist is empty',
    emptyDesc:
      'Add items you plan to buy later along with your target price to avoid impulse overspending.',
    anyStore: 'Any store',
    paused: 'Paused',
    reached: 'Target Reached!',
    waiting: 'Waiting',
    targetLabel: 'Target Price',
    observedLabel: 'Latest Observed',
    historyLabel: 'Verified Price History',
    productLink: 'Product Link',
    sourceLabel: 'Source',
    resume: 'Resume',
    pause: 'Pause',
  },
  hi: {
    back: 'होम पर वापस जाएं',
    title: 'विशलिस्ट और दाम अलर्ट',
    subtitle: 'सही दाम का इंतज़ार करें, कीमत का इतिहास रखें और फालतू खरीदारी से बचें।',
    noticeTitle: 'पारदर्शी दाम ट्रैकिंग:',
    noticeBody:
      'ऑटोमैटिक प्राइस चेक केवल तभी चलता है जब रिटेलर का अधिकृत API जुड़ा हो। PaisaBachao कभी नकली अलर्ट नहीं दिखाता — आप जब चाहें देखी गई कीमत नीचे अपडेट करके सही इतिहास दर्ज कर सकते हैं।',
    addTitle: 'नया सामान जोड़ें',
    namePh: 'सामान का नाम (जैसे Mixer Grinder 750W)',
    storePh: 'स्टोर (जैसे Amazon, Flipkart)',
    urlPh: 'आधिकारिक लिंक (वैकल्पिक)',
    targetPh: 'पसंदीदा दाम ₹',
    currentPh: 'अभी का सही दाम ₹',
    inAppOpt: 'अलर्ट: ऐप के अंदर',
    emailOpt: 'अलर्ट: ईमेल (API सक्रिय होने पर)',
    bothOpt: 'अलर्ट: ऐप + ईमेल',
    addBtn: 'विशलिस्ट में जोड़ें',
    addedToast: 'पसंदीदा दाम के साथ विशलिस्ट में जुड़ गया।',
    updatedToast: 'दाम का इतिहास अपडेट हो गया।',
    emptyTitle: 'आपकी विशलिस्ट अभी खाली है',
    emptyDesc: 'जो सामान बाद में खरीदना हो उसका लक्ष्य दाम यहां जोड़ें ताकि जल्दबाज़ी में ज़्यादा खर्च न हो।',
    anyStore: 'कोई भी स्टोर',
    paused: 'रोका गया',
    reached: 'दाम लक्ष्य तक पहुंचा!',
    waiting: 'प्रतीक्षा में',
    targetLabel: 'लक्ष्य दाम',
    observedLabel: 'ताज़ा देखा गया दाम',
    historyLabel: 'सत्यापित दाम इतिहास',
    productLink: 'प्रोडक्ट लिंक',
    sourceLabel: 'स्रोत',
    resume: 'फिर शुरू करें',
    pause: 'रोकें',
  },
  hg: {
    back: 'Home par wapas jaayein',
    title: 'Wishlist aur Price Drop Alerts',
    subtitle: 'Target price track karein, price history rakhein aur impulse shopping se bachein.',
    noticeTitle: 'Transparent price tracking:',
    noticeBody:
      'Automatic background price checks tabhi chalte hain jab authorized retailer API backend par active ho. PaisaBachao kabhi fake alerts nahi dikhata — niche observed price update karke verified history save karein.',
    addTitle: 'Product Watch List Mein Jodein',
    namePh: 'Product naam (jaise Mixer Grinder 750W)',
    storePh: 'Store (jaise Amazon, Flipkart)',
    urlPh: 'Official URL (optional)',
    targetPh: 'Target price ₹',
    currentPh: 'Current verified price ₹',
    inAppOpt: 'Alert: In-App',
    emailOpt: 'Alert: Email (jab API active ho)',
    bothOpt: 'Alert: In-App + Email',
    addBtn: 'Wishlist Mein Jodein',
    addedToast: 'Target price ke saath wishlist mein add ho gaya.',
    updatedToast: 'Price history update ho gayi.',
    emptyTitle: 'Aapki wishlist abhi khali hai',
    emptyDesc: 'Baad mein lene wale items aur unka target price yahan add karein.',
    anyStore: 'Koi bhi store',
    paused: 'Paused',
    reached: 'Target Reached!',
    waiting: 'Waiting',
    targetLabel: 'Target Price',
    observedLabel: 'Latest Observed',
    historyLabel: 'Verified Price History',
    productLink: 'Product Link',
    sourceLabel: 'Source',
    resume: 'Resume',
    pause: 'Pause',
  },
} as const;

export const WishlistPage: React.FC = () => {
  const {
    data,
    addWishlistItem,
    updateWishlistPrice,
    toggleWishlistPause,
    deleteWishlistItem,
    pushToast,
  } = useData();

  const lang = data.profile.preferredLanguage;
  const copy = lang === 'gu' ? COPY.en : COPY[lang];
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
    pushToast(copy.addedToast, 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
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

        {/* Honest Capability Notice */}
        <div className="pb-card flex items-start gap-3 border-brand-200 bg-brand-50/60 p-4 text-sm text-brand-950 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-100">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
          <div>
            <strong>{copy.noticeTitle}</strong> {copy.noticeBody}
          </div>
        </div>

        {/* Add Wishlist Form */}
        <form onSubmit={handleAdd} className="pb-card space-y-4 p-5 sm:p-6">
          <h2 className="pb-section-title">{copy.addTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={copy.namePh}
              className="pb-input"
            />
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder={copy.storePh}
              className="pb-input"
            />
            <input
              type="url"
              value={productUrl}
              onChange={(e) => setProductUrl(e.target.value)}
              placeholder={copy.urlPh}
              className="pb-input"
            />
            <input
              type="number"
              required
              min={0}
              step="0.01"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder={copy.targetPh}
              className="pb-input"
            />
            <input
              type="number"
              required
              min={0}
              step="0.01"
              value={currentPrice}
              onChange={(e) => setCurrentPrice(e.target.value)}
              placeholder={copy.currentPh}
              className="pb-input"
            />
            <select
              value={notifyChannel}
              onChange={(e) => setNotifyChannel(e.target.value as 'in_app' | 'email' | 'both')}
              aria-label="Notification Channel"
              className="pb-input"
            >
              <option value="in_app">{copy.inAppOpt}</option>
              <option value="email">{copy.emailOpt}</option>
              <option value="both">{copy.bothOpt}</option>
            </select>
          </div>
          <button type="submit" className="pb-btn-primary">
            <Plus className="h-5 w-5" /> {copy.addBtn}
          </button>
        </form>

        {/* Wishlist Items */}
        {data.wishlist.length === 0 ? (
          <EmptyState icon={Heart} title={copy.emptyTitle} description={copy.emptyDesc} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.wishlist.map((item) => {
              const reached = item.currentPrice <= item.targetPrice;
              const safeUrl = safeExternalUrl(item.productUrl);

              return (
                <div key={item.id} className="pb-card space-y-4 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold">{item.name}</h3>
                      <div className="text-xs text-[var(--pb-text-muted)]">
                        {item.storeName || copy.anyStore} • Alert: {item.notifyChannel}
                      </div>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        item.isPaused
                          ? 'bg-black/10 text-[var(--pb-text-muted)] dark:bg-white/10'
                          : reached
                            ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'
                            : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                      }`}
                    >
                      {item.isPaused ? copy.paused : reached ? copy.reached : copy.waiting}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--pb-border)] p-3 text-sm">
                    <div>
                      <div className="text-xs text-[var(--pb-text-muted)]">{copy.targetLabel}</div>
                      <div className="mt-1 text-base font-bold">
                        {formatMoney(item.targetPrice, currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--pb-text-muted)]">
                        {copy.observedLabel}
                      </div>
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
                              pushToast(copy.updatedToast, 'success');
                            }
                          }
                        }}
                        aria-label={`Update observed price for ${item.name}`}
                        className="pb-input mt-1 min-h-[44px] w-full max-w-[140px] py-1.5 text-sm font-bold"
                      />
                    </div>
                  </div>

                  {/* Verified Price History */}
                  <div className="space-y-1.5 text-xs">
                    <div className="font-semibold text-[var(--pb-text-muted)]">
                      {copy.historyLabel}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.priceHistory.slice(-5).map((pt, i) => (
                        <span
                          key={i}
                          className="rounded-lg border border-[var(--pb-border)] px-2.5 py-1"
                        >
                          {pt.date}: <strong>{formatMoney(pt.price, currency)}</strong>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pb-border)] pt-3 text-xs">
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[48px] items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300"
                      >
                        {copy.productLink} <ExternalLink className="h-4 w-4" />
                      </a>
                    ) : (
                      <span className="text-[var(--pb-text-muted)]">
                        {copy.sourceLabel}: {item.dataSource}
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleWishlistPause(item.id)}
                        className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-[var(--pb-border)] px-3.5 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        {item.isPaused ? (
                          <>
                            <BellRing className="h-4 w-4" /> {copy.resume}
                          </>
                        ) : (
                          <>
                            <BellOff className="h-4 w-4" /> {copy.pause}
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteWishlistItem(item.id)}
                        aria-label={`Delete ${item.name}`}
                        className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl text-[#C2413B] hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-5 w-5" />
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
