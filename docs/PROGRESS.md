# PaisaBachao V2.0 Development Progress

> Brand: **PaisaBachao** — *Har Kharch Mein Bachat*  
> Upgrade started: 2026-12-05

## 1. Existing V1 Analysis & Backup

- **Backup location:** `backup/v1/` (exact copy of original `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.json`, `icon.svg`, `README.md`).
- **Original V1 storage key:** `paisabachao-v1` in `localStorage`:
  - `budget: number` (default `25000`)
  - `expenses: Array<{ name, amount, category, member, date }>`
  - `items: Array<{ id, name, qty }>`
  - `quotes: Array<{ item, store, price, date }>`
  - `fees: Record<string, number>`
  - `offers: Array<{ name, url, expiry }>`
  - `watch: Array<{ name, target, price }>`
  - `plans: Array<{ operator, price, days, data }>`
  - `family: string[]` (default `['Me']`)
  - `lang: 'en' | 'hi' | 'hg'`
- **Original V1 logic preserved & upgraded in V2.0:**
  - Exact subset-enumeration Smart Basket solver (expanded to handle per-store delivery fee, platform fee, discount, minimum order constraints, missing-item warnings, fewest-deliveries vs maximum-savings preference).
  - Savings calculator (`monthlyShopping * savingsRate / 100`, annualized `× 12`).
  - All 8 default categories (`Grocery`, `Rent`, `Electricity`, `Travel`, `EMI`, `Shopping`, `Health`, `Other`) + custom user categories.
  - All 7 core stores (`Amazon`, `Flipkart`, `Blinkit`, `Zepto`, `BigBasket`, `JioMart`, `Local shop`) + custom local stores.
  - Safe URL validation (`http:` / `https:` only) and HTML/XSS protection.
  - Safe, idempotent V1 `localStorage` migration preserving a backup copy (`paisabachao-v1-migrated-backup`).

## 2. Milestone Checklist

- [x] **Milestone 1:** Audit V1 codebase, research official Indian e-commerce & telecom APIs, back up V1 to `backup/v1/`, initialize `docs/PROGRESS.md` & `docs/ARCHITECTURE.md`.
- [x] **Milestone 2:** Scaffold Vite + React + TypeScript + Tailwind CSS + PWA + Vitest + Express backend dependencies.
- [x] **Milestone 3:** Create Supabase PostgreSQL schema (`supabase/migrations/`), strict Row Level Security policies, profile triggers, Storage bucket setup, and Edge Functions (`delete-account`, `export-data`, `price-provider-proxy`).
- [x] **Milestone 4:** Implement Express backend (`server/`) with shared Smart Basket optimizer, modular price provider adapters, recharge official registry, offers filtering, contact endpoint, and account export/delete endpoints.
- [x] **Milestone 5:** Implement Auth (`AuthContext`, Google + Email + Verification + Forgot/Reset Password + Guest Mode + Persistent Session), Onboarding flow, and V1 `localStorage` migration (`migrationV1.ts`).
- [x] **Milestone 6:** Build Public Website (`/`, `/about`, `/contact`, `/privacy`, `/terms`, auth pages) + App Shell (fixed header, collapsible sidebar, mobile bottom nav, dark/light mode, i18n `en`/`hi`/`hg`) + Smart Dashboard + Expense & Budget Manager (recurring, income, category budgets, CSV export, print reports, charts).
- [x] **Milestone 7:** Build Smart Grocery & Shopping Lists, Smart Price Comparison & Smart Basket Optimizer, Local Tesseract.js Bill Scanner, Mobile Recharge Comparison, Offers & Coupons, Wishlist & Price Alerts, Family Budget Management, and Settings/Export/Account Deletion.
- [x] **Milestone 8:** Run unit tests (Vitest), TypeScript typecheck, production build, and live browser UI verification across desktop & mobile viewports.

## 3. Provider & Regulatory Compliance Notes

- **Amazon India:** Official Creators API (OAuth 2.0) requires an approved Associates account with ≥10 qualifying sales in the last 30 days. Adapter is implemented in `server/src/adapters/amazonCreators.ts` behind environment credentials and never fabricates live responses when unconfigured.
- **Flipkart, Blinkit, Zepto, BigBasket, JioMart:** Public real-time consumer pricing APIs are unavailable without enterprise/affiliate-network partnerships. V2.0 does not scrape or bypass anti-bot protections/CAPTCHAs; unconfigured providers fall back transparently to manual/user-verified quotes with `dataSource` and `lastUpdated` metadata.
- **Mobile Recharge (Jio, Airtel, Vi, BSNL):** Direct public catalog APIs are unavailable without commercial aggregators or authorized NPCI Bharat Connect (BBPS) partnerships. V2.0 links directly to official operator recharge pages and clearly separates manually maintained/user-entered plans from live feeds.
