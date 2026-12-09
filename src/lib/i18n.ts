import type { LanguageCode } from '@/types/domain';

type DictEntry = { en: string; hi: string; hg: string };

const DICT = {
  tagline: {
    en: 'Har Kharch Mein Bachat',
    hi: 'हर खर्च में बचत',
    hg: 'Har Kharch Mein Bachat',
  },
  homeTab: { en: 'Home', hi: 'होम', hg: 'Home' },
  expensesTab: { en: 'Expenses', hi: 'खर्च', hg: 'Kharcha' },
  groceryTab: { en: 'Grocery', hi: 'राशन', hg: 'Grocery' },
  moreTab: { en: 'More', hi: 'और', hg: 'More' },
  allToolsTitle: { en: 'More Tools', hi: 'अन्य टूल्स', hg: 'Aur Tools' },
  dashboard: { en: 'Home', hi: 'होम', hg: 'Home' },
  expenses: { en: 'Expenses & Budget', hi: 'खर्च और बजट', hg: 'Kharcha & Budget' },
  grocery: { en: 'Grocery & Bill', hi: 'राशन और बिल', hg: 'Grocery & Bill' },
  compare: { en: 'Smart Basket', hi: 'स्मार्ट बास्केट', hg: 'Smart Basket' },
  scanner: { en: 'Bill Scanner (OCR)', hi: 'बिल स्कैनर', hg: 'Bill Scanner' },
  recharge: { en: 'Mobile Recharge', hi: 'मोबाइल रिचार्ज', hg: 'Recharge' },
  offers: { en: 'Offers & Coupons', hi: 'ऑफर और कूपन', hg: 'Offers & Coupons' },
  wishlist: { en: 'Wishlist & Alerts', hi: 'विशलिस्ट और अलर्ट', hg: 'Wishlist & Alerts' },
  family: { en: 'Family Budget', hi: 'परिवार बजट', hg: 'Family Budget' },
  settings: { en: 'Account & Settings', hi: 'खाता और सेटिंग्स', hg: 'Settings' },
  monthlyIncome: { en: 'Monthly Income', hi: 'मासिक आय', hg: 'Monthly Aamdani' },
  monthlyBudget: { en: 'Monthly Budget', hi: 'मासिक बजट', hg: 'Monthly Budget' },
  totalExpenses: { en: 'Spent', hi: 'खर्च', hg: 'Kharcha' },
  remainingBudget: { en: 'Budget Left', hi: 'बचा बजट', hg: 'Budget Baki' },
  overBudgetLabel: { en: 'Over Budget', hi: 'बजट से ज़्यादा', hg: 'Budget se zyada' },
  actualSavings: { en: 'Recorded Savings', hi: 'वास्तविक बचत', hg: 'Asli Bachat' },
  estimatedSavings: {
    en: 'Basket Savings Estimate',
    hi: 'बास्केट बचत अनुमान',
    hg: 'Basket Bachat Estimate',
  },
  guestMode: { en: 'Guest Mode', hi: 'गेस्ट मोड', hg: 'Guest Mode' },
  login: { en: 'Log In', hi: 'लॉग इन', hg: 'Login' },
  getStarted: { en: 'Get Started', hi: 'शुरू करें', hg: 'Shuru Karein' },
  installApp: { en: 'Install App', hi: 'ऐप इंस्टॉल करें', hg: 'App Install Karein' },
  logout: { en: 'Log Out', hi: 'लॉग आउट', hg: 'Logout' },
  searchPlaceholder: {
    en: 'Search expenses, grocery...',
    hi: 'खर्च या राशन खोजें...',
    hg: 'Kharcha ya grocery search karein...',
  },
  cloudSynced: {
    en: 'Synced with Cloud',
    hi: 'क्लाउड से सिंक है',
    hg: 'Cloud se synced hai',
  },
  guestLocalNote: {
    en: 'Guest Mode: saved on this device',
    hi: 'गेस्ट मोड: इसी फोन में सेव',
    hg: 'Guest Mode: isi phone mein saved',
  },
  addExpenseAction: {
    en: 'Add Expense',
    hi: 'खर्च जोड़ें',
    hg: 'Kharcha Add Karein',
  },
  addExpenseSub: {
    en: 'Amount, note & category in seconds',
    hi: 'राशि, नोट और श्रेणी जल्दी जोड़ें',
    hg: 'Amount, item aur category turant add karein',
  },
  compareGroceryAction: {
    en: 'Compare Grocery',
    hi: 'राशन बिल तुलना करें',
    hg: 'Grocery Compare Karein',
  },
  compareGrocerySub: {
    en: 'Find lowest final store bill',
    hi: 'सबसे सस्ता फाइनल बिल देखें',
    hg: 'Sabse sasta final bill dekhein',
  },
  scanBillShortcut: {
    en: 'Scan Bill (OCR)',
    hi: 'बिल स्कैन करें',
    hg: 'Bill Scan Karein',
  },
  monthSelector: {
    en: 'Month',
    hi: 'महीना',
    hg: 'Mahina',
  },
  recentExpenses: {
    en: 'Recent Expenses',
    hi: 'हाल के खर्च',
    hg: 'Haal ke Kharche',
  },
  viewAll: { en: 'View all', hi: 'सभी देखें', hg: 'Sab dekhein' },
  noExpensesTitle: {
    en: 'No expenses in this month yet',
    hi: 'इस महीने अभी कोई खर्च नहीं है',
    hg: 'Is mahine abhi koi kharcha nahi hai',
  },
  noExpensesDesc: {
    en: 'Tap "Add Expense" above to log your first spend.',
    hi: 'पहला खर्च लिखने के लिए ऊपर "खर्च जोड़ें" दबाएं।',
    hg: 'Pehla kharcha likhne ke liye upar "Kharcha Add Karein" dabayein.',
  },
  quickAddTitle: {
    en: 'Quick Add Expense',
    hi: 'झटपट खर्च जोड़ें',
    hg: 'Kharcha Add Karein',
  },
  editExpenseTitle: {
    en: 'Edit Expense',
    hi: 'खर्च बदलें',
    hg: 'Kharcha Edit Karein',
  },
  amountLabel: { en: 'Amount (₹)', hi: 'राशि (₹)', hg: 'Amount (₹)' },
  itemNoteLabel: { en: 'Item / Note', hi: 'सामान / नोट', hg: 'Item / Note' },
  categoryLabel: { en: 'Category', hi: 'श्रेणी', hg: 'Category' },
  moreDetails: {
    en: 'More details (date, recurring, family)',
    hi: 'अधिक विवरण (तारीख, रिपीटिंग, परिवार)',
    hg: 'More details (date, recurring, family)',
  },
  hideDetails: {
    en: 'Hide more details',
    hi: 'विवरण छुपाएं',
    hg: 'More details band karein',
  },
  dateLabel: { en: 'Date', hi: 'तारीख', hg: 'Date' },
  saveExpenseBtn: {
    en: 'Save Expense',
    hi: 'खर्च सेव करें',
    hg: 'Kharcha Save Karein',
  },
  saveChangesBtn: {
    en: 'Save Changes',
    hi: 'बदलाव सेव करें',
    hg: 'Changes Save Karein',
  },
  cancelEditBtn: {
    en: 'Cancel',
    hi: 'रद्द करें',
    hg: 'Cancel',
  },
  expenseSavedConfirm: {
    en: 'Expense saved!',
    hi: 'खर्च सेव हो गया!',
    hg: 'Kharcha save ho gaya!',
  },
  expenseUpdatedConfirm: {
    en: 'Expense updated!',
    hi: 'खर्च अपडेट हो गया!',
    hg: 'Kharcha update ho gaya!',
  },
  expenseDeletedConfirm: {
    en: 'Expense deleted.',
    hi: 'खर्च हटा दिया गया।',
    hg: 'Kharcha delete ho gaya.',
  },
  retry: { en: 'Retry', hi: 'पुनः प्रयास करें', hg: 'Retry Karein' },
  saveFailedRestored: {
    en: 'Could not save to cloud. Previous value restored.',
    hi: 'क्लाउड में सेव नहीं हो सका। पिछला मान वापस कर दिया गया।',
    hg: 'Cloud save fail hua. Purani value restore kar di gayi hai.',
  },
  deleteFailedRestored: {
    en: 'Could not delete from cloud. Expense restored.',
    hi: 'क्लाउड से हटाया नहीं जा सका। खर्च वापस कर दिया गया।',
    hg: 'Cloud delete fail hua. Kharcha wapas restore ho gaya.',
  },
  step1List: {
    en: '1. Build List',
    hi: '1. लिस्ट बनाएं',
    hg: '1. List banao',
  },
  step2Prices: {
    en: '2. Store Prices',
    hi: '2. स्टोर दाम जोड़ें',
    hg: '2. Store prices add karo',
  },
  step3Bill: {
    en: '3. Final Bill',
    hi: '3. फाइनल बिल देखें',
    hg: '3. Final bill dekho',
  },
  trySampleList: {
    en: 'Try Sample List (5 items)',
    hi: 'सैंपल लिस्ट आज़माएं (5 आइटम)',
    hg: 'Sample List Try Karein',
  },
  demoBanner: {
    en: 'Demo Preview (5 sample items) — will NOT auto-save to your real list or expenses.',
    hi: 'डेमो प्रीव्यू (5 सैंपल आइटम) — आपकी असली लिस्ट या खर्च में अपने आप सेव नहीं होगा।',
    hg: 'Demo Preview (5 sample items) — asli list ya expenses mein auto-save nahi hoga.',
  },
  exitDemo: {
    en: 'Exit Demo',
    hi: 'डेमो बंद करें',
    hg: 'Demo Band Karein',
  },
  lowestFinalBill: {
    en: 'Lowest Final Bill',
    hi: 'सबसे कम फाइनल बिल',
    hg: 'Sabse kam final bill',
  },
  fewerDeliveries: {
    en: 'Fewer Deliveries',
    hi: 'कम डिलीवरी',
    hg: 'Kam deliveries',
  },
  orderNotPossible: {
    en: 'Order not possible',
    hi: 'ऑर्डर संभव नहीं है',
    hg: 'Order possible nahi',
  },
  advancedStoreSettings: {
    en: 'Store fees & min order (optional)',
    hi: 'स्टोर फीस और मिनिमम ऑर्डर (वैकल्पिक)',
    hg: 'Store fees & min order settings',
  },
  lastChecked: {
    en: 'Last checked',
    hi: 'आखिरी जांच',
    hg: 'Last checked',
  },
  manualRate: {
    en: 'Manual rate',
    hi: 'मैनुअल रेट',
    hg: 'Manual rate',
  },
  fixUnitHeading: {
    en: 'Unit correction needed',
    hi: 'यूनिट सुधार ज़रूरी है',
    hg: 'Unit theek karein',
  },
  nextStorePrices: {
    en: 'Next: Add Store Prices',
    hi: 'आगे: स्टोर दाम जोड़ें',
    hg: 'Aage: Store prices add karo',
  },
  nextFinalBill: {
    en: 'Next: See Final Bill',
    hi: 'आगे: फाइनल बिल देखें',
    hg: 'Aage: Final bill dekho',
  },
  notConfiguredManual: {
    en: 'Manual entry only (not connected)',
    hi: 'केवल मैनुअल एंट्री (कनेक्टेड नहीं)',
    hg: 'Manual entry only (Live nahi)',
  },
  connectedApi: {
    en: 'Authorized API connected',
    hi: 'अधिकृत API कनेक्टेड',
    hg: 'Authorized API connected',
  },
} satisfies Record<string, DictEntry>;

export type TranslationKey = keyof typeof DICT;

export function t(lang: LanguageCode, key: TranslationKey): string {
  return DICT[key][lang] ?? DICT[key].en;
}
