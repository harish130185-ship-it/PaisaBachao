import type { LanguageCode, PaymentMethod } from '@/types/domain';
import { DEFAULT_TIMEZONE } from './format';

type DictEntry = { en: string; hi: string; hg: string };

const DICT = {
  // Brand & Core Navigation
  tagline: {
    en: 'Har Kharch Mein Bachat',
    hi: 'हर खर्च में बचत',
    hg: 'Har Kharch Mein Bachat',
  },
  homeTab: { en: 'Home', hi: 'होम', hg: 'Home' },
  expensesTab: { en: 'Expenses', hi: 'खर्च', hg: 'Kharcha' },
  addTab: { en: 'Add', hi: 'जोड़ें', hg: 'Add' },
  compareTab: { en: 'Compare', hi: 'तुलना', hg: 'Compare' },
  moreTab: { en: 'More', hi: 'और', hg: 'More' },
  groceryTab: { en: 'Grocery', hi: 'राशन', hg: 'Grocery' },
  allToolsTitle: { en: 'More Features', hi: 'और सुविधाएँ', hg: 'Aur Options' },
  dashboard: { en: 'Home', hi: 'होम', hg: 'Home' },
  expenses: { en: 'Expenses', hi: 'खर्च', hg: 'Kharcha' },
  budget: { en: 'Budget', hi: 'बजट', hg: 'Budget' },
  goals: { en: 'Saving Goals', hi: 'बचत लक्ष्य', hg: 'Saving Goals' },
  reports: { en: 'Reports', hi: 'रिपोर्ट', hg: 'Reports' },
  bills: { en: 'Bills & Reminders', hi: 'बिल और रिमाइंडर', hg: 'Bills & Reminders' },
  grocery: { en: 'Grocery List', hi: 'राशन लिस्ट', hg: 'Grocery List' },
  compare: { en: 'Smart Basket', hi: 'स्मार्ट बास्केट', hg: 'Smart Basket' },
  scanner: { en: 'Scan Bill', hi: 'बिल स्कैन', hg: 'Bill Scan' },
  recharge: { en: 'Recharge Comparison', hi: 'रिचार्ज तुलना', hg: 'Recharge Compare' },
  offers: { en: 'Offers & Coupons', hi: 'ऑफर और कूपन', hg: 'Offers & Coupons' },
  wishlist: { en: 'Wishlist', hi: 'विशलिस्ट', hg: 'Wishlist' },
  family: { en: 'Family Wallet', hi: 'परिवार वॉलेट', hg: 'Family Wallet' },
  settings: { en: 'Settings', hi: 'सेटिंग्स', hg: 'Settings' },
  helpSupport: { en: 'Help & Support', hi: 'सहायता', hg: 'Help & Support' },
  backBtn: { en: 'Back', hi: 'वापस', hg: 'Wapas' },
  goHomeBtn: { en: 'Go Home', hi: 'होम पर जाएं', hg: 'Home Par Jaayein' },

  // More Drawer Groups
  groupMyMoney: { en: 'MY MONEY', hi: 'मेरा पैसा', hg: 'MERA PAISA' },
  groupSmartShopping: { en: 'SMART SHOPPING', hi: 'स्मार्ट खरीदारी', hg: 'SMART SHOPPING' },
  groupFamily: { en: 'FAMILY', hi: 'परिवार', hg: 'FAMILY' },
  groupSettings: { en: 'SETTINGS', hi: 'सेटिंग्स', hg: 'SETTINGS' },
  familyMembers: { en: 'Family Members', hi: 'परिवार के सदस्य', hg: 'Family Members' },
  sharedExpenses: { en: 'Shared Expenses', hi: 'साझा खर्च', hg: 'Shared Expenses' },
  profileSetting: { en: 'Profile', hi: 'प्रोफ़ाइल', hg: 'Profile' },
  languageSetting: { en: 'Language', hi: 'भाषा', hg: 'Language' },
  appearanceSetting: { en: 'Appearance', hi: 'दिखावट (थीम)', hg: 'Appearance' },
  accessibilitySetting: { en: 'Accessibility & Easy Mode', hi: 'सरल और आसान मोड', hg: 'Easy Mode & Accessibility' },
  privacySetting: { en: 'Privacy', hi: 'गोपनीयता', hg: 'Privacy' },
  backupSetting: { en: 'Data Backup', hi: 'डेटा बैकअप', hg: 'Data Backup' },

  // Financial Cards & Labels
  monthlyIncome: { en: 'Monthly Income', hi: 'मासिक आय', hg: 'Monthly Aamdani' },
  monthlyBudget: { en: 'Monthly Budget', hi: 'मासिक बजट', hg: 'Monthly Budget' },
  totalExpenses: { en: 'Spent', hi: 'खर्च हुआ', hg: 'Kharch Hua' },
  remainingBudget: { en: 'Budget remaining', hi: 'बजट में बाकी', hg: 'Budget mein baaki' },
  overBudgetLabel: { en: 'Over budget', hi: 'बजट से ज़्यादा', hg: 'Budget se zyada' },
  daysRemaining: { en: 'Days left', hi: 'बाकी दिन', hg: 'Din baaki' },
  dailyBudgetLimit: { en: 'Suggested daily spend', hi: 'आज का सुझावित खर्च', hg: 'Aaj ki daily limit' },
  monthEndedNote: { en: 'Month ended', hi: 'महीना समाप्त', hg: 'Mahina poora hua' },
  actualSavings: { en: 'Net Balance', hi: 'बचा बैलेंस', hg: 'Bacha Balance' },
  estimatedSavings: {
    en: 'Potential Basket Savings',
    hi: 'बास्केट बचत अनुमान',
    hg: 'Basket Bachat Estimate',
  },

  // Quick Actions
  addExpenseAction: { en: 'Add Expense', hi: 'खर्च जोड़ें', hg: 'Kharcha Jodein' },
  addExpenseSub: {
    en: 'Log in 5 seconds',
    hi: '5 सेकंड में लिखें',
    hg: '5 second mein add karein',
  },
  compareGroceryAction: { en: 'Compare Grocery', hi: 'दाम तुलना करें', hg: 'Daam Compare Karein' },
  compareGrocerySub: {
    en: 'Save on your ration',
    hi: 'राशन पर बचत करें',
    hg: 'Ration par bachat karein',
  },
  scanBillShortcut: { en: 'Scan Bill', hi: 'बिल स्कैन करें', hg: 'Bill Scan Karein' },
  addIncomeAction: { en: 'Add Income', hi: 'आय जोड़ें', hg: 'Income Jodein' },
  addGroceryItemAction: { en: 'Add Grocery Item', hi: 'राशन आइटम जोड़ें', hg: 'Grocery Item Jodein' },
  transferGoalAction: { en: 'Transfer / Goal', hi: 'लक्ष्य / ट्रांसफर', hg: 'Goal / Transfer' },

  // Auth & Guest
  guestMode: { en: 'Guest Mode', hi: 'गेस्ट मोड', hg: 'Guest Mode' },
  login: { en: 'Log In', hi: 'लॉग इन', hg: 'Login' },
  getStarted: { en: 'Get Started', hi: 'शुरू करें', hg: 'Shuru Karein' },
  installApp: { en: 'Install App', hi: 'ऐप इंस्टॉल करें', hg: 'App Install Karein' },
  logout: { en: 'Log Out', hi: 'लॉग आउट', hg: 'Logout' },
  continueGoogle: { en: 'Continue with Google', hi: 'गूगल से जारी रखें', hg: 'Google se continue karein' },
  continueEmail: { en: 'Continue with Email', hi: 'ईमेल से जारी रखें', hg: 'Email se continue karein' },
  continueGuest: { en: 'Try Guest Mode', hi: 'गेस्ट के रूप में आज़माएं', hg: 'Guest Mode try karein' },
  guestLocalNote: {
    en: 'Guest Mode: saved on this device',
    hi: 'गेस्ट मोड: इसी फोन में सेव',
    hg: 'Guest Mode: isi device par saved',
  },

  // Sync Status Labels
  cloudSynced: { en: 'Synced successfully', hi: 'सिंक हो गया', hg: 'Synced successfully' },
  savedDevice: { en: 'Saved on device', hi: 'डिवाइस पर सेव', hg: 'Device par saved' },
  waitingInternet: {
    en: 'Waiting for internet',
    hi: 'इंटरनेट का इंतज़ार',
    hg: 'Internet ka intezaar hai',
  },
  syncedSuccess: {
    en: 'Synced successfully',
    hi: 'डेटा सफलतापूर्वक सिंक हो गया',
    hg: 'Data sync ho gaya!',
  },
  syncFailedRetry: {
    en: 'Sync failed – retry',
    hi: 'सिंक विफल – पुनः प्रयास करें',
    hg: 'Sync fail hua – retry karein',
  },
  networkCheckMsg: {
    en: 'Check your internet connection. Any entry saved on this device shows its sync status here.',
    hi: 'इंटरनेट कनेक्शन जांचें। डिवाइस पर सेव की गई एंट्री का सिंक स्टेटस यहाँ दिखेगा।',
    hg: 'Internet connection check karein. Agar entry device par save hui hai, to sync ka status yahan dikhega.',
  },

  // Search & Dashboard Sections
  searchPlaceholder: {
    en: 'Search expenses, grocery...',
    hi: 'खर्च या राशन खोजें...',
    hg: 'Kharcha ya grocery search karein...',
  },
  monthSelector: { en: 'Month', hi: 'महीना', hg: 'Mahina' },
  recentExpenses: { en: 'Recent Transactions', hi: 'हाल के लेन-देन', hg: 'Haal ke Kharche' },
  viewAll: { en: 'View all', hi: 'सभी देखें', hg: 'Sab dekhein' },
  noExpensesTitle: {
    en: 'No expenses added yet',
    hi: 'अभी कोई खर्च नहीं जोड़ा गया है',
    hg: 'Abhi koi kharcha add nahi hua hai',
  },
  noExpensesDesc: {
    en: 'Add your first expense — it takes under 5 seconds.',
    hi: 'अपना पहला खर्च जोड़ें — सिर्फ़ 5 सेकंड लगते हैं।',
    hg: 'Apna pehla kharcha jodein — sirf 5 second mein.',
  },
  activeSavingGoal: { en: 'Active Saving Goal', hi: 'सक्रिय बचत लक्ष्य', hg: 'Active Saving Goal' },
  bachatDostTitle: { en: 'Bachat Dost Tip', hi: 'बचत दोस्त सुझाव', hg: 'Bachat Dost Tip' },
  easyModeLabel: { en: 'Easy Mode', hi: 'आसान मोड', hg: 'Aasaan Mode' },
  hideAmounts: { en: 'Hide amounts', hi: 'राशि छुपाएं', hg: 'Amounts chhupayein' },
  showAmounts: { en: 'Show amounts', hi: 'राशि दिखाएं', hg: 'Amounts dikhayein' },

  // Expense Sheet & Form
  quickAddTitle: { en: 'Add Expense', hi: 'खर्च जोड़ें', hg: 'Kharcha Jodein' },
  editExpenseTitle: { en: 'Edit Expense', hi: 'खर्च बदलें', hg: 'Kharcha Edit Karein' },
  amountLabel: { en: 'Amount (₹)', hi: 'राशि (₹)', hg: 'Amount (₹)' },
  itemNoteLabel: { en: 'What was it for? (optional)', hi: 'किस लिए खर्च किया? (वैकल्पिक)', hg: 'Kis cheez par? (optional)' },
  categoryLabel: { en: 'Category', hi: 'श्रेणी', hg: 'Category' },
  paymentMethodLabel: { en: 'Payment Method', hi: 'भुगतान का तरीका', hg: 'Payment Method' },
  moreDetails: {
    en: 'More options (date, family, notes, receipt)',
    hi: 'अन्य विकल्प (तारीख, परिवार, नोट्स)',
    hg: 'More options (date, family, notes)',
  },
  hideDetails: { en: 'Hide options', hi: 'विकल्प छुपाएं', hg: 'Options chhupayein' },
  dateLabel: { en: 'Date', hi: 'तारीख', hg: 'Date' },
  saveExpenseBtn: { en: 'Save Expense', hi: 'खर्च सेव करें', hg: 'Kharcha Save Karein' },
  saveChangesBtn: { en: 'Save Changes', hi: 'बदलाव सेव करें', hg: 'Changes Save Karein' },
  cancelEditBtn: { en: 'Cancel', hi: 'रद्द करें', hg: 'Cancel' },
  undoBtn: { en: 'Undo', hi: 'वापस लें', hg: 'Undo' },
  expenseSavedConfirm: {
    en: 'Done! Your expense has been saved.',
    hi: 'हो गया! आपका खर्च सेव हो गया है।',
    hg: 'Ho gaya! Aapka kharcha save ho gaya.',
  },
  expenseUpdatedConfirm: {
    en: 'Updated! Your expense changes are saved.',
    hi: 'अपडेट हो गया! खर्च में बदलाव सेव हो गए।',
    hg: 'Update ho gaya! Changes save ho gaye.',
  },
  expenseDeletedConfirm: {
    en: 'Expense removed.',
    hi: 'खर्च हटा दिया गया।',
    hg: 'Kharcha delete ho gaya.',
  },
  invalidAmountErr: {
    en: 'Please enter a valid amount greater than ₹0.',
    hi: 'कृपया ₹0 से बड़ी सही राशि लिखें।',
    hg: 'Please ₹0 se zyada sahi amount daalein.',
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

  // Smart Basket
  step1List: { en: '1. Add Items', hi: '1. आइटम जोड़ें', hg: '1. Items Jodein' },
  step2Prices: { en: '2. Compare', hi: '2. दाम जोड़ें', hg: '2. Daam Compare' },
  step3Bill: { en: '3. Results', hi: '3. नतीजे देखें', hg: '3. Results Dekhein' },
  trySampleList: {
    en: 'Try Sample List (5 items)',
    hi: 'सैंपल लिस्ट आज़माएं (5 आइटम)',
    hg: 'Sample List Try Karein',
  },
  demoBanner: {
    en: 'Sample Grocery List Preview — clearly labeled sample prices, NOT auto-saved.',
    hi: 'सैंपल राशन लिस्ट प्रीव्यू — यह केवल सैंपल दाम हैं, अपने आप सेव नहीं होंगे।',
    hg: 'Sample Grocery Preview — yeh sample prices hain, auto-save nahi honge.',
  },
  exitDemo: { en: 'Exit Sample', hi: 'सैंपल बंद करें', hg: 'Sample Band Karein' },
  lowestFinalBill: { en: 'Lowest Total Price', hi: 'सबसे कम कुल कीमत', hg: 'Sabse Kam Total Price' },
  bestSingleStore: { en: 'Best Single-Store Option', hi: 'सबसे अच्छा एक स्टोर', hg: 'Best Single Store' },
  bestMultiStore: { en: 'Best Multi-Store Option', hi: 'सबसे अच्छा मल्टी-स्टोर', hg: 'Best Multi-Store Split' },
  fewerDeliveries: { en: 'Fewer Deliveries', hi: 'कम डिलीवरी', hg: 'Kam Deliveries' },
  orderNotPossible: { en: 'Order not possible', hi: 'ऑर्डर संभव नहीं है', hg: 'Order possible nahi' },
  advancedStoreSettings: {
    en: 'Store fees, coupons & min order (optional)',
    hi: 'स्टोर फीस, कूपन और मिनिमम ऑर्डर',
    hg: 'Store fees, coupons & min order',
  },
  lastChecked: { en: 'Updated', hi: 'अपडेट', hg: 'Updated' },
  manualRate: { en: 'User-entered price', hi: 'यूज़र द्वारा दर्ज दाम', hg: 'User-entered price' },
  connectedApi: { en: 'Live verified price', hi: 'लाइव सत्यापित दाम', hg: 'Live verified price' },
  sampleRateLabel: { en: 'Sample price', hi: 'सैंपल दाम', hg: 'Sample price' },
  previousBillRateLabel: { en: 'Previous bill price', hi: 'पिछले बिल का दाम', hg: 'Previous bill price' },
  outdatedRateLabel: { en: 'Outdated price', hi: 'पुराना दाम', hg: 'Outdated price' },
  fixUnitHeading: { en: 'Unit correction needed', hi: 'यूनिट सुधार ज़रूरी है', hg: 'Unit theek karein' },
  nextStorePrices: { en: 'Next: Compare Store Prices', hi: 'आगे: दाम तुलना करें', hg: 'Aage: Compare Karein' },
  nextFinalBill: { en: 'Next: See Best Results', hi: 'आगे: सबसे सस्ते नतीजे देखें', hg: 'Aage: Results Dekhein' },
  notConfiguredManual: {
    en: 'Manual entry only (no live API)',
    hi: 'केवल मैनुअल एंट्री (लाइव API नहीं)',
    hg: 'Manual entry only (Live API nahi)',
  },
} satisfies Record<string, DictEntry>;

export type TranslationKey = keyof typeof DICT;

export function t(lang: LanguageCode, key: TranslationKey): string {
  return DICT[key][lang] ?? DICT[key].en;
}

export function getTimeGreeting(
  lang: LanguageCode,
  fullName: string,
  timeZone = DEFAULT_TIMEZONE,
): { title: string; subtitle: string } {
  let hour = new Date().getHours();
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone,
    }).format(new Date());
    const parsed = Number(hourStr);
    if (Number.isFinite(parsed)) hour = parsed % 24;
  } catch {
    // keep local hour
  }

  const firstName = (fullName || 'Friend').trim().split(/\s+/)[0] || 'Friend';

  if (lang === 'hi') {
    const greet =
      hour < 12 ? `सुप्रभात ${firstName}` : hour < 17 ? `नमस्ते ${firstName}` : `शुभ संध्या ${firstName}`;
    return {
      title: `${greet} 👋`,
      subtitle: 'आज भी थोड़ी बचत करें!',
    };
  }

  if (lang === 'hg') {
    return {
      title: `Namaste ${firstName} 👋`,
      subtitle: 'Aaj bhi thodi bachat karein!',
    };
  }

  const greet =
    hour < 12 ? `Good morning, ${firstName}` : hour < 17 ? `Good afternoon, ${firstName}` : `Good evening, ${firstName}`;
  return {
    title: `${greet} 👋`,
    subtitle: 'Let us save a little more today!',
  };
}

const CATEGORY_TRANSLATIONS: Record<string, DictEntry> = {
  Grocery: { en: 'Grocery', hi: 'राशन', hg: 'Grocery' },
  Food: { en: 'Food', hi: 'खाना', hg: 'Khana' },
  Petrol: { en: 'Petrol', hi: 'पेट्रोल', hg: 'Petrol' },
  Travel: { en: 'Travel', hi: 'यात्रा', hg: 'Travel' },
  Shopping: { en: 'Shopping', hi: 'खरीदारी', hg: 'Shopping' },
  Electricity: { en: 'Electricity', hi: 'बिजली', hg: 'Bijli' },
  Mobile: { en: 'Mobile', hi: 'मोबाइल', hg: 'Mobile' },
  Medicine: { en: 'Medicine', hi: 'दवाई', hg: 'Dawai' },
  Education: { en: 'Education', hi: 'पढ़ाई', hg: 'Padhai' },
  Rent: { en: 'Rent', hi: 'किराया', hg: 'Kiraya' },
  Entertainment: { en: 'Entertainment', hi: 'मनोरंजन', hg: 'Entertainment' },
  Health: { en: 'Health', hi: 'सेहत', hg: 'Health' },
  EMI: { en: 'EMI', hi: 'ईएमआई (EMI)', hg: 'EMI' },
  Other: { en: 'Other', hi: 'अन्य', hg: 'Other' },
};

export function getCategoryLabel(category: string, lang: LanguageCode): string {
  const entry = CATEGORY_TRANSLATIONS[category];
  return entry ? entry[lang] : category;
}

const PAYMENT_LABELS: Record<PaymentMethod, DictEntry> = {
  upi: { en: 'UPI', hi: 'यूपीआई', hg: 'UPI' },
  cash: { en: 'Cash', hi: 'नकद', hg: 'Cash' },
  card: { en: 'Card', hi: 'कार्ड', hg: 'Card' },
  netbanking: { en: 'Bank', hi: 'बैंक', hg: 'Bank' },
  wallet: { en: 'Wallet', hi: 'वॉलेट', hg: 'Wallet' },
  other: { en: 'Other', hi: 'अन्य', hg: 'Other' },
};

export function getPaymentMethodLabel(method: PaymentMethod | undefined, lang: LanguageCode): string {
  if (!method) return '';
  return PAYMENT_LABELS[method]?.[lang] ?? method;
}
