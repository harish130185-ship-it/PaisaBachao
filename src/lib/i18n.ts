import type { LanguageCode, PaymentMethod } from '@/types/domain';
import { DEFAULT_TIMEZONE } from './format';

type DictEntry = { en: string; hi: string; hg: string; gu?: string };

const DICT = {
  // Brand & Core Navigation
  tagline: {
    en: 'Bas Bolo, Hisaab Ho Gaya!',
    hi: 'बस बोलो, हिसाब हो गया!',
    hg: 'Bas Bolo, Hisaab Ho Gaya!',
    gu: 'બસ બોલો, હિસાબ થઈ ગયો!',
  },
  homeTab: { en: 'Home', hi: 'होम', hg: 'Home', gu: 'હોમ' },
  expensesTab: { en: 'Transactions', hi: 'लेन-देन', hg: 'Transactions', gu: 'વ્યવહારો' },
  addTab: { en: 'Voice', hi: 'बोलें', hg: 'Bolkar', gu: 'બોલો' },
  compareTab: { en: 'Compare', hi: 'तुलना', hg: 'Compare', gu: 'તુલના' },
  moreTab: { en: 'More', hi: 'और', hg: 'More', gu: 'વધુ' },
  groceryTab: { en: 'Grocery', hi: 'राशन', hg: 'Grocery', gu: 'કરિયાણું' },
  allToolsTitle: { en: 'More Features', hi: 'और सुविधाएँ', hg: 'Aur Options', gu: 'વધુ સુવિધાઓ' },
  dashboard: { en: 'Home', hi: 'होम', hg: 'Home', gu: 'હોમ' },
  expenses: { en: 'Transactions', hi: 'लेन-देन', hg: 'Transactions', gu: 'વ્યવહારો' },
  budget: { en: 'Budget', hi: 'बजट', hg: 'Budget', gu: 'બજેટ' },
  goals: { en: 'Saving Goals', hi: 'बचत लक्ष्य', hg: 'Saving Goals', gu: 'બચત લક્ષ્ય' },
  reports: { en: 'Reports', hi: 'रिपोर्ट', hg: 'Reports', gu: 'રિપોર્ટ્સ' },
  bills: { en: 'Bills & Reminders', hi: 'बिल और रिमाइंडर', hg: 'Bills & Reminders', gu: 'બિલ અને રિમાઇન્ડર' },
  grocery: { en: 'Grocery List', hi: 'राशन लिस्ट', hg: 'Grocery List', gu: 'કરિયાણાની યાદી' },
  compare: { en: 'Smart Basket', hi: 'स्मार्ट बास्केट', hg: 'Smart Basket', gu: 'સ્માર્ટ બાસ્કેટ' },
  scanner: { en: 'Scan Bill', hi: 'बिल स्कैन', hg: 'Bill Scan', gu: 'બિલ સ્કેન' },
  recharge: { en: 'Recharge Comparison', hi: 'रिचार्ज तुलना', hg: 'Recharge Compare', gu: 'રિચાર્જ તુલના' },
  offers: { en: 'Offers & Coupons', hi: 'ऑफर और कूपन', hg: 'Offers & Coupons', gu: 'ઓફર અને કૂપન' },
  wishlist: { en: 'Wishlist', hi: 'विशलिस्ट', hg: 'Wishlist', gu: 'વિશલિસ્ટ' },
  family: { en: 'Family Wallet', hi: 'परिवार वॉलेट', hg: 'Family Wallet', gu: 'પરિવાર વોલેટ' },
  accountsUdhar: { en: 'Accounts & Udhar', hi: 'खाते और उधार', hg: 'Accounts & Udhar', gu: 'ખાતા અને ઉધાર' },
  settings: { en: 'Settings', hi: 'सेटिंग्स', hg: 'Settings', gu: 'સેટિંગ્સ' },
  helpSupport: { en: 'Help & Support', hi: 'सहायता', hg: 'Help & Support', gu: 'મદદ' },
  backBtn: { en: 'Back', hi: 'वापस', hg: 'Wapas', gu: 'પાછા' },
  goHomeBtn: { en: 'Go Home', hi: 'होम पर जाएं', hg: 'Home Par Jaayein', gu: 'હોમ પર જાઓ' },
  voiceHeroTitle: {
    en: 'Bolkar Entry Karein',
    hi: 'बोलकर एंट्री करें',
    hg: 'Bolkar Entry Karein',
    gu: 'બોલીને એન્ટ્રી કરો',
  },
  voiceHeroSub: {
    en: 'Bas boliye, hisaab ho jayega',
    hi: 'बस बोलिए, हिसाब हो जाएगा',
    hg: 'Bas boliye, hisaab ho jayega',
    gu: 'બસ બોલો, હિસાબ થઈ જશે',
  },
  simpleModeLabel: { en: 'Simple Mode', hi: 'सरल मोड', hg: 'Simple Mode', gu: 'સરળ મોડ' },
  advancedModeLabel: { en: 'Advanced Mode', hi: 'एडवांस मोड', hg: 'Advanced Mode', gu: 'એડવાન્સ મોડ' },
  totalBalanceLabel: { en: 'Total Balance', hi: 'कुल बैलेंस', hg: 'Total Balance', gu: 'કુલ બેલેન્સ' },
  savingsLabel: { en: 'Savings', hi: 'बचत', hg: 'Savings', gu: 'બચત' },
  personalLabel: { en: 'Personal', hi: 'पर्सनल', hg: 'Personal', gu: 'પર્સનલ' },
  familyLabel: { en: 'Family', hi: 'परिवार', hg: 'Family', gu: 'પરિવાર' },
  pendingApprovalsLabel: {
    en: 'Pending Approvals',
    hi: 'मंज़ूरी बाकी',
    hg: 'Pending Approvals',
    gu: 'બાકી મંજૂરીઓ',
  },
  quickCategoriesLabel: {
    en: 'Quick Expense Categories',
    hi: 'तेज़ खर्च श्रेणियाँ',
    hg: 'Quick Categories',
    gu: 'ઝડપી ખર્ચ શ્રેણીઓ',
  },
  customizeHomeLabel: {
    en: 'Customize Home',
    hi: 'होम सजाएं',
    hg: 'Customize Home',
    gu: 'હોમ કસ્ટમાઇઝ',
  },
  backupRestoreLabel: {
    en: 'Backup & Restore',
    hi: 'बैकअप और रीस्टोर',
    hg: 'Backup & Restore',
    gu: 'બેકઅપ અને રીસ્ટોર',
  },

  // More Drawer Groups
  groupMyMoney: { en: 'MY MONEY', hi: 'मेरा पैसा', hg: 'MERA PAISA', gu: 'મારા પૈસા' },
  groupSmartShopping: { en: 'SMART SHOPPING', hi: 'स्मार्ट खरीदारी', hg: 'SMART SHOPPING', gu: 'સ્માર્ટ ખરીદી' },
  groupFamily: { en: 'FAMILY', hi: 'परिवार', hg: 'FAMILY', gu: 'પરિવાર' },
  groupSettings: { en: 'SETTINGS', hi: 'सेटिंग्स', hg: 'SETTINGS', gu: 'સેટિંગ્સ' },
  familyMembers: { en: 'Family Members', hi: 'परिवार के सदस्य', hg: 'Family Members', gu: 'પરિવારના સભ્યો' },
  sharedExpenses: { en: 'Shared Expenses', hi: 'साझा खर्च', hg: 'Shared Expenses', gu: 'સાંઝા ખર્ચ' },
  profileSetting: { en: 'Profile', hi: 'प्रोफ़ाइल', hg: 'Profile', gu: 'પ્રોફાઇલ' },
  languageSetting: { en: 'Language', hi: 'भाषा', hg: 'Language', gu: 'ભાષા' },
  appearanceSetting: { en: 'Appearance', hi: 'दिखावट (थीम)', hg: 'Appearance', gu: 'દેખાવ (થીમ)' },
  accessibilitySetting: { en: 'Accessibility & Easy Mode', hi: 'सरल और आसान मोड', hg: 'Easy Mode & Accessibility', gu: 'સરળ અને આસાન મોડ' },
  privacySetting: { en: 'Privacy', hi: 'गोपनीयता', hg: 'Privacy', gu: 'ગોપનીયતા' },
  backupSetting: { en: 'Data Backup', hi: 'डेटा बैकअप', hg: 'Data Backup', gu: 'ડેટા બેકઅપ' },

  // Financial Cards & Labels
  monthlyIncome: { en: 'Monthly Income', hi: 'मासिक आय', hg: 'Monthly Aamdani', gu: 'માસિક આવક' },
  monthlyBudget: { en: 'Monthly Budget', hi: 'मासिक बजट', hg: 'Monthly Budget', gu: 'માસિક બજેટ' },
  totalExpenses: { en: 'Spent', hi: 'खर्च हुआ', hg: 'Kharch Hua', gu: 'ખર્ચ થયો' },
  remainingBudget: { en: 'Budget remaining', hi: 'बजट में बाकी', hg: 'Budget mein baaki', gu: 'બજેટમાં બાકી' },
  overBudgetLabel: { en: 'Over budget', hi: 'बजट से ज़्यादा', hg: 'Budget se zyada', gu: 'બજેટથી વધારે' },
  daysRemaining: { en: 'Days left', hi: 'बाकी दिन', hg: 'Din baaki', gu: 'બાકી દિવસ' },
  dailyBudgetLimit: { en: 'Suggested daily spend', hi: 'आज का सुझावित खर्च', hg: 'Aaj ki daily limit', gu: 'આજનો સૂચિત ખર્ચ' },
  monthEndedNote: { en: 'Month ended', hi: 'महीना समाप्त', hg: 'Mahina poora hua', gu: 'મહિનો પૂરો થયો' },
  actualSavings: { en: 'Net Balance', hi: 'बचा बैलेंस', hg: 'Bacha Balance', gu: 'બચેલું બેલેન્સ' },
  estimatedSavings: {
    en: 'Potential Basket Savings',
    hi: 'बास्केट बचत अनुमान',
    hg: 'Basket Bachat Estimate',
    gu: 'બાસ્કેટ બચત અંદાજ',
  },

  // Quick Actions
  addExpenseAction: { en: 'Add Expense', hi: 'खर्च जोड़ें', hg: 'Kharcha Jodein', gu: 'ખર્ચ ઉમેરો' },
  addExpenseSub: {
    en: 'Log in 5 seconds',
    hi: '5 सेकंड में लिखें',
    hg: '5 second mein add karein',
    gu: '5 સેકન્ડમાં ઉમેરો',
  },
  compareGroceryAction: { en: 'Compare Grocery', hi: 'दाम तुलना करें', hg: 'Daam Compare Karein', gu: 'ભાવ સરખાવો' },
  compareGrocerySub: {
    en: 'Save on your ration',
    hi: 'राशन पर बचत करें',
    hg: 'Ration par bachat karein',
    gu: 'કરિયાણા પર બચત કરો',
  },
  scanBillShortcut: { en: 'Scan Bill', hi: 'बिल स्कैन करें', hg: 'Bill Scan Karein', gu: 'બિલ સ્કેન કરો' },
  addIncomeAction: { en: 'Add Income', hi: 'आय जोड़ें', hg: 'Income Jodein', gu: 'આવક ઉમેરો' },
  addGroceryItemAction: { en: 'Add Grocery Item', hi: 'राशन आइटम जोड़ें', hg: 'Grocery Item Jodein', gu: 'કરિયાણાની વસ્તુ ઉમેરો' },
  transferGoalAction: { en: 'Transfer / Goal', hi: 'लक्ष्य / ट्रांसफर', hg: 'Goal / Transfer', gu: 'લક્ષ્ય / ટ્રાન્સફર' },

  // Auth & Guest
  guestMode: { en: 'Guest Mode', hi: 'गेस्ट मोड', hg: 'Guest Mode', gu: 'ગેસ્ટ મોડ' },
  login: { en: 'Log In', hi: 'लॉग इन', hg: 'Login', gu: 'લૉગ ઇન' },
  getStarted: { en: 'Get Started', hi: 'शुरू करें', hg: 'Shuru Karein', gu: 'શરૂ કરો' },
  installApp: { en: 'Install App', hi: 'ऐप इंस्टॉल करें', hg: 'App Install Karein', gu: 'એપ ઇન્સ્ટોલ કરો' },
  logout: { en: 'Log Out', hi: 'लॉग आउट', hg: 'Logout', gu: 'લૉગ આઉટ' },
  continueGoogle: { en: 'Continue with Google', hi: 'गूगल से जारी रखें', hg: 'Google se continue karein', gu: 'ગૂગલથી ચાલુ રાખો' },
  signingInGoogle: {
    en: 'Opening Google Sign-In...',
    hi: 'गूगल साइन-इन खुल रहा है...',
    hg: 'Google Sign-In khul raha hai...',
    gu: 'ગૂગલ સાઈન-ઈન ખૂલી રહ્યું છે...',
  },
  googleSignInCancelled: {
    en: 'Google sign-in was cancelled. Tap Continue with Google to retry or switch account.',
    hi: 'गूगल साइन-इन रद्द किया गया। दोबारा कोशिश करने या खाता बदलने के लिए गूगल से जारी रखें दबाएँ।',
    hg: 'Google sign-in cancel ho gaya. Dobara try karne ya account switch karne ke liye tap karein.',
    gu: 'ગૂગલ સાઈન-ઈન રદ થયું. ફરી પ્રયાસ કરવા અથવા એકાઉન્ટ બદલવા ટૅપ કરો.',
  },
  continueEmail: { en: 'Continue with Email', hi: 'ईमेल से जारी रखें', hg: 'Email se continue karein', gu: 'ઇમેઇલથી ચાલુ રાખો' },
  continueGuest: { en: 'Try Guest Mode', hi: 'गेस्ट के रूप में आज़माएं', hg: 'Guest Mode try karein', gu: 'ગેસ્ટ મોડ અજમાવો' },
  guestLocalNote: {
    en: 'Guest Mode: saved on this device',
    hi: 'गेस्ट मोड: इसी फोन में सेव',
    hg: 'Guest Mode: isi device par saved',
    gu: 'ગેસ્ટ મોડ: આ ફોનમાં જ સેવ',
  },

  // Sync Status Labels
  cloudSynced: { en: 'Synced successfully', hi: 'सिंक हो गया', hg: 'Synced successfully', gu: 'સિંક થઈ ગયું' },
  savedDevice: { en: 'Saved on device', hi: 'डिवाइस पर सेव', hg: 'Device par saved', gu: 'ડિવાઇસ પર સેવ' },
  waitingInternet: {
    en: 'Waiting for internet',
    hi: 'इंटरनेट का इंतज़ार',
    hg: 'Internet ka intezaar hai',
    gu: 'ઇન્ટરનેટની રાહ જોવાય છે',
  },
  syncedSuccess: {
    en: 'Synced successfully',
    hi: 'डेटा सफलतापूर्वक सिंक हो गया',
    hg: 'Data sync ho gaya!',
    gu: 'ડેટા સફળતાપૂર્વક સિંક થયો!',
  },
  syncFailedRetry: {
    en: 'Sync failed – retry',
    hi: 'सिंक विफल – पुनः प्रयास करें',
    hg: 'Sync fail hua – retry karein',
    gu: 'સિંક નિષ્ફળ – ફરી પ્રયાસ કરો',
  },
  networkCheckMsg: {
    en: 'Check your internet connection. Any entry saved on this device shows its sync status here.',
    hi: 'इंटरनेट कनेक्शन जांचें। डिवाइस पर सेव की गई एंट्री का सिंक स्टेटस यहाँ दिखेगा।',
    hg: 'Internet connection check karein. Agar entry device par save hui hai, to sync ka status yahan dikhega.',
    gu: 'ઇન્ટરનેટ કનેક્શન તપાસો. ડિવાઇસ પર સેવ થયેલી એન્ટ્રીની સિંક સ્થિતિ અહીં દેખાશે.',
  },

  // Search & Dashboard Sections
  searchPlaceholder: {
    en: 'Search expenses, grocery...',
    hi: 'खर्च या राशन खोजें...',
    hg: 'Kharcha ya grocery search karein...',
    gu: 'ખર્ચ અથવા કરિયાણું શોધો...',
  },
  monthSelector: { en: 'Month', hi: 'महीना', hg: 'Mahina', gu: 'મહિનો' },
  recentExpenses: { en: 'Recent Transactions', hi: 'हाल के लेन-देन', hg: 'Haal ke Kharche', gu: 'તાજેતરના વ્યવહારો' },
  viewAll: { en: 'View all', hi: 'सभी देखें', hg: 'Sab dekhein', gu: 'બધું જુઓ' },
  noExpensesTitle: {
    en: 'No expenses added yet',
    hi: 'अभी कोई खर्च नहीं जोड़ा गया है',
    hg: 'Abhi koi kharcha add nahi hua hai',
    gu: 'હજી કોઈ ખર્ચ ઉમેરાયો નથી',
  },
  noExpensesDesc: {
    en: 'Add your first expense — it takes under 5 seconds.',
    hi: 'अपना पहला खर्च जोड़ें — सिर्फ़ 5 सेकंड लगते हैं।',
    hg: 'Apna pehla kharcha jodein — sirf 5 second mein.',
    gu: 'તમારો પહેલો ખર્ચ ઉમેરો — ફક્ત 5 સેકન્ડ લાગે છે.',
  },
  activeSavingGoal: { en: 'Active Saving Goal', hi: 'सक्रिय बचत लक्ष्य', hg: 'Active Saving Goal', gu: 'સક્રિય બચત લક્ષ્ય' },
  bachatDostTitle: { en: 'Bachat Dost Tip', hi: 'बचत दोस्त सुझाव', hg: 'Bachat Dost Tip', gu: 'બચત દોસ્ત ટિપ' },
  easyModeLabel: { en: 'Easy Mode', hi: 'आसान मोड', hg: 'Aasaan Mode', gu: 'સરળ મોડ' },
  hideAmounts: { en: 'Hide amounts', hi: 'राशि छुपाएं', hg: 'Amounts chhupayein', gu: 'રકમ છુપાવો' },
  showAmounts: { en: 'Show amounts', hi: 'राशि दिखाएं', hg: 'Amounts dikhayein', gu: 'રકમ બતાવો' },

  // Expense Sheet & Form
  quickAddTitle: { en: 'Add Expense', hi: 'खर्च जोड़ें', hg: 'Kharcha Jodein', gu: 'ખર્ચ ઉમેરો' },
  editExpenseTitle: { en: 'Edit Expense', hi: 'खर्च बदलें', hg: 'Kharcha Edit Karein', gu: 'ખર્ચ બદલો' },
  amountLabel: { en: 'Amount (₹)', hi: 'राशि (₹)', hg: 'Amount (₹)', gu: 'રકમ (₹)' },
  itemNoteLabel: { en: 'What was it for? (optional)', hi: 'किस लिए खर्च किया? (वैकल्पिक)', hg: 'Kis cheez par? (optional)', gu: 'શેના માટે ખર્ચ? (વૈકલ્પિક)' },
  categoryLabel: { en: 'Category', hi: 'श्रेणी', hg: 'Category', gu: 'શ્રેણી' },
  paymentMethodLabel: { en: 'Payment Method', hi: 'भुगतान का तरीका', hg: 'Payment Method', gu: 'ચુકવણીની રીત' },
  moreDetails: {
    en: 'More options (date, family, notes, receipt)',
    hi: 'अन्य विकल्प (तारीख, परिवार, नोट्स)',
    hg: 'More options (date, family, notes)',
    gu: 'વધુ વિકલ્પો (તારીખ, પરિવાર, નોંધ)',
  },
  hideDetails: { en: 'Hide options', hi: 'विकल्प छुपाएं', hg: 'Options chhupayein', gu: 'વિકલ્પો છુપાવો' },
  dateLabel: { en: 'Date', hi: 'तारीख', hg: 'Date', gu: 'તારીખ' },
  timeLabel: { en: 'Time', hi: 'समय', hg: 'Time', gu: 'સમય' },
  saveExpenseBtn: { en: 'Save Expense', hi: 'खर्च सेव करें', hg: 'Kharcha Save Karein', gu: 'ખર્ચ સેવ કરો' },
  saveChangesBtn: { en: 'Save Changes', hi: 'बदलाव सेव करें', hg: 'Changes Save Karein', gu: 'ફેરફાર સેવ કરો' },
  cancelEditBtn: { en: 'Cancel', hi: 'रद्द करें', hg: 'Cancel', gu: 'રદ કરો' },
  undoBtn: { en: 'Undo', hi: 'वापस लें', hg: 'Undo', gu: 'પાછું લાવો' },
  expenseSavedConfirm: {
    en: 'Done! Your expense has been saved.',
    hi: 'हो गया! आपका खर्च सेव हो गया है।',
    hg: 'Ho gaya! Aapka kharcha save ho gaya.',
    gu: 'થઈ ગયું! તમારો ખર્ચ સેવ થઈ ગયો છે.',
  },
  expenseUpdatedConfirm: {
    en: 'Updated! Your expense changes are saved.',
    hi: 'अपडेट हो गया! खर्च में बदलाव सेव हो गए।',
    hg: 'Update ho gaya! Changes save ho gaye.',
    gu: 'અપડેટ થયું! ખર્ચના ફેરફાર સેવ થયા છે.',
  },
  expenseDeletedConfirm: {
    en: 'Expense removed.',
    hi: 'खर्च हटा दिया गया।',
    hg: 'Kharcha delete ho gaya.',
    gu: 'ખર્ચ દૂર થયો.',
  },
  invalidAmountErr: {
    en: 'Please enter a valid amount greater than ₹0.',
    hi: 'कृपया ₹0 से बड़ी सही राशि लिखें।',
    hg: 'Please ₹0 se zyada sahi amount daalein.',
    gu: 'કૃપા કરીને ₹0 થી વધુ સાચી રકમ લખો.',
  },
  retry: { en: 'Retry', hi: 'पुनः प्रयास करें', hg: 'Retry Karein', gu: 'ફરી પ્રયાસ કરો' },
  aboutSectionTitle: { en: 'About', hi: 'ऐप के बारे में', hg: 'About', gu: 'એપ વિશે' },
  installedVersionLabel: { en: 'Installed version', hi: 'इंस्टॉल संस्करण', hg: 'Installed version', gu: 'ઇન્સ્ટોલ વર્ઝન' },
  checkForUpdatesBtn: { en: 'Check for Updates', hi: 'अपडेट जांचें', hg: 'Check for Updates', gu: 'અપડેટ તપાસો' },
  checkingForUpdates: { en: 'Checking for updates...', hi: 'अपडेट की जांच हो रही है...', hg: 'Updates check ho rahe hain...', gu: 'અપડેટ તપાસાઈ રહ્યા છે...' },
  alreadyUpToDate: { en: 'Already up to date', hi: 'ऐप पहले से अपडेटेड है', hg: 'Already up to date', gu: 'પહેલેથી અપડેટ છે' },
  updateAvailableLabel: { en: 'Update available', hi: 'नया अपडेट उपलब्ध है', hg: 'Update available', gu: 'નવું અપડેટ ઉપલબ્ધ છે' },
  updateNowBtn: { en: 'Update now', hi: 'अभी अपडेट करें', hg: 'Update now', gu: 'હમણાં અપડેટ કરો' },
  downloadingUpdate: { en: 'Downloading update...', hi: 'अपडेट डाउनलोड हो रहा है...', hg: 'Update download ho raha hai...', gu: 'અપડેટ ડાઉનલોડ થઈ રહ્યું છે...' },
  updateReadyToInstall: { en: 'Update downloaded and ready', hi: 'अपडेट डाउनलोड हो गया है', hg: 'Update download ho gaya hai', gu: 'અપડેટ ડાઉનલોડ થઈ ગયું છે' },
  restartToUpdateBtn: { en: 'Restart to update', hi: 'अपडेट के लिए रीस्टार्ट करें', hg: 'Restart to update', gu: 'અપડેટ માટે રીસ્ટાર્ટ કરો' },
  updateCancelledNote: { en: 'Update postponed. You can update anytime from Settings.', hi: 'अपडेट अभी रोका गया है। आप बाद में सेटिंग्स से अपडेट कर सकते हैं।', hg: 'Update cancel hua. Aap baad mein Settings se update kar sakte hain.', gu: 'અપડેટ મુલતવી રખાયું. તમે પછી સેટિંગ્સમાંથી અપડેટ કરી શકો છો.' },
  sideloadedUpdateUnavailable: {
    en: 'Google Play updates are unavailable for this sideloaded QA build. Update over USB with adb install -r and the signed APK.',
    hi: 'इस साइडलोडेड QA बिल्ड के लिए Google Play अपडेट उपलब्ध नहीं हैं। USB से adb install -r और साइन्ड APK के साथ अपडेट करें।',
    hg: 'Is sideloaded QA build ke liye Google Play updates available nahi hain. USB par adb install -r aur signed APK se update karein.',
    gu: 'આ સાઇડલોડેડ QA બિલ્ડ માટે Google Play અપડેટ ઉપલબ્ધ નથી. USB પર adb install -r અને સાઇન્ડ APK વડે અપડેટ કરો.',
  },
  updateErrorFallback: {
    en: 'Could not check for updates right now. Please tap Retry.',
    hi: 'अभी अपडेट जांच नहीं सके। कृपया पुनः प्रयास करें।',
    hg: 'Abhi update check nahi ho paya. Please Retry karein.',
    gu: 'અત્યારે અપડેટ તપાસી શકાયું નહીં. ફરી પ્રયાસ કરો.',
  },
  updateBackgroundNote: {
    en: 'You can keep adding expenses safely while it downloads. Your data and login stay intact.',
    hi: 'डाउनलोड के दौरान आप सुरक्षित रूप से खर्च जोड़ सकते हैं। आपका डेटा और लॉगिन सुरक्षित रहेंगे।',
    hg: 'Download ke dauran aap safely kharche add kar sakte hain. Data aur login safe rahenge.',
    gu: 'ડાઉનલોડ દરમિયાન તમે સુરક્ષિત રીતે ખર્ચ ઉમેરી શકો છો. તમારો ડેટા અને લૉગિન સુરક્ષિત રહેશે.',
  },
  saveFailedRestored: {
    en: 'Could not save to cloud. Previous value restored.',
    hi: 'क्लाउड में सेव नहीं हो सका। पिछला मान वापस कर दिया गया।',
    hg: 'Cloud save fail hua. Purani value restore kar di gayi hai.',
    gu: 'ક્લાઉડમાં સેવ થઈ શક્યું નહીં. જૂની કિંમત પાછી મૂકી દેવાઈ.',
  },
  deleteFailedRestored: {
    en: 'Could not delete from cloud. Expense restored.',
    hi: 'क्लाउड से हटाया नहीं जा सका। खर्च वापस कर दिया गया।',
    hg: 'Cloud delete fail hua. Kharcha wapas restore ho gaya.',
    gu: 'ક્લાઉડમાંથી કાઢી શકાયું નહીં. ખર્ચ પાછો મૂકી દેવાયો.',
  },
  noMatchingTitle: {
    en: 'No matching transactions',
    hi: 'कोई मिलते-जुलते लेन-देन नहीं मिले',
    hg: 'Koi matching transactions nahi mile',
    gu: 'કોઈ મેળ ખાતા વ્યવહારો મળ્યા નથી',
  },
  noMatchingDesc: {
    en: 'Try changing your search or clearing the active filters.',
    hi: 'अपनी खोज बदलें या फ़िल्टर साफ़ करें।',
    hg: 'Search badlein ya filters clear karein.',
    gu: 'તમારી શોધ બદલો અથવા ફિલ્ટર સાફ કરો.',
  },
  clearFilters: {
    en: 'Clear filters',
    hi: 'फ़िल्टर साफ़ करें',
    hg: 'Clear filters',
    gu: 'ફિલ્ટર સાફ કરો',
  },
  editBtn: { en: 'Edit', hi: 'बदलें', hg: 'Edit', gu: 'બદલો' },
  deleteBtn: { en: 'Delete', hi: 'हटाएं', hg: 'Delete', gu: 'કાઢો' },
  closeBtn: { en: 'Close', hi: 'बंद करें', hg: 'Close', gu: 'બંધ કરો' },
  moreActions: { en: 'More actions', hi: 'और विकल्प', hg: 'More actions', gu: 'વધુ વિકલ્પો' },
  detailsTitle: { en: 'Transaction Details', hi: 'लेन-देन विवरण', hg: 'Transaction Details', gu: 'વ્યવહાર વિગતો' },
  keepEditing: { en: 'Keep editing', hi: 'लिखते रहें', hg: 'Keep editing', gu: 'લખવાનું ચાલુ રાખો' },
  discardDraft: { en: 'Discard', hi: 'हटा दें', hg: 'Discard', gu: 'કાઢી નાખો' },
  unsavedDraftTitle: {
    en: 'Unsaved entry',
    hi: 'अधूरी एंट्री सेव नहीं हुई',
    hg: 'Entry abhi save nahi hui hai',
    gu: 'એન્ટ્રી હજી સેવ થઈ નથી',
  },
  unsavedDraftDesc: {
    en: 'Do you want to keep editing or discard what you entered?',
    hi: 'क्या आप इसे लिखते रहना चाहते हैं या हटाना चाहते हैं?',
    hg: 'Kya aap edit karna jaari rakhna chahte hain ya discard karein?',
    gu: 'શું તમે ફેરફાર ચાલુ રાખવા માંગો છો કે કાઢી નાખવા માંગો છો?',
  },
  typeInstead: { en: 'Type instead', hi: 'लिखकर डालें', hg: 'Type karein', gu: 'લખીને ઉમેરો' },
  startListening: { en: 'Start Listening', hi: 'सुनना शुरू करें', hg: 'Bolna Shuru Karein', gu: 'સાંભળવાનું શરૂ કરો' },
  signInHeading: { en: 'Sign in', hi: 'साइन इन करें', hg: 'Sign in', gu: 'સાઇન ઇન' },
  createAccountHeading: { en: 'Create account', hi: 'नया खाता बनाएं', hg: 'Create account', gu: 'નવું ખાતું બનાવો' },
  showPassword: { en: 'Show password', hi: 'पासवर्ड दिखाएं', hg: 'Show password', gu: 'પાસવર્ડ બતાવો' },
  hidePassword: { en: 'Hide password', hi: 'पासवर्ड छुपाएं', hg: 'Hide password', gu: 'પાસવર્ડ છુપાવો' },
  incomeAddedUndo: {
    en: 'Income recorded.',
    hi: 'आय सेव हो गई।',
    hg: 'Income save ho gayi.',
    gu: 'આવક સેવ થઈ.',
  },
  incomeUpdatedConfirm: {
    en: 'Income updated.',
    hi: 'आय अपडेट हो गई।',
    hg: 'Income update ho gayi.',
    gu: 'આવક અપડેટ થઈ.',
  },
  incomeDeletedConfirm: {
    en: 'Income removed.',
    hi: 'आय हटा दी गई।',
    hg: 'Income hata di gayi.',
    gu: 'આવક દૂર થઈ.',
  },
  overBudgetShort: {
    en: 'Over budget',
    hi: 'बजट से अधिक',
    hg: 'Budget se zyada',
    gu: 'બજેટથી વધુ',
  },
  todayLabel: { en: 'Today', hi: 'आज', hg: 'Aaj', gu: 'આજે' },
  refundBadge: { en: 'Refund', hi: 'रिफ़ंड', hg: 'Refund', gu: 'રિફંડ' },
  transferBadge: { en: 'Transfer', hi: 'ट्रांसफर', hg: 'Transfer', gu: 'ટ્રાન્સફર' },
  expenseBadge: { en: 'Expense', hi: 'खर्च', hg: 'Kharcha', gu: 'ખર્ચ' },

  // Smart Basket
  step1List: { en: '1. Add Items', hi: '1. आइटम जोड़ें', hg: '1. Items Jodein', gu: '1. વસ્તુઓ ઉમેરો' },
  step2Prices: { en: '2. Compare', hi: '2. दाम जोड़ें', hg: '2. Daam Compare', gu: '2. ભાવ સરખાવો' },
  step3Bill: { en: '3. Results', hi: '3. नतीजे देखें', hg: '3. Results Dekhein', gu: '3. પરિણામો જુઓ' },
  trySampleList: {
    en: 'Try Sample List (5 items)',
    hi: 'सैंपल लिस्ट आज़माएं (5 आइटम)',
    hg: 'Sample List Try Karein',
    gu: 'નમૂનાની યાદી અજમાવો (5 વસ્તુ)',
  },
  demoBanner: {
    en: 'Sample Grocery List Preview — clearly labeled sample prices, NOT auto-saved.',
    hi: 'सैंपल राशन लिस्ट प्रीव्यू — यह केवल सैंपल दाम हैं, अपने आप सेव नहीं होंगे।',
    hg: 'Sample Grocery Preview — yeh sample prices hain, auto-save nahi honge.',
    gu: 'નમૂનાની કરિયાણા યાદી — આ માત્ર નમૂનાના ભાવ છે, ઓટો-સેવ નહીં થાય.',
  },
  exitDemo: { en: 'Exit Sample', hi: 'सैंपल बंद करें', hg: 'Sample Band Karein', gu: 'નમૂનો બંધ કરો' },
  lowestFinalBill: { en: 'Lowest Total Price', hi: 'सबसे कम कुल कीमत', hg: 'Sabse Kam Total Price', gu: 'સૌથી ઓછી કુલ કિંમત' },
  bestSingleStore: { en: 'Best Single-Store Option', hi: 'सबसे अच्छा एक स्टोर', hg: 'Best Single Store', gu: 'શ્રેષ્ઠ એક સ્ટોર' },
  bestMultiStore: { en: 'Best Multi-Store Option', hi: 'सबसे अच्छा मल्टी-स्टोर', hg: 'Best Multi-Store Split', gu: 'શ્રેષ્ઠ મલ્ટિ-સ્ટોર વિકલ્પ' },
  fewerDeliveries: { en: 'Fewer Deliveries', hi: 'कम डिलीवरी', hg: 'Kam Deliveries', gu: 'ઓછી ડિલિવરી' },
  orderNotPossible: { en: 'Order not possible', hi: 'ऑर्डर संभव नहीं है', hg: 'Order possible nahi', gu: 'ઓર્ડર શક્ય નથી' },
  advancedStoreSettings: {
    en: 'Store fees, coupons & min order (optional)',
    hi: 'स्टोर फीस, कूपन और मिनिमम ऑर्डर',
    hg: 'Store fees, coupons & min order',
    gu: 'સ્ટોર ફી, કૂપન અને ન્યૂનતમ ઓર્ડર',
  },
  lastChecked: { en: 'Updated', hi: 'अपडेट', hg: 'Updated', gu: 'અપડેટ થયું' },
  manualRate: { en: 'User-entered price', hi: 'यूज़र द्वारा दर्ज दाम', hg: 'User-entered price', gu: 'તમારો લખેલો ભાવ' },
  connectedApi: { en: 'Live verified price', hi: 'लाइव सत्यापित दाम', hg: 'Live verified price', gu: 'લાઇવ ચકાસેલો ભાવ' },
  sampleRateLabel: { en: 'Sample price', hi: 'सैंपल दाम', hg: 'Sample price', gu: 'નમૂનાનો ભાવ' },
  previousBillRateLabel: { en: 'Previous bill price', hi: 'पिछले बिल का दाम', hg: 'Previous bill price', gu: 'પાછલા બિલનો ભાવ' },
  outdatedRateLabel: { en: 'Outdated price', hi: 'पुराना दाम', hg: 'Outdated price', gu: 'જૂનો ભાવ' },
  fixUnitHeading: { en: 'Unit correction needed', hi: 'यूनिट सुधार ज़रूरी है', hg: 'Unit theek karein', gu: 'યુનિટ સુધારવાની જરૂર છે' },
  nextStorePrices: { en: 'Next: Compare Store Prices', hi: 'आगे: दाम तुलना करें', hg: 'Aage: Compare Karein', gu: 'આગળ: સ્ટોર ભાવ સરખાવો' },
  nextFinalBill: { en: 'Next: See Best Results', hi: 'आगे: सबसे सस्ते नतीजे देखें', hg: 'Aage: Results Dekhein', gu: 'આગળ: શ્રેષ્ઠ પરિણામો જુઓ' },
  notConfiguredManual: {
    en: 'Manual entry only (no live API)',
    hi: 'केवल मैनुअल एंट्री (लाइव API नहीं)',
    hg: 'Manual entry only (Live API nahi)',
    gu: 'માત્ર મેન્યુઅલ એન્ટ્રી (લાઇવ API નથી)',
  },

  // Review Transactions & Paste Alert
  reviewTabLabel: {
    en: 'Review Transactions',
    hi: 'लेन-देन जांचें',
    hg: 'Alert Review',
    gu: 'વ્યવહારો તપાસો',
  },
  reviewStatusTitle: {
    en: 'Nothing here affects your budget, reports, or Supabase until you approve it.',
    hi: 'जब तक आप मंज़ूरी (Approve) नहीं देते, तब तक यहाँ की कोई एंट्री बजट, रिपोर्ट या Supabase में नहीं जुड़ती।',
    hg: 'Jab tak aap Approve nahi karte, yahan ki koi entry budget, reports ya Supabase mein add nahi hoti.',
    gu: 'જ્યાં સુધી તમે મંજૂર ન કરો ત્યાં સુધી અહીંની કોઈ એન્ટ્રી બજેટ, રિપોર્ટ કે Supabase માં ઉમેરાતી નથી.',
  },
  reviewStatusDeviceLocal: {
    en: 'Drafts stay strictly on this device for your current profile.',
    hi: 'ये सुझाव सिर्फ़ इसी डिवाइस पर आपकी मौजूदा प्रोफ़ाइल में रहते हैं।',
    hg: 'Ye suggestions sirf isi device par aapke current profile mein rehte hain.',
    gu: 'આ ડ્રાફ્ટ ફક્ત આ જ ડિવાઇસ પર તમારી હાલની પ્રોફાઇલમાં રહે છે.',
  },
  reviewStatusSignedIn: {
    en: 'Signed-in account',
    hi: 'लॉग-इन अकाउंट',
    hg: 'Signed-in account',
    gu: 'સાઇન-ઇન એકાઉન્ટ',
  },
  reviewStatusGuest: {
    en: 'Guest profile',
    hi: 'गेस्ट प्रोफ़ाइल',
    hg: 'Guest profile',
    gu: 'ગેસ્ટ પ્રોફાઇલ',
  },
  reviewStatusWebNote: {
    en: 'On web, paste your bank or UPI alert below to check and add it as an expense.',
    hi: 'वेब पर अपना बैंक या UPI अलर्ट नीचे पेस्ट करके जांचें और खर्च जोड़ें।',
    hg: 'Web par apna bank ya UPI alert neeche paste karke check aur add karein.',
    gu: 'વેબ પર તમારો બેંક કે UPI એલર્ટ નીચે પેસ્ટ કરીને તપાસો અને ખર્ચ ઉમેરો.',
  },
  reviewStatusAndroidOn: {
    en: 'Android payment notification detection is active for your selected apps only.',
    hi: 'चुने हुए ऐप्स के लिए Android पेमेंट नोटिफिकेशन डिटेक्शन चालू है।',
    hg: 'Selected apps ke liye Android payment notification detection ON hai.',
    gu: 'પસંદ કરેલી એપ્સ માટે Android પેમેન્ટ નોટિફિકેશન ડિટેક્શન ચાલુ છે.',
  },
  reviewStatusAndroidOff: {
    en: 'Android payment notification detection is currently OFF or permission is not granted.',
    hi: 'Android पेमेंट नोटिफिकेशन डिटेक्शन अभी बंद है या परमिशन नहीं मिली है।',
    hg: 'Android payment notification detection abhi OFF hai ya permission nahi mili hai.',
    gu: 'Android પેમેન્ટ નોટિફિકેશન ડિટેક્શન અત્યારે બંધ છે અથવા પરવાનગી નથી.',
  },
  reviewRefreshBtn: { en: 'Refresh', hi: 'रिफ़्रेश', hg: 'Refresh', gu: 'રીફ્રેશ' },
  reviewNotifSettingsBtn: {
    en: 'Notification Settings',
    hi: 'नोटिफिकेशन सेटिंग्स',
    hg: 'Notification Settings',
    gu: 'નોટિફિકેશન સેટિંગ્સ',
  },
  reviewFlowStep1: { en: '1. Paste alert', hi: '1. अलर्ट पेस्ट करें', hg: '1. Alert paste karein', gu: '1. એલર્ટ પેસ્ટ કરો' },
  reviewFlowStep2: { en: '2. Check', hi: '2. जांचें', hg: '2. Check karein', gu: '2. તપાસો' },
  reviewFlowStep3: { en: '3. Add expense', hi: '3. खर्च जोड़ें', hg: '3. Expense add karein', gu: '3. ખર્ચ ઉમેરો' },
  reviewPasteHeading: {
    en: 'Paste Bank SMS / Payment Alert (No SMS Permission Needed)',
    hi: 'बैंक SMS / पेमेंट अलर्ट पेस्ट करें (कोई परमिशन नहीं)',
    hg: 'Bank SMS / Alert Paste Karein (Zero SMS Permission)',
    gu: 'બેંક SMS / પેમેન્ટ એલર્ટ પેસ્ટ કરો (SMS પરવાનગી વગર)',
  },
  reviewPasteDesc: {
    en: 'Parsed strictly on your device. Raw SMS text, OTPs, account/card numbers, and full UPI IDs are discarded immediately and never stored or uploaded.',
    hi: 'टेक्स्ट सिर्फ़ इसी डिवाइस पर पढ़ा जाता है। OTP, अकाउंट/कार्ड नंबर, पूरा UPI ID और कच्चा SMS टेक्स्ट तुरंत हटा दिया जाता है — कभी सेव या अपलोड नहीं होता।',
    hg: 'Text sirf isi device par check hota hai. Raw SMS, OTP, account/card number aur full UPI ID turant clear ho jaate hain — store ya upload nahi hote.',
    gu: 'ટેક્સ્ટ ફક્ત તમારા ડિવાઇસ પર વંચાય છે. OTP, એકાઉન્ટ/કાર્ડ નંબર અને UPI ID તરત જ દૂર કરાય છે — કદી સેવ કે અપલોડ નથી થતા.',
  },
  reviewPasteInputLabel: {
    en: 'Bank SMS or payment alert text',
    hi: 'बैंक SMS या पेमेंट अलर्ट टेक्स्ट',
    hg: 'Bank SMS ya payment alert text',
    gu: 'બેંક SMS અથવા પેમેન્ટ એલર્ટ ટેક્સ્ટ',
  },
  reviewCheckBtn: { en: 'Check alert', hi: 'अलर्ट जांचें', hg: 'Alert check karein', gu: 'એલર્ટ તપાસો' },
  reviewClearTextBtn: { en: 'Clear text', hi: 'टेक्स्ट हटाएं', hg: 'Text clear karein', gu: 'ટેક્સ્ટ સાફ કરો' },
  reviewSelectAllLabel: { en: 'Select all', hi: 'सभी चुनें', hg: 'Select all', gu: 'બધું પસંદ કરો' },
  reviewSelectApproveBtn: {
    en: 'Approve selected',
    hi: 'चुने हुए मंज़ूर करें',
    hg: 'Selected Approve karein',
    gu: 'પસંદ કરેલા મંજૂર કરો',
  },
  reviewApproving: { en: 'Approving...', hi: 'सेव हो रहा है...', hg: 'Save ho raha hai...', gu: 'મંજૂર થઈ રહ્યું છે...' },
  reviewClearAllBtn: { en: 'Clear all', hi: 'सभी हटाएं', hg: 'Sab clear karein', gu: 'બધું સાફ કરો' },
  reviewEmptyTitle: {
    en: 'No pending transactions to review',
    hi: 'जांच के लिए कोई पेंडिंग लेन-देन नहीं है',
    hg: 'Review ke liye koi pending transaction nahi hai',
    gu: 'તપાસવા માટે કોઈ બાકી વ્યવહાર નથી',
  },
  reviewEmptyDescWeb: {
    en: 'Paste a bank debit SMS or payment alert above and tap Check alert to preview it before adding an expense.',
    hi: 'ऊपर कोई बैंक डेबिट SMS या पेमेंट अलर्ट पेस्ट करें और खर्च जोड़ने से पहले जांचने के लिए "अलर्ट जांचें" दबाएं।',
    hg: 'Upar bank debit SMS ya payment alert paste karein aur expense add karne se pehle "Alert check karein" dabayein.',
    gu: 'ઉપર બેંક ડેબિટ SMS કે પેમેન્ટ એલર્ટ પેસ્ટ કરો અને ખર્ચ ઉમેરતા પહેલા "એલર્ટ તપાસો" દબાવો.',
  },
  reviewEmptyDescAndroid: {
    en: 'Paste an alert above, or when a clear outgoing payment alert arrives from one of your selected apps, it will appear here for review.',
    hi: 'ऊपर अलर्ट पेस्ट करें, या जब चुने हुए ऐप्स से किसी सफल भुगतान का अलर्ट आएगा तो वह जांच के लिए यहाँ दिखेगा।',
    hg: 'Upar alert paste karein, ya selected apps se clear outgoing payment alert aane par wo yahan review ke liye dikhega.',
    gu: 'ઉપર એલર્ટ પેસ્ટ કરો અથવા પસંદ કરેલી એપ્સમાંથી ચુકવણીનો એલર્ટ આવે ત્યારે તે અહીં તપાસ માટે દેખાશે.',
  },
  reviewUnknownMerchant: {
    en: 'Unknown merchant (tap Edit)',
    hi: 'अज्ञात मर्चेंट (बदलें पर टैप करें)',
    hg: 'Unknown merchant (Edit tap karein)',
    gu: 'અજાણ્યો વેપારી (બદલો પર ટૅપ કરો)',
  },
  reviewMergedBadge: {
    en: 'Merged via verified reference',
    hi: 'वेरिफ़ाइड रेफ़रेंस से मर्ज हुआ',
    hg: 'Verified reference se merge hua',
    gu: 'ચકાસેલા રેફરન્સથી મર્જ થયું',
  },
  reviewPossibleDupBadge: {
    en: 'Possible duplicate',
    hi: 'संभावित डुप्लीकेट',
    hg: 'Possible duplicate',
    gu: 'સંભવિત ડુપ્લિકેટ',
  },
  reviewDupExistingHint: {
    en: 'Matches the amount and date of an existing expense — review before approving.',
    hi: 'यह पहले से सेव खर्च की राशि और तारीख से मिलता है — मंज़ूरी से पहले जांचें।',
    hg: 'Ye existing expense ke amount aur date se match karta hai — approve se pehle review karein.',
    gu: 'આ પહેલેથી સેવ ખર્ચની રકમ અને તારીખ સાથે મેળ ખાય છે — મંજૂર કરતા પહેલા તપાસો.',
  },
  reviewDupPendingHint: {
    en: 'Same amount detected without a matching reference — excluded from Select All until reviewed.',
    hi: 'बिना रेफ़रेंस मैच के यही राशि मिली है — जांचने तक Select All से बाहर रखा गया है।',
    hg: 'Reference match ke bina same amount mila hai — review hone tak Select All se bahar hai.',
    gu: 'રેફરન્સ વગર એ જ રકમ મળી છે — તપાસ સુધી Select All થી બહાર રખાયું છે.',
  },
  reviewConfirmDateBtn: {
    en: 'Confirm date',
    hi: 'तारीख पक्की करें',
    hg: 'Date confirm karein',
    gu: 'તારીખ પાક્કી કરો',
  },
  reviewDupBtn: {
    en: 'Review duplicate',
    hi: 'डुप्लीकेट जांचें',
    hg: 'Duplicate review karein',
    gu: 'ડુપ્લિકેટ તપાસો',
  },
  reviewEditBtn: { en: 'Edit', hi: 'बदलें', hg: 'Edit', gu: 'બદલો' },
  reviewIgnoreBtn: { en: 'Ignore', hi: 'छोड़ें', hg: 'Ignore', gu: 'અવગણો' },
  reviewApproveBtn: { en: 'Approve', hi: 'मंज़ूर करें', hg: 'Approve', gu: 'મંજૂર કરો' },
  reviewSaving: { en: 'Saving...', hi: 'सेव हो रहा है...', hg: 'Save ho raha hai...', gu: 'સેવ થઈ રહ્યું છે...' },
  reviewCloseBtn: { en: 'Close', hi: 'बंद करें', hg: 'Close', gu: 'બંધ કરો' },
  reviewCategoryLabel: { en: 'Category:', hi: 'श्रेणी:', hg: 'Category:', gu: 'શ્રેણી:' },
  reviewDupModalTitle: {
    en: 'Review possible duplicate',
    hi: 'संभावित डुप्लीकेट जांचें',
    hg: 'Possible duplicate review karein',
    gu: 'સંભવિત ડુપ્લિકેટ તપાસો',
  },
  reviewDupCurrentLabel: {
    en: 'Current pending suggestion',
    hi: 'मौजूदा पेंडिंग सुझाव',
    hg: 'Current pending suggestion',
    gu: 'હાલનું બાકી સૂચન',
  },
  reviewDupMatchesLabel: {
    en: 'Matching alert / existing expense',
    hi: 'मिलता-जुलता अलर्ट / सेव खर्च',
    hg: 'Matching alert / existing expense',
    gu: 'મેળ ખાતો એલર્ટ / સેવ ખર્ચ',
  },
  reviewDupKindExpense: {
    en: 'Existing expense',
    hi: 'पहले से सेव खर्च',
    hg: 'Existing expense',
    gu: 'પહેલેથી સેવ ખર્ચ',
  },
  reviewDupKindAlert: {
    en: 'Related pending alert',
    hi: 'संबंधित पेंडिंग अलर्ट',
    hg: 'Related pending alert',
    gu: 'સંબંધિત બાકી એલર્ટ',
  },
  reviewDupNoMatches: {
    en: 'No matching alert or expense found anymore. You can save this separately or ignore it.',
    hi: 'अब कोई मिलता-जुलता अलर्ट या खर्च नहीं है। इसे अलग खर्च के रूप में सेव करें या छोड़ दें।',
    hg: 'Ab koi matching alert ya expense nahi hai. Ise separate save karein ya ignore karein.',
    gu: 'હવે કોઈ મેળ ખાતો એલર્ટ કે ખર્ચ નથી. તમે તેને અલગ ખર્ચ તરીકે સેવ કરી શકો છો અથવા અવગણી શકો છો.',
  },
  reviewIgnoreDupBtn: {
    en: 'Ignore duplicate',
    hi: 'डुप्लीकेट छोड़ें',
    hg: 'Duplicate ignore karein',
    gu: 'ડુપ્લિકેટ અવગણો',
  },
  reviewSaveSeparateBtn: {
    en: 'Save as separate expense',
    hi: 'अलग खर्च के रूप में सेव करें',
    hg: 'Separate expense save karein',
    gu: 'અલગ ખર્ચ તરીકે સેવ કરો',
  },
  reviewEditModalTitle: {
    en: 'Edit Suggestion',
    hi: 'सुझाव बदलें',
    hg: 'Suggestion Edit Karein',
    gu: 'સૂચન બદલો',
  },
  reviewMerchantLabel: {
    en: 'Merchant / Description (leave blank if unknown)',
    hi: 'दुकान / विवरण (पता न हो तो खाली छोड़ें)',
    hg: 'Merchant / Description (pata na ho to blank chhodein)',
    gu: 'વેપારી / વિગત (ખબર ન હોય તો ખાલી છોડો)',
  },
  reviewTxDateLabel: {
    en: 'Transaction Date (IST)',
    hi: 'लेन-देन की तारीख (IST)',
    hg: 'Transaction Date (IST)',
    gu: 'વ્યવહારની તારીખ (IST)',
  },
  reviewUseTodayIst: {
    en: 'Use today (IST)',
    hi: 'आज की तारीख (IST)',
    hg: 'Aaj ki date (IST)',
    gu: 'આજની તારીખ (IST)',
  },
  reviewNotesLabel: {
    en: 'Notes (optional)',
    hi: 'नोट्स (वैकल्पिक)',
    hg: 'Notes (optional)',
    gu: 'નોંધ (વૈકલ્પિક)',
  },
  reviewNotesPlaceholder: {
    en: 'Optional note',
    hi: 'वैकल्पिक नोट',
    hg: 'Optional note',
    gu: 'વૈકલ્પિક નોંધ',
  },
  reviewUpdateBtn: {
    en: 'Save suggestion',
    hi: 'सुझाव सेव करें',
    hg: 'Suggestion save karein',
    gu: 'સૂચન સેવ કરો',
  },
  reviewConfirmDateErr: {
    en: 'Please select a valid transaction date (IST) before approving.',
    hi: 'मंज़ूरी से पहले सही लेन-देन तारीख (IST) चुनें।',
    hg: 'Approve karne se pehle valid transaction date (IST) select karein.',
    gu: 'મંજૂરી પહેલા માન્ય વ્યવહાર તારીખ (IST) પસંદ કરો.',
  },
  reviewUpdatedToast: {
    en: 'Suggestion updated (not yet saved as an expense until approved).',
    hi: 'सुझाव अपडेट हो गया (मंज़ूर करने तक खर्च में सेव नहीं होगा)।',
    hg: 'Suggestion update ho gaya (approve tak expense save nahi hoga).',
    gu: 'સૂચન અપડેટ થયું (મંજૂર ન થાય ત્યાં સુધી ખર્ચ તરીકે સેવ નહીં થાય).',
  },
  reviewClearedToast: {
    en: 'All pending suggestions cleared.',
    hi: 'सभी पेंडिंग सुझाव हटा दिए गए।',
    hg: 'Saare pending suggestions clear ho gaye.',
    gu: 'બધા બાકી સૂચનો સાફ થયા.',
  },
  reviewAlreadySavedToast: {
    en: 'Already saved earlier — removed duplicate suggestion.',
    hi: 'यह पहले ही सेव हो चुका था — डुप्लीकेट सुझाव हटा दिया गया।',
    hg: 'Ye pehle hi save ho chuka tha — duplicate suggestion hata diya.',
    gu: 'આ પહેલેથી સેવ થઈ ચૂક્યું હતું — ડુપ્લિકેટ સૂચન દૂર કરાયું.',
  },
  reviewSaveFailedFallback: {
    en: 'Save failed. Entry stayed in Review Transactions — tap Retry.',
    hi: 'सेव विफल रहा। एंट्री रिव्यू लिस्ट में सुरक्षित है — पुनः प्रयास करें दबाएं।',
    hg: 'Save fail hua. Entry Review list mein safe hai — Retry tap karein.',
    gu: 'સેવ નિષ્ફળ ગયું. એન્ટ્રી રિવ્યૂ સૂચિમાં સુરક્ષિત છે — ફરી પ્રયાસ કરો.',
  },
  udharProtectedNotice: {
    en: 'Linked Udhar entry is locked here to protect balances. Manage or reverse it in Udhar Khata.',
    hi: 'संतुलन सुरक्षित रखने के लिए यह उधार एंट्री यहाँ लॉक है। इसे उधार खाता से बदलें या रिवर्स करें।',
    hg: 'Balance safe rakhne ke liye ye Udhar entry yahan locked hai. Udhar Khata se reverse ya edit karein.',
    gu: 'બેલેન્સ સુરક્ષિત રાખવા આ ઉધાર એન્ટ્રી અહીં લોક છે. તેને ઉધાર ખાતામાંથી મેનેજ અથવા રિવર્સ કરો.',
  },
  manageInUdharBtn: {
    en: 'Manage in Udhar',
    hi: 'उधार खाता में खोलें',
    hg: 'Udhar Khata kholein',
    gu: 'ઉધાર ખાતામાં ખોલો',
  },
  expectedRecurringIncomeLabel: {
    en: 'Expected recurring',
    hi: 'अपेक्षित आवर्ती आय',
    hg: 'Expected recurring',
    gu: 'અપેક્ષિત આવર્તી આવક',
  },
  notYetReceivedShort: {
    en: 'not yet received',
    hi: 'अभी नहीं मिली',
    hg: 'abhi nahi mili',
    gu: 'હજી મળી નથી',
  },
  pendingApprovalsTitle: {
    en: 'Pending Approvals',
    hi: 'पेंडिंग मंज़ूरी',
    hg: 'Pending Approvals',
    gu: 'બાકી મંજૂરીઓ',
  },
  approvalInboxTitle: {
    en: 'Transaction Approval Inbox',
    hi: 'लेन-देन मंज़ूरी इनबॉक्स',
    hg: 'Transaction Approval Inbox',
    gu: 'વ્યવહાર મંજૂરી ઇનબોક્સ',
  },
  approvalInboxDescPending: {
    en: 'Review detected bank & UPI alerts before adding to ledger',
    hi: 'खाते में जोड़ने से पहले बैंक और UPI अलर्ट की जांच करें',
    hg: 'Ledger mein add karne se pehle detected bank aur UPI alerts check karein',
    gu: 'લેજરમાં ઉમેરતા પહેલા બેંક અને UPI એલર્ટ તપાસો',
  },
  approvalInboxDescEmpty: {
    en: 'Paste SMS/UPI alert or review Android detected transactions',
    hi: 'SMS/UPI अलर्ट पेस्ट करें या Android में मिले लेन-देन देखें',
    hg: 'SMS/UPI alert paste karein ya Android detected alerts review karein',
    gu: 'SMS/UPI એલર્ટ પેસ્ટ કરો અથવા Android એલર્ટ તપાસો',
  },
  reportPresetToday: { en: 'Today', hi: 'आज', hg: 'Aaj', gu: 'આજે' },
  reportPresetYesterday: { en: 'Yesterday', hi: 'कल (बीता)', hg: 'Kal', gu: 'ગઈકાલે' },
  reportPresetWeek: { en: 'This Week', hi: 'इस सप्ताह', hg: 'Is Hafte', gu: 'આ અઠવાડિયું' },
  reportPresetLastWeek: { en: 'Last Week', hi: 'पिछला सप्ताह', hg: 'Pichhla Hafta', gu: 'ગયું અઠવાડિયું' },
  reportPresetMonth: { en: 'This Month', hi: 'इस महीने', hg: 'Is Mahine', gu: 'આ મહિનો' },
  reportPresetLastMonth: { en: 'Last Month', hi: 'पिछला महीना', hg: 'Pichhla Mahina', gu: 'ગયો મહિનો' },
  reportPresetFy: { en: 'FY (Apr–Mar)', hi: 'वित्त वर्ष (अप्रैल–मार्च)', hg: 'FY (Apr–Mar)', gu: 'નાણાકીય વર્ષ (એપ્રિલ–માર્ચ)' },
  reportPresetCalYear: { en: 'Calendar Year', hi: 'कैलेंडर वर्ष', hg: 'Calendar Year', gu: 'કેલેન્ડર વર્ષ' },
  reportPresetCustom: { en: 'Custom', hi: 'कस्टम', hg: 'Custom', gu: 'કસ્ટમ' },
  reportDownloadPdf: { en: 'Download PDF', hi: 'PDF डाउनलोड करें', hg: 'Download PDF', gu: 'PDF ડાઉનલોડ કરો' },
  reportSharePdf: { en: 'Share PDF', hi: 'PDF शेयर करें', hg: 'Share PDF', gu: 'PDF શેર કરો' },
  reportPrintPreview: { en: 'Print Preview', hi: 'प्रिंट प्रीव्यू', hg: 'Print Preview', gu: 'પ્રિન્ટ પ્રિવ્યૂ' },
  reportExportXlsx: { en: 'Excel (.xlsx)', hi: 'एक्सेल (.xlsx)', hg: 'Excel (.xlsx)', gu: 'એક્સેલ (.xlsx)' },
  reportShareXlsx: { en: 'Share Excel', hi: 'एक्सेल शेयर करें', hg: 'Share Excel', gu: 'એક્સેલ શેર કરો' },
  reportExportCsv: { en: 'CSV', hi: 'CSV', hg: 'CSV', gu: 'CSV' },
  reportExportJson: { en: 'JSON', hi: 'JSON', hg: 'JSON', gu: 'JSON' },
  reportAllCategories: { en: 'All categories', hi: 'सभी श्रेणियां', hg: 'All categories', gu: 'બધી શ્રેણીઓ' },
  reportAllPayments: { en: 'All payment methods', hi: 'सभी भुगतान तरीके', hg: 'All payment methods', gu: 'ચુકવણીની બધી રીતો' },
  reportIncomeLabel: { en: 'Income', hi: 'आय', hg: 'Income', gu: 'આવક' },
  reportGrossExpense: { en: 'Gross Expense', hi: 'कुल खर्च', hg: 'Gross Expense', gu: 'કુલ ખર્ચ' },
  reportRefunds: { en: 'Refunds', hi: 'रिफ़ंड', hg: 'Refunds', gu: 'રિફંડ' },
  reportNetExpense: { en: 'Net Expense', hi: 'शुद्ध खर्च', hg: 'Net Expense', gu: 'ચોખ્ખો ખર્ચ' },
  reportNetSavings: { en: 'Net Savings', hi: 'शुद्ध बचत', hg: 'Net Savings', gu: 'ચોખ્ખી બચત' },
  reportCashSurplus: { en: 'Cash Surplus', hi: 'नकद अधिशेष', hg: 'Cash Surplus', gu: 'રોકડ વધારો' },
  reportSpendingLimitFloor: {
    en: 'Spending limit used (zero floor)',
    hi: 'खर्च सीमा उपयोग (न्यूनतम 0)',
    hg: 'Spending limit used (zero floor)',
    gu: 'ખર્ચ મર્યાદા વપરાશ (શૂન્ય મર્યાદા)',
  },
  reportTabOverview: { en: 'Overview', hi: 'सारांश', hg: 'Overview', gu: 'સારાંશ' },
  reportTabAccounts: { en: 'Accounts & Udhar', hi: 'खाते और उधार', hg: 'Accounts & Udhar', gu: 'ખાતા અને ઉધાર' },
  reportTabMembers: { en: 'Members & Stores', hi: 'सदस्य व दुकानें', hg: 'Members & Stores', gu: 'સભ્યો અને દુકાનો' },
  reportTabCalendar: { en: 'Expense Calendar', hi: 'खर्च कैलेंडर', hg: 'Expense Calendar', gu: 'ખર્ચ કેલેન્ડર' },
  reportNoExpensesTitle: {
    en: 'No expenses in this period',
    hi: 'इस अवधि में कोई खर्च नहीं है',
    hg: 'Is period mein koi kharcha nahi hai',
    gu: 'આ સમયગાળામાં કોઈ ખર્ચ નથી',
  },
  reportNoExpensesDesc: {
    en: 'Select a wider date range or add transactions to view category & payment details.',
    hi: 'श्रेणी और भुगतान विवरण देखने के लिए बड़ी तारीख चुनें या लेन-देन जोड़ें।',
    hg: 'Category aur payment details dekhne ke liye bada date range select karein ya entry add karein.',
    gu: 'શ્રેણી અને ચુકવણી વિગતો જોવા મોટો સમયગાળો પસંદ કરો અથવા વ્યવહાર ઉમેરો.',
  },
  reportCategoryBreakdown: {
    en: 'Category Breakdown',
    hi: 'श्रेणीवार विवरण',
    hg: 'Category Breakdown',
    gu: 'શ્રેણીવાર વિગત',
  },
  reportPaymentBreakdown: {
    en: 'Payment Method Breakdown',
    hi: 'भुगतान तरीके अनुसार विवरण',
    hg: 'Payment Method Breakdown',
    gu: 'ચુકવણીની રીત મુજબ વિગત',
  },
  reportExpenseCalendar: {
    en: 'Expense Calendar',
    hi: 'खर्च कैलेंडर',
    hg: 'Expense Calendar',
    gu: 'ખર્ચ કેલેન્ડર',
  },
  reportNoCalendarDays: {
    en: 'No expense days recorded in this range.',
    hi: 'इस अवधि में किसी दिन का खर्च दर्ज नहीं है।',
    hg: 'Is range mein koi expense day record nahi hai.',
    gu: 'આ સમયગાળામાં કોઈ ખર્ચનો દિવસ નોંધાયો નથી.',
  },
  reportDateCol: { en: 'Date', hi: 'तारीख', hg: 'Date', gu: 'તારીખ' },
  reportTotalCol: { en: 'Total', hi: 'कुल', hg: 'Total', gu: 'કુલ' },
  reportNetTotal: { en: 'Net Total', hi: 'शुद्ध कुल', hg: 'Net Total', gu: 'ચોખ્ખો કુલ' },
  reportViewCharts: { en: 'View charts', hi: 'चार्ट देखें', hg: 'Charts dekhein', gu: 'ચાર્ટ જુઓ' },
  reportHideCharts: { en: 'Hide charts', hi: 'चार्ट छुपाएं', hg: 'Charts hide karein', gu: 'ચાર્ટ છુપાવો' },
  reportTransfersExcluded: {
    en: 'Transfers (Excluded)',
    hi: 'ट्रांसफर (अलग)',
    hg: 'Transfers (Excluded)',
    gu: 'ટ્રાન્સફર (બાકાત)',
  },
  reportCcPaymentsExcluded: {
    en: 'CC Payments (Excluded)',
    hi: 'CC भुगतान (अलग)',
    hg: 'CC Payments (Excluded)',
    gu: 'CC ચુકવણી (બાકાત)',
  },
  reportUdharReceivable: {
    en: 'Udhar Receivable',
    hi: 'उधार लेना है',
    hg: 'Udhar Lena Hai',
    gu: 'ઉધાર લેવાના',
  },
  reportUdharPayable: {
    en: 'Udhar Payable',
    hi: 'उधार देना है',
    hg: 'Udhar Dena Hai',
    gu: 'ઉધાર દેવાના',
  },
  reportAccountBalances: {
    en: 'Account-wise Balances',
    hi: 'खातेवार बैलेंस',
    hg: 'Account-wise Balances',
    gu: 'ખાતાવાર બેલેન્સ',
  },
  reportMemberSpending: {
    en: 'Family Member Spending',
    hi: 'सदस्यवार खर्च',
    hg: 'Family Member Spending',
    gu: 'પરિવારના સભ્ય મુજબ ખર્ચ',
  },
  reportTopMerchants: {
    en: 'Top Merchants / Descriptions',
    hi: 'प्रमुख दुकानें / विवरण',
    hg: 'Top Merchants / Descriptions',
    gu: 'મુખ્ય દુકાનો / વિગતો',
  },
  udharToCollect: { en: 'To Collect', hi: 'लेना है', hg: 'Lena Hai', gu: 'લેવાના' },
  udharToPay: { en: 'To Pay', hi: 'देना है', hg: 'Dena Hai', gu: 'દેવાના' },
  udharNetPosition: { en: 'Net Position', hi: 'शुद्ध स्थिति', hg: 'Net Balance', gu: 'ચોખ્ખી સ્થિતિ' },
  udharStatementBtn: { en: 'Statement', hi: 'स्टेटमेंट', hg: 'Statement', gu: 'સ્ટેટમેન્ટ' },
  udharShareStatement: {
    en: 'Share Statement',
    hi: 'स्टेटमेंट शेयर करें',
    hg: 'Share Statement',
    gu: 'સ્ટેટમેન્ટ શેર કરો',
  },
  udharCopyText: { en: 'Copy Text', hi: 'टेक्स्ट कॉपी करें', hg: 'Copy Text', gu: 'ટેક્સ્ટ કૉપિ કરો' },
  udharOpeningBalance: {
    en: 'Opening Balance',
    hi: 'प्रारंभिक शेष',
    hg: 'Opening Balance',
    gu: 'શરૂઆતની બાકી',
  },
  udharClosingBalance: {
    en: 'Closing Outstanding',
    hi: 'अंतिम बकाया',
    hg: 'Closing Balance',
    gu: 'અંતિમ બાકી',
  },
  udharRunningBalance: { en: 'Balance', hi: 'बैलेंस', hg: 'Balance', gu: 'બાકી' },
  udharEditEntry: { en: 'Edit Udhar', hi: 'उधार बदलें', hg: 'Edit Udhar', gu: 'ઉધાર બદલો' },
  udharReverseRepayment: {
    en: 'Reverse Repayment',
    hi: 'वापसी रिवर्स करें',
    hg: 'Reverse Repayment',
    gu: 'ચુકવણી રિવર્સ કરો',
  },
  udharHistoryTitle: {
    en: 'Transaction History',
    hi: 'उधार लेन-देन इतिहास',
    hg: 'Udhar History',
    gu: 'ઉધાર વ્યવહાર ઇતિહાસ',
  },
  udharNoHistory: {
    en: 'No transactions in this period.',
    hi: 'इस अवधि में कोई लेन-देन नहीं है।',
    hg: 'Is period mein koi transaction nahi hai.',
    gu: 'આ સમયગાળામાં કોઈ વ્યવહાર નથી.',
  },
  udharGivenLabel: { en: 'Given', hi: 'दिया', hg: 'Diya', gu: 'આપ્યા' },
  udharTakenLabel: { en: 'Taken', hi: 'लिया', hg: 'Liya', gu: 'લીધા' },
  udharReceivedLabel: { en: 'Received', hi: 'मिला', hg: 'Mila', gu: 'મળ્યા' },
  udharRepaidLabel: { en: 'Repaid', hi: 'चुकाया', hg: 'Chukaya', gu: 'ચૂકવ્યા' },
} satisfies Record<string, DictEntry>;

export type TranslationKey = keyof typeof DICT;

export function t(lang: LanguageCode, key: TranslationKey): string {
  const entry = DICT[key] as DictEntry;
  if (lang === 'gu') return entry.gu ?? entry.en;
  return entry[lang] ?? entry.en;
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

  if (lang === 'gu') {
    const greet =
      hour < 12 ? `સુપ્રભાત ${firstName}` : hour < 17 ? `નમસ્તે ${firstName}` : `શુભ સંધ્યા ${firstName}`;
    return {
      title: `${greet} 👋`,
      subtitle: 'બસ બોલો, હિસાબ થઈ ગયો!',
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
  Grocery: { en: 'Grocery', hi: 'राशन', hg: 'Grocery', gu: 'કરિયાણું' },
  Food: { en: 'Food', hi: 'खाना', hg: 'Khana', gu: 'ખાવાનું' },
  Petrol: { en: 'Petrol', hi: 'पेट्रोल', hg: 'Petrol', gu: 'પેટ્રોલ' },
  Fuel: { en: 'Fuel', hi: 'ईंधन', hg: 'Fuel', gu: 'બળતણ' },
  Travel: { en: 'Travel', hi: 'यात्रा', hg: 'Travel', gu: 'મુસાફરી' },
  Shopping: { en: 'Shopping', hi: 'खरीदारी', hg: 'Shopping', gu: 'ખરીદી' },
  Electricity: { en: 'Electricity', hi: 'बिजली', hg: 'Bijli', gu: 'વીજળી' },
  Mobile: { en: 'Mobile', hi: 'मोबाइल', hg: 'Mobile', gu: 'મોબાઇલ' },
  Medicine: { en: 'Medicine', hi: 'दवाई', hg: 'Dawai', gu: 'દવા' },
  Education: { en: 'Education', hi: 'पढ़ाई', hg: 'Padhai', gu: 'શિક્ષણ' },
  Rent: { en: 'Rent', hi: 'किराया', hg: 'Kiraya', gu: 'ભાડું' },
  Entertainment: { en: 'Entertainment', hi: 'मनोरंजन', hg: 'Entertainment', gu: 'મનોરંજન' },
  Health: { en: 'Health', hi: 'सेहत', hg: 'Health', gu: 'આરોગ્ય' },
  EMI: { en: 'EMI', hi: 'ईएमआई (EMI)', hg: 'EMI', gu: 'EMI' },
  Salary: { en: 'Salary', hi: 'वेतन', hg: 'Salary', gu: 'પગાર' },
  Other: { en: 'Other', hi: 'अन्य', hg: 'Other', gu: 'અન્ય' },
};

export function getCategoryLabel(category: string, lang: LanguageCode): string {
  const entry = CATEGORY_TRANSLATIONS[category];
  if (!entry) return category;
  if (lang === 'gu') return entry.gu ?? entry.en;
  return entry[lang] ?? entry.en;
}

const PAYMENT_LABELS: Record<PaymentMethod, DictEntry> = {
  upi: { en: 'UPI', hi: 'यूपीआई', hg: 'UPI', gu: 'UPI' },
  cash: { en: 'Cash', hi: 'नकद', hg: 'Cash', gu: 'રોકડ' },
  card: { en: 'Card', hi: 'कार्ड', hg: 'Card', gu: 'કાર્ડ' },
  netbanking: { en: 'Bank', hi: 'बैंक', hg: 'Bank', gu: 'બેંક' },
  wallet: { en: 'Wallet', hi: 'वॉलेट', hg: 'Wallet', gu: 'વોલેટ' },
  other: { en: 'Other', hi: 'अन्य', hg: 'Other', gu: 'અન્ય' },
};

export function getPaymentMethodLabel(method: PaymentMethod | undefined, lang: LanguageCode): string {
  if (!method) return '';
  const entry = PAYMENT_LABELS[method];
  if (!entry) return method;
  if (lang === 'gu') return entry.gu ?? entry.en;
  return entry[lang] ?? method;
}

export function getHtmlLangTag(lang: LanguageCode): string {
  if (lang === 'hi') return 'hi';
  if (lang === 'gu') return 'gu';
  if (lang === 'hg') return 'hi-Latn';
  return 'en';
}

const PASTE_REJECT_MESSAGES: Record<
  | 'empty'
  | 'otp_ignored'
  | 'refund_ignored'
  | 'request_ignored'
  | 'failed_or_pending'
  | 'incoming_ignored'
  | 'not_outgoing'
  | 'unclear_amount',
  DictEntry
> = {
  empty: {
    en: 'Please paste a bank debit SMS or payment alert first.',
    hi: 'कृपया पहले कोई बैंक डेबिट SMS या पेमेंट अलर्ट पेस्ट करें।',
    hg: 'Please pehle bank debit SMS ya payment alert paste karein.',
    gu: 'કૃપા કરીને પહેલા બેંક ડેબિટ SMS અથવા પેમેન્ટ એલર્ટ પેસ્ટ કરો.',
  },
  otp_ignored: {
    en: 'Ignored and cleared: This looks like an OTP / verification message, not a payment expense.',
    hi: 'छोड़ा गया और हटाया गया: यह OTP / वेरिफ़िकेशन संदेश है, खर्च नहीं।',
    hg: 'Ignore aur clear kiya gaya: Ye OTP / verification message hai, expense nahi.',
    gu: 'અવગણીને સાફ કરાયું: આ OTP / ચકાસણી સંદેશ છે, ખર્ચ નથી.',
  },
  refund_ignored: {
    en: 'Ignored and cleared: Refund / reversal messages are not added as expenses.',
    hi: 'छोड़ा गया और हटाया गया: रिफ़ंड या रिवर्सल संदेश खर्च में नहीं जोड़े जाते।',
    hg: 'Ignore aur clear kiya gaya: Refund / reversal messages expense nahi hote.',
    gu: 'અવગણીને સાફ કરાયું: રિફંડ કે રિવર્સલ સંદેશ ખર્ચમાં ઉમેરાતા નથી.',
  },
  request_ignored: {
    en: 'Ignored and cleared: Payment requests, mandates, or bill reminders are not completed expenses.',
    hi: 'छोड़ा गया और हटाया गया: पेमेंट रिक्वेस्ट, मैंडेट या बिल रिमाइंडर पूर्ण खर्च नहीं हैं।',
    hg: 'Ignore aur clear kiya gaya: Payment request, mandate ya bill reminder complete expense nahi hai.',
    gu: 'અવગણીને સાફ કરાયું: પેમેન્ટ વિનંતી, મેન્ડેટ કે બિલ રિમાઇન્ડર પૂર્ણ ખર્ચ નથી.',
  },
  failed_or_pending: {
    en: 'Ignored and cleared: Failed, declined, or pending alerts are not added as expenses.',
    hi: 'छोड़ा गया और हटाया गया: फ़ेल या पेंडिंग अलर्ट खर्च में नहीं जोड़े जाते।',
    hg: 'Ignore aur clear kiya gaya: Failed, declined ya pending alerts expense mein nahi judte.',
    gu: 'અવગણીને સાફ કરાયું: નિષ્ફળ કે બાકી એલર્ટ ખર્ચમાં ઉમેરાતા નથી.',
  },
  incoming_ignored: {
    en: 'Ignored and cleared: Incoming credit, received, or cashback alerts are not expenses.',
    hi: 'छोड़ा गया और हटाया गया: पैसे आने (क्रेडिट) या कैशबैक अलर्ट खर्च नहीं होते।',
    hg: 'Ignore aur clear kiya gaya: Credit, received ya cashback alerts expense nahi hote.',
    gu: 'અવગણીને સાફ કરાયું: જમા થયેલા પૈસા કે કેશબેક એલર્ટ ખર્ચ નથી.',
  },
  not_outgoing: {
    en: 'Could not detect a clear successful outgoing payment. Use Add Expense for manual entry.',
    hi: 'कोई स्पष्ट सफल भुगतान नहीं मिला। मैनुअल एंट्री के लिए "खर्च जोड़ें" का उपयोग करें।',
    hg: 'Clear outgoing payment nahi mila. Manual entry ke liye Add Expense use karein.',
    gu: 'કોઈ સ્પષ્ટ સફળ ચુકવણી મળી નથી. મેન્યુઅલ એન્ટ્રી માટે "ખર્ચ ઉમેરો" વાપરો.',
  },
  unclear_amount: {
    en: 'Amount is missing or ambiguous. Please check the alert or add it manually.',
    hi: 'राशि गायब या अस्पष्ट है। अलर्ट जांचें या मैनुअल खर्च जोड़ें।',
    hg: 'Amount missing ya unclear hai. Alert check karein ya manually add karein.',
    gu: 'રકમ ગાયબ અથવા અસ્પષ્ટ છે. એલર્ટ તપાસો અથવા મેન્યુઅલી ઉમેરો.',
  },
};

export function getPastedAlertRejectMessage(
  reason: keyof typeof PASTE_REJECT_MESSAGES,
  lang: LanguageCode,
): string {
  const entry = PASTE_REJECT_MESSAGES[reason];
  if (!entry) return PASTE_REJECT_MESSAGES.not_outgoing.en;
  if (lang === 'gu') return entry.gu ?? entry.en;
  return entry[lang] ?? entry.en;
}

export function getApproveErrorMessage(
  code:
    | 'in_progress'
    | 'duplicate_review_required'
    | 'date_confirmation_required'
    | 'invalid_amount'
    | 'save_failed'
    | undefined,
  fallback: string | undefined,
  lang: LanguageCode,
): string {
  switch (code) {
    case 'in_progress':
      return lang === 'hi'
        ? 'मंज़ूरी पहले से चल रही है।'
        : lang === 'gu'
          ? 'મંજૂરી પહેલેથી ચાલુ છે.'
          : lang === 'hg'
            ? 'Approval pehle se chal raha hai.'
            : 'Approval already in progress.';
    case 'duplicate_review_required':
      return lang === 'hi'
        ? 'यह संभावित डुप्लीकेट है — पहले डुप्लीकेट जांचें (छोड़ें या अलग खर्च के रूप में सेव करें)।'
        : lang === 'gu'
          ? 'આ સંભવિત ડુપ્લિકેટ છે — પહેલા તપાસો (અવગણો અથવા અલગ ખર્ચ તરીકે સેવ કરો).'
          : lang === 'hg'
            ? 'Ye possible duplicate hai — pehle review karein (Ignore duplicate ya Separate expense save karein).'
            : fallback || 'Possible duplicate must be reviewed before approving.';
    case 'date_confirmation_required':
      return t(lang, 'reviewConfirmDateErr');
    case 'invalid_amount':
      return t(lang, 'invalidAmountErr');
    default:
      return fallback || t(lang, 'reviewSaveFailedFallback');
  }
}
