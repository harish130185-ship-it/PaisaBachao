import React from 'react';
import { Link } from 'react-router-dom';
import { Camera, Eye, HelpCircle, PlusCircle, Scale, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { t } from '@/lib/i18n';

export const HelpPage: React.FC = () => {
  const { brand } = useBranding();
  const { data } = useData();
  const lang = data.profile.preferredLanguage;

  const guides = [
    {
      icon: PlusCircle,
      title:
        lang === 'hi'
          ? '5 सेकंड में खर्च जोड़ें'
          : lang === 'hg'
            ? '5 second mein kharcha kaise jodein'
            : 'Add an expense in 5 seconds',
      desc:
        lang === 'hi'
          ? 'नीचे बीच वाले + बटन को दबाएं, राशि डालें, श्रेणी चुनें और सेव करें। आप बोलकर या लिखकर भी जोड़ सकते हैं।'
          : lang === 'hg'
            ? 'Neeche beech wala + button dabayein, amount daalein, category chunein aur Save karein. Type ya bolkar bhi add kar sakte hain.'
            : 'Tap the central + button, type your amount or tap a quick chip, select a category, and tap Save.',
    },
    {
      icon: Scale,
      title:
        lang === 'hi'
          ? 'स्मार्ट बास्केट कैसे बचत करता है'
          : lang === 'hg'
            ? 'Smart Basket sahi bill kaise batata hai'
            : 'How Smart Basket compares stores',
      desc:
        lang === 'hi'
          ? 'यह डिलीवरी चार्ज, हैंडलिंग फीस, कूपन और मिनिमम ऑर्डर मिलाकर असली फाइनल बिल बताता है।'
          : lang === 'hg'
            ? 'Smart Basket delivery fee, platform fee, handling fee, coupon aur minimum order jodkar sabse sasta valid bill dikhata hai.'
            : 'It adds delivery fees, handling charges, coupons, and minimum order rules so you never get tricked by hidden fees.',
    },
    {
      icon: Camera,
      title:
        lang === 'hi'
          ? 'बिल स्कैनर और गोपनीयता'
          : lang === 'hg'
            ? 'Bill Scanner aur aapki privacy'
            : 'Bill Scanner & Privacy',
      desc:
        lang === 'hi'
          ? 'बिल स्कैन आपके फोन के ब्राउज़र में ही होता है। आपकी अनुमति के बिना कोई फोटो अपलोड नहीं होती।'
          : lang === 'hg'
            ? 'Bill scanning aapke phone ke browser mein hi hoti hai. Aapki marzi ke bina koi bill photo server par nahi jaati.'
            : 'OCR runs locally inside your browser. Receipt photos stay on your device unless you explicitly opt in to save them.',
    },
    {
      icon: Eye,
      title:
        lang === 'hi'
          ? 'आसान मोड (बड़े अक्षर और सरल स्क्रीन)'
          : lang === 'hg'
            ? 'Easy Mode (Bade buttons aur simple screen)'
            : 'Easy Mode for senior citizens & beginners',
      desc:
        lang === 'hi'
          ? 'ऊपर "आसान मोड" बटन से बड़े बटन, बड़ा टेक्स्ट और सरल विकल्प चालू करें।'
          : lang === 'hg'
            ? 'Upar wale Easy Mode button se bade buttons, bada text aur seedhe options chalu kar sakte hain.'
            : 'Toggle Easy Mode from the header or Settings for larger text, higher contrast, and fewer on-screen choices.',
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5 max-w-3xl">
        <div>
          <h1 className="pb-heading-screen flex items-center gap-2">
            <HelpCircle className="h-6 w-6 text-[var(--pb-primary-text)]" />
            {t(lang, 'helpSupport')}
          </h1>
          <p className="text-sm text-[var(--pb-text-secondary)]">
            Simple step-by-step help for using {brand.appName} safely.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {guides.map((g) => {
            const Icon = g.icon;
            return (
              <div key={g.title} className="pb-card p-5 space-y-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]">
                  <Icon className="h-5 w-5" />
                </span>
                <h2 className="text-base font-bold">{g.title}</h2>
                <p className="text-sm text-[var(--pb-text-secondary)]">{g.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="pb-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-base font-bold">
            <ShieldCheck className="h-5 w-5 text-[var(--pb-primary-text)]" />
            Need more help or want to contact support?
          </div>
          {brand.supportEmail || brand.supportPhone || brand.websiteUrl ? (
            <div className="space-y-1 text-xs text-[var(--pb-text-secondary)]">
              {brand.supportEmail ? <div>Email: {brand.supportEmail}</div> : null}
              {brand.supportPhone ? <div>Phone: {brand.supportPhone}</div> : null}
              {brand.websiteUrl ? (
                <div>
                  Website:{' '}
                  <a
                    href={brand.websiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[var(--pb-primary-text)] hover:underline"
                  >
                    {brand.websiteUrl}
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Link to="/contact" className="pb-btn-primary text-sm">
              Contact Us
            </Link>
            <Link to="/privacy" className="pb-btn-secondary text-sm">
              Privacy Policy
            </Link>
            <Link to="/app/settings" className="pb-btn-secondary text-sm">
              {t(lang, 'settings')}
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
