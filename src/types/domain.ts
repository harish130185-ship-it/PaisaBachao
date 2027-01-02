export type LanguageCode = 'en' | 'hi' | 'hg' | 'gu';
export type CurrencyCode = 'INR' | 'USD';
export type ThemeMode = 'light' | 'dark' | 'system';

export type PaymentMethod = 'upi' | 'cash' | 'card' | 'netbanking' | 'wallet' | 'other';
export type TransactionType =
  | 'expense'
  | 'refund'
  | 'transfer'
  | 'goal_contribution'
  | 'loan_given'
  | 'loan_received'
  | 'loan_repayment'
  | 'interest'
  | 'cc_payment';
export type FamilyRole = 'owner' | 'admin' | 'editor' | 'member' | 'viewer' | 'restricted';
export type SyncStatus = 'synced' | 'pending' | 'saved_device' | 'failed';
export type EntrySource =
  | 'manual'
  | 'voice'
  | 'notification'
  | 'ocr'
  | 'paste_alert'
  | 'recurring'
  | 'import';
export type AccountKind =
  | 'cash'
  | 'savings'
  | 'current'
  | 'credit_card'
  | 'wallet'
  | 'asset'
  | 'liability';

export type StoreName =
  | 'Blinkit'
  | 'Zepto'
  | 'Swiggy Instamart'
  | 'JioMart'
  | 'BigBasket'
  | 'DMart'
  | 'Local shop'
  | 'Amazon'
  | 'Flipkart'
  | string;

export const DEFAULT_STORES: string[] = [
  'Blinkit',
  'Zepto',
  'Swiggy Instamart',
  'JioMart',
  'BigBasket',
  'DMart',
  'Local shop',
  'Amazon',
  'Flipkart',
];

export const DEFAULT_CATEGORIES: string[] = [
  'Grocery',
  'Food',
  'Petrol',
  'Travel',
  'Shopping',
  'Electricity',
  'Mobile',
  'Medicine',
  'Education',
  'Rent',
  'Entertainment',
  'Other',
];

export const PAYMENT_METHODS: Array<{ id: PaymentMethod; en: string; hi: string; hg: string; gu: string }> = [
  { id: 'upi', en: 'UPI', hi: 'यूपीआई (UPI)', hg: 'UPI', gu: 'UPI' },
  { id: 'cash', en: 'Cash', hi: 'नकद (Cash)', hg: 'Cash', gu: 'રોકડ (Cash)' },
  { id: 'card', en: 'Card', hi: 'कार्ड (Card)', hg: 'Card', gu: 'કાર્ડ (Card)' },
  { id: 'netbanking', en: 'Bank Transfer', hi: 'बैंक ट्रांसफर', hg: 'Bank Transfer', gu: 'બેંક ટ્રાન્સફર' },
  { id: 'wallet', en: 'Wallet', hi: 'वॉलेट', hg: 'Wallet', gu: 'વોલેટ' },
  { id: 'other', en: 'Other', hi: 'अन्य', hg: 'Other', gu: 'અન્ય' },
];

export const GROCERY_UNITS = [
  'kg',
  'g',
  'L',
  'ml',
  'pack',
  'pcs',
  'dozen',
  'bottle',
  'box',
] as const;

export const COMMON_INDIAN_GROCERIES: Array<{
  name: string;
  unit: string;
  defaultBrand: string;
}> = [
  { name: 'Chakki Fresh Atta', unit: 'kg', defaultBrand: 'Aashirvaad' },
  { name: 'Basmati Rice', unit: 'kg', defaultBrand: 'India Gate' },
  { name: 'Toor Dal', unit: 'kg', defaultBrand: 'Tata Sampann' },
  { name: 'Mustard / Refined Oil', unit: 'L', defaultBrand: 'Fortune' },
  { name: 'Full Cream Milk', unit: 'L', defaultBrand: 'Amul' },
  { name: 'Fresh Paneer', unit: 'g', defaultBrand: 'Amul' },
  { name: 'Iodized Salt', unit: 'kg', defaultBrand: 'Tata Salt' },
  { name: 'CTC Tea Leaves', unit: 'g', defaultBrand: 'Tata Tea' },
  { name: 'Sugar', unit: 'kg', defaultBrand: 'Local / Loose' },
  { name: 'Onions', unit: 'kg', defaultBrand: 'Fresh Produce' },
  { name: 'Tomatoes', unit: 'kg', defaultBrand: 'Fresh Produce' },
  { name: 'Detergent Powder', unit: 'kg', defaultBrand: 'Surf Excel' },
];

export interface NotificationPrefs {
  budgetAlerts: boolean;
  billReminders: boolean;
  priceDrops: boolean;
  emailDigest: boolean;
  pushPermissionAsked?: boolean;
  pushEnabled?: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  preferredLanguage: LanguageCode;
  city: string;
  pinCode: string;
  monthlyBudget: number;
  monthlyIncome: number | null;
  approxGroceryExpense: number | null;
  familySize: number;
  preferredPlatforms: string[];
  currency: CurrencyCode;
  notifications: NotificationPrefs;
  onboardingCompleted: boolean;
  onboardingSkipped: boolean;
  largeTextMode: boolean;
  easyMode: boolean;
  highContrastMode: boolean;
  hideAmounts: boolean;
  voiceGuidance: boolean;
  timezone: string;
  lastPaymentMethod: PaymentMethod;
  monthlyBudgets: Record<string, number>;
  primaryGoals: string[];
  dismissedInsights: string[];
  simpleMode?: boolean;
  quickVoiceSave?: boolean;
  voiceSaveOnCommand?: boolean;
  voiceModeConsent?: boolean;
  favoriteCategories?: string[];
  dashboardSections?: DashboardSectionPrefs;
  themeMode?: ThemeMode;
  updatedAt?: string;
}

export interface DashboardSectionPrefs {
  showSuggestedDailySpend?: boolean;
  showQuickShortcuts?: boolean;
  showPendingApprovals: boolean;
  showQuickCategories: boolean;
  showRecentTransactions: boolean;
  showUpcomingBills: boolean;
  showBachatDost: boolean;
  showActiveGoal: boolean;
}

export interface FinanceAccount {
  id: string;
  name: string;
  kind: AccountKind;
  openingBalance: number;
  creditLimit?: number | null;
  upiEnabled: boolean;
  isDefault?: boolean;
  isArchived?: boolean;
  notes?: string;
  clientMutationId?: string;
  updatedAt?: string;
  syncStatus?: SyncStatus;
}

export interface UdharRepayment {
  id: string;
  amount: number;
  interestAmount?: number;
  date: string;
  accountId?: string | null;
  paymentMethod?: PaymentMethod;
  note?: string;
  linkedExpenseId?: string | null;
  clientMutationId?: string;
}

export interface UdharEntry {
  id: string;
  personName: string;
  direction: 'given' | 'received';
  principalAmount: number;
  repaidAmount: number;
  interestAmount?: number;
  entryDate: string;
  dueDate?: string | null;
  status: 'open' | 'partial' | 'settled';
  accountId?: string | null;
  paymentMethod?: PaymentMethod;
  isHistorical?: boolean;
  notes?: string;
  repayments: UdharRepayment[];
  clientMutationId?: string;
  updatedAt?: string;
  syncStatus?: SyncStatus;
}

export interface RecurringRule {
  id: string;
  description: string;
  amount: number;
  category: string;
  transactionType: 'expense' | 'income' | 'transfer';
  paymentMethod: PaymentMethod;
  accountId?: string | null;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  dayOfMonth?: number | null;
  nextDueDate: string;
  active: boolean;
  notes?: string;
  clientMutationId?: string;
  updatedAt?: string;
  syncStatus?: SyncStatus;
}

export interface BackupSettings {
  connectedEmail: string | null;
  frequency: 'off' | 'daily' | 'weekly' | 'monthly' | 'manual';
  preferredTime: string; // HH:mm in user timezone
  dayOfWeek: number; // 0..6
  dayOfMonth: number; // 1..31
  wifiOnly: boolean;
  timezone: string;
  retentionDaily: number;
  retentionWeekly: number;
  retentionMonthly: number;
  autoCleanup: boolean;
  lastBackupAt: string | null;
  lastBackupSizeBytes: number | null;
  lastBackupStatus: 'verified' | 'failed' | 'in_progress' | null;
  lastBackupError: string | null;
}

export interface BackupHistoryRecord {
  id: string;
  backupScope: 'server_synced' | 'device_local';
  frequencyBucket: 'daily' | 'weekly' | 'monthly' | 'manual';
  fileName: string;
  driveFileId?: string | null;
  sizeBytes: number;
  recordCounts: Record<string, number>;
  checksumSha256: string;
  status: 'verified' | 'failed' | 'deleted';
  errorMessage?: string | null;
  createdAt: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  monthlyLimit: number | null;
  isDefault: boolean;
  clientMutationId?: string;
}

export interface IncomeEntry {
  id: string;
  source: string;
  amount: number;
  frequency: 'monthly' | 'weekly' | 'one-time';
  receivedDate: string;
  paymentMethod?: PaymentMethod;
  notes?: string;
  clientMutationId?: string;
  updatedAt?: string;
}

export interface ExpenseEntry {
  id: string;
  description: string;
  amount: number;
  category: string;
  categoryId?: string | null;
  memberLabel: string;
  date: string;
  visibility: 'private' | 'family';
  familyId?: string | null;
  isRecurring: boolean;
  recurrenceInterval?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
  nextDueDate?: string | null;
  billStoragePath?: string | null;
  notes?: string;
  paymentMethod?: PaymentMethod;
  transactionType?: TransactionType;
  dealSavedAmount?: number;
  billHash?: string | null;
  clientMutationId?: string;
  syncStatus?: SyncStatus;
  accountId?: string | null;
  toAccountId?: string | null;
  merchant?: string;
  personName?: string;
  entrySource?: EntrySource;
  confidenceScore?: number;
  udharEntryId?: string | null;
  time?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GoalTransaction {
  id: string;
  type: 'contribution' | 'withdrawal';
  amount: number;
  date: string;
  note?: string;
}

export interface SavingsGoal {
  id: string;
  title: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string | null;
  status: 'active' | 'completed' | 'paused';
  icon?: string;
  transactions?: GoalTransaction[];
  clientMutationId?: string;
}

export type BillCategory =
  | 'Electricity'
  | 'Water'
  | 'Gas'
  | 'Internet'
  | 'Mobile Recharge'
  | 'School Fees'
  | 'Rent'
  | 'Loan EMI'
  | 'Insurance'
  | 'Credit Card'
  | 'OTT Subscription'
  | 'Custom Reminder';

export interface BillPaymentRecord {
  id: string;
  paidDate: string;
  amount: number;
  expenseId?: string | null;
  installmentKey?: string | null;
}

export interface BillReminder {
  id: string;
  title: string;
  category: BillCategory;
  amount: number;
  dueDate: string;
  frequency: 'one-time' | 'monthly' | 'quarterly' | 'yearly';
  reminderDaysBefore: 7 | 3 | 1 | 0;
  isPaid: boolean;
  lastPaidDate?: string | null;
  lastPaidInstallmentKey?: string | null;
  anchorDayOfMonth?: number | null;
  linkedExpenseId?: string | null;
  notes?: string;
  paymentHistory: BillPaymentRecord[];
  clientMutationId?: string;
  updatedAt?: string;
  syncStatus?: SyncStatus;
}

export interface BillHistoryEntry {
  id: string;
  storeName: string;
  billDate: string;
  totalAmount: number;
  gstAmount?: number;
  discountAmount?: number;
  billHash: string;
  expenseId?: string | null;
  addedToGrocery?: boolean;
  items: Array<{ name: string; quantity: number; unit?: string; rate?: number; price: number }>;
  clientMutationId?: string;
  createdAt: string;
}

export interface ShoppingList {
  id: string;
  name: string;
  isShared: boolean;
  familyId?: string | null;
  clientMutationId?: string;
  createdAt: string;
}

export interface ShoppingItem {
  id: string;
  listId: string;
  name: string;
  quantity: number;
  unit: string;
  preferredBrand?: string;
  isCustom: boolean;
  purchased: boolean;
  localShopPrice?: number | null;
  clientMutationId?: string;
}

export interface StoreConfigItem {
  store: string;
  deliveryFee: number;
  platformFee: number;
  handlingFee?: number;
  minOrderAmount: number;
  freeDeliveryAbove: number | null;
  discountAmount: number;
  couponCode?: string | null;
  couponMinOrder?: number | null;
  couponPercent?: number | null;
  couponMaxDiscount?: number | null;
  membershipFreeDelivery?: boolean;
  membershipNote?: string;
}

export interface PriceQuoteItem {
  id: string;
  itemId: string;
  store: string;
  price: number;
  packQuantity: number;
  packUnit: string;
  pricingMode?: 'pack' | 'loose';
  discountAmount: number;
  inStock: boolean;
  pinCode?: string;
  dataSource: string;
  isVerifiedLive: boolean;
  checkedAt: string;
}

export interface SavedBasketComparison {
  id: string;
  name: string;
  createdAt: string;
  recommendedLabel: string;
  totalPayable: number;
  bestSingleStoreLabel: string | null;
  bestSingleStoreTotal: number | null;
  estimatedSavingsVsBestSingle: number;
  itemCount: number;
  storesSummary: Array<{ store: string; totalPayable: number; items: string[] }>;
  clientMutationId?: string;
}

export interface ProductPriceHistoryEntry {
  id: string;
  itemName: string;
  store: string;
  price: number;
  packQuantity: number;
  packUnit: string;
  dataSource: string;
  clientMutationId?: string;
  checkedAt: string;
}

export interface WishlistPricePoint {
  price: number;
  date: string;
  source: string;
}

export interface WishlistItem {
  id: string;
  name: string;
  storeName?: string;
  productUrl?: string;
  targetPrice: number;
  currentPrice: number;
  priceHistory: WishlistPricePoint[];
  notifyChannel: 'in_app' | 'email' | 'both';
  isPaused: boolean;
  dataSource: string;
  clientMutationId?: string;
  lastCheckedAt: string;
}

export type TelecomOperator = 'Jio' | 'Airtel' | 'Vi' | 'BSNL';

export interface RechargePlan {
  id: string;
  operator: TelecomOperator;
  price: number;
  validityDays: number;
  dailyData: string;
  totalData: string;
  callingBenefits: string;
  smsBenefits: string;
  officialUrl?: string;
  dataSource: string;
  lastVerified: string;
  isUserPlan?: boolean;
  clientMutationId?: string;
}

export type OfferCategory =
  | 'Shopping'
  | 'Grocery'
  | 'Recharge'
  | 'Bank'
  | 'Coupon'
  | 'Gift Card';

export interface OfferEntry {
  id: string;
  title: string;
  category: OfferCategory;
  merchant: string;
  couponCode?: string | null;
  description?: string;
  terms?: string;
  sourceUrl?: string;
  expiryDate?: string | null;
  lastVerifiedDate: string;
  isSponsored: boolean;
  clientMutationId?: string;
}

export interface FamilyMember {
  id: string;
  familyId: string;
  userId?: string | null;
  displayName: string;
  role: FamilyRole;
  allowanceLimit?: number | null;
  joinedAt: string;
}

export interface FamilyInvite {
  id: string;
  familyId: string;
  invitedEmail?: string | null;
  inviteCode: string;
  role: 'admin' | 'editor' | 'member' | 'viewer' | 'restricted';
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
}

export interface FamilyGroup {
  id: string;
  name: string;
  ownerId: string;
  sharedMonthlyBudget: number;
  members: FamilyMember[];
  invites: FamilyInvite[];
}

export interface AppDataState {
  profile: UserProfile;
  categories: ExpenseCategory[];
  incomes: IncomeEntry[];
  expenses: ExpenseEntry[];
  goals: SavingsGoal[];
  billReminders: BillReminder[];
  billHistory: BillHistoryEntry[];
  shoppingLists: ShoppingList[];
  shoppingItems: ShoppingItem[];
  storeConfigs: StoreConfigItem[];
  priceQuotes: PriceQuoteItem[];
  savedComparisons: SavedBasketComparison[];
  priceHistory: ProductPriceHistoryEntry[];
  wishlist: WishlistItem[];
  rechargePlans: RechargePlan[];
  offers: OfferEntry[];
  familyGroup: FamilyGroup | null;
  localFamilyLabels: string[];
  accounts?: FinanceAccount[];
  udharEntries?: UdharEntry[];
  recurringRules?: RecurringRule[];
  merchantCategoryRules?: Record<string, string>;
  backupSettings?: BackupSettings;
  backupHistory?: BackupHistoryRecord[];
}
