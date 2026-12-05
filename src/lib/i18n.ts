import type { LanguageCode } from '@/types/domain';

type DictEntry = { en: string; hi: string; hg: string };

const DICT = {
  tagline: {
    en: 'Har Kharch Mein Bachat',
    hi: 'हर खर्च में बचत',
    hg: 'Har Kharch Mein Bachat',
  },
  dashboard: { en: 'Dashboard', hi: 'डैशबोर्ड', hg: 'Dashboard' },
  expenses: { en: 'Expenses & Budget', hi: 'खर्च और बजट', hg: 'Kharcha & Budget' },
  grocery: { en: 'Grocery Lists', hi: 'राशन सूची', hg: 'Ration Lists' },
  compare: { en: 'Compare & Smart Basket', hi: 'तुलना और स्मार्ट बास्केट', hg: 'Compare & Smart Basket' },
  scanner: { en: 'Bill Scanner (OCR)', hi: 'बिल स्कैनर', hg: 'Bill Scanner' },
  recharge: { en: 'Mobile Recharge', hi: 'मोबाइल रिचार्ज', hg: 'Recharge' },
  offers: { en: 'Offers & Coupons', hi: 'ऑफर और कूपन', hg: 'Offers & Coupons' },
  wishlist: { en: 'Wishlist & Alerts', hi: 'विशलिस्ट और अलर्ट', hg: 'Wishlist & Alerts' },
  family: { en: 'Family Budget', hi: 'परिवार बजट', hg: 'Family Budget' },
  settings: { en: 'Account & Settings', hi: 'खाता और सेटिंग्स', hg: 'Settings' },
  monthlyIncome: { en: 'Monthly Income', hi: 'मासिक आय', hg: 'Monthly Aamdani' },
  monthlyBudget: { en: 'Monthly Budget', hi: 'मासिक बजट', hg: 'Monthly Budget' },
  totalExpenses: { en: 'Total Expenses', hi: 'कुल खर्च', hg: 'Kul Kharcha' },
  remainingBudget: { en: 'Remaining Budget', hi: 'बाकी बजट', hg: 'Baki Budget' },
  actualSavings: { en: 'Actual Recorded Savings', hi: 'वास्तविक बचत', hg: 'Asli Bachat' },
  estimatedSavings: {
    en: 'Estimated Opportunity',
    hi: 'अनुमानित बचत अवसर',
    hg: 'Estimated Bachat',
  },
  guestMode: { en: 'Guest Mode (Local)', hi: 'गेस्ट मोड (लोकल)', hg: 'Guest Mode' },
  login: { en: 'Log In', hi: 'लॉग इन', hg: 'Login' },
  getStarted: { en: 'Get Started', hi: 'शुरू करें', hg: 'Shuru Karein' },
  installApp: { en: 'Install App', hi: 'ऐप इंस्टॉल करें', hg: 'App Install Karein' },
  logout: { en: 'Log Out', hi: 'लॉग आउट', hg: 'Logout' },
} satisfies Record<string, DictEntry>;

export type TranslationKey = keyof typeof DICT;

export function t(lang: LanguageCode, key: TranslationKey): string {
  return DICT[key][lang] ?? DICT[key].en;
}
