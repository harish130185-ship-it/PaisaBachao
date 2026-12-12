# PaisaBachao System Architecture (V3.0)

## 1. Repository Layout
```
d:\PaisaBachao\
├── shared/
│   └── smartBasket.ts          # Canonical Smart Basket optimization & fee/coupon engine
├── server/src/
│   ├── adapters/               # Modular provider adapters (Blinkit, Zepto, Swiggy Instamart, JioMart, BigBasket, DMart, Local, Amazon, Flipkart)
│   ├── routes/                 # /api/health, /api/basket, /api/providers, /api/recharge, /api/offers, /api/contact, /api/account
│   └── lib/                    # supabaseHealth checks & env guards
├── src/
│   ├── styles/design-tokens.css# Centralized CSS custom properties, theme modes, Easy Mode, Large Text, High Contrast
│   ├── lib/
│   │   ├── finance.ts          # Paise integer arithmetic, historical budget lookup, daily limits, FY/date summaries
│   │   ├── nlExpenseParser.ts  # Rule-based English/Hindi/Hinglish transaction parser
│   │   ├── bachatDost.ts       # Rule-based personalized saving advisor engine
│   │   ├── offlineSync.ts      # User-scoped offline cache + idempotent outbox replay + logout cleanup
│   │   ├── guestMigration.ts   # Non-destructive duplicate-filtered Guest-to-Cloud migration preview
│   │   ├── billOcr.ts          # Local Tesseract.js OCR parser + GST/discount + image crop/rotate + SHA-256 hashing
│   │   └── i18n.ts             # Full English, Hindi, and Hinglish translation dictionaries
│   ├── components/
│   │   ├── layout/             # AppShell (responsive 5-tab mobile bar + central Add sheet + grouped desktop sidebar), PublicLayout
│   │   ├── expenses/           # QuickExpenseSheet (5s Add + Smart Type), QuickExpenseForm
│   │   ├── dashboard/          # EasyModeHome (senior-friendly view + optional speech)
│   │   ├── grocery/            # 3-step GroceryCompareWorkspace + Sample Demo banner
│   │   └── charts/             # Lazy-loaded Recharts visualizations
│   └── pages/
│       ├── app/                # DashboardPage, ExpensesPage, GoalsPage, BillsPage, ReportsPage, BillScannerPage, ComparePage, GroceryPage, OffersPage, RechargePage, WishlistPage, FamilyPage, HelpPage, SettingsPage, OnboardingPage
│       └── public/             # LandingPage, AuthPages, AuthCallbackPage, StaticPages
├── supabase/
│   ├── migrations/             # Additive SQL migrations 0001..0005
│   └── functions/              # Edge Functions (delete-account, export-data, price-provider-proxy)
└── public/                     # PWA manifest.json, sw.js (v3 cache), vector app icon
```

## 2. Core Architectural Guarantees
- **Financial Accuracy in Minor Currency Units**: All arithmetic in `src/lib/finance.ts` converts amounts to integer paise (`toPaise` / `fromPaise`) to prevent IEEE-754 floating-point drift. Refunds subtract from net spend, transfers and savings goal deposits remain separate from spend and income, and past months only compute budget-remaining when an explicit historical budget entry exists.
- **Resilient Cloud & Offline Data Flow**: `DataContext` + `storageRepository.ts` hydrate from Supabase when authenticated and fall back gracefully to user-scoped caches or V2 schema columns if `0005_v3_features.sql` has not been executed yet on an external database. Offline edits queue per-user `clientMutationId` entries in `localStorage` and flush without duplicates on `online` events. Signing out clears sensitive authenticated caches while keeping isolated Guest Mode separate.
- **Lazy Code Splitting & Bundle Hygiene**: Route pages, `Recharts` visualization wrappers (`charts-vendor`), `Tesseract.js` OCR engine, and the Smart Basket workspace are dynamically imported so first-paint bundle sizes on budget Android phones remain fast.
