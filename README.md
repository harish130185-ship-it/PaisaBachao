# PaisaBachao V3.0 — Har Kharch Mein Bachat

An approachable, calm, multilingual (**English**, **हिन्दी**, **Hinglish**) daily savings and household finance companion built specifically for Indian individuals and families.

> **Honest Architecture Guarantee**: PaisaBachao never displays fabricated savings, fake live grocery prices, fake bank alerts, or paid-API "AI" claims. Price sources are explicitly labeled (`Live verified price`, `User-entered price`, `Previous bill price`, `Sample price`, `Outdated price`), historical budgets are never overwritten by today's budget when unrecorded, and personal data stays isolated per user and family group via Supabase Row-Level Security.

---

## Core V3.0 Features

### 1. Calm V3 Home & Easy Mode (*Aasaan Mode*)
- **Budget Hero Card**: Immediate view of monthly remaining budget, spent vs budget progress bar, remaining days in month (inclusive of today in `Asia/Kolkata`), and calculated daily spending limit.
- **4 Primary Quick Actions**: *Add Expense*, *Compare Grocery*, *Scan Bill*, and *Add Income*.
- **5-Destination Mobile Navigation**: `Home | Expenses | (+) Add | Compare | More`, plus a grouped desktop sidebar (`My Money`, `Smart Shopping`, `Family`, `Settings`).
- **Accessibility First**: Dark Mode, Light Mode, System Default, Large Text Mode (`18–20px` body scaling), High Contrast Mode, reduced-motion support, and **Easy Mode** (*Aasaan Mode*) with optional Web Speech summary readout.

### 2. 5-Second Expense Entry & Natural Language Parser
- **Quick Add Bottom Sheet** (`QuickExpenseSheet`): Auto-focused ₹ amount field, numeric mobile keyboard (`inputmode="decimal"`), quick chips (`₹50`, `₹100`, `₹200`, `₹500`, `₹1000`), 12 recognizable Indian categories, payment method memory (`UPI`, `Cash`, `Card`, `Bank`), duplicate-submission lock, and one-tap **Undo**.
- **Rule-Based Conversational Parser** (`src/lib/nlExpenseParser.ts`): Parses English, Hindi, and Hinglish without paid AI APIs — e.g. `"Aaj petrol mein 500 kharch kiye"`, `"Kal doodh 60 aur sabji 120"`, `"Salary 35000 receive hui"`, `"12 December ko medicine 450 UPI"` — always showing an editable confirmation preview before saving and asking for clarification on ambiguous inputs.

### 3. Intelligent Personal Savings (*Bachat Dost*)
- **Rule-Based Advisor** (`src/lib/bachatDost.ts`): Compares equivalent periods month-over-month, flags potential duplicate entries, warns on budget pace (>85%), surfaces upcoming bills, shows grocery savings opportunities, and explains every calculation source cleanly with a dismiss action.
- **Saving Goals** (`/app/goals`): Goal templates (*New Mobile*, *Bike / Scooter*, *Family Trip*, *Emergency Fund*, *Education*, *Festival Shopping*, *Custom Goal*), target dates, monthly saving pace calculation, deposit/withdrawal ledger, separated cleanly from income and expenses.
- **Bills & Reminders** (`/app/bills`): Track Electricity, Water, Gas, Internet, Mobile, School Fees, Rent, EMI, Insurance, Credit Card, and OTT due dates with 7/3/1/same-day reminder windows and duplicate-safe "Mark Paid -> Add Expense" workflow.
- **Reports & Financial Accuracy** (`/app/reports`): Strict separation of *Income*, *Net Expenses* (with refunds subtracted), *Net Balance*, *Remaining Budget*, *Transfers* (excluded from spend), *Goal Contributions*, *Actual Recorded Deal Savings*, and *Potential Basket Savings*. Supports Today, This Week, This Month, Last Month, Indian Financial Year (Apr–Mar), Custom Range, lazy-loaded Recharts visuals + accessible HTML data tables, Print/PDF, and formula-safe CSV export.

### 4. Smart Basket Grocery Optimization & Bill Scanner
- **3-Step Guided Smart Basket** (`/app/compare`): Supports Blinkit, Zepto, Swiggy Instamart, JioMart, BigBasket, DMart, and Local kirana shops.
- **Mathematical Engine** (`shared/smartBasket.ts`): Handles pack vs loose pricing (`pricingMode: 'pack' | 'loose'`), unit normalization (`kg`/`g`/`L`/`ml`/`piece`/`pack`), delivery charges, platform & handling fees, conditional coupons (`minOrder`, `percent`, `maxDiscount`), store membership free-delivery waivers, and branch-and-bound multi-store optimization — never treating incomplete stores or missing items as complete baskets. Outputs **1. Lowest Total Price**, **2. Best Single-Store Option**, and **3. Best Multi-Store Option**.
- **Smart Bill Scanner** (`/app/scanner`): Client-side image rotate (90° increments), top/bottom crop, canvas compression, lazy-loaded local Tesseract.js OCR extraction (shop name, invoice date, GST, discount, items, quantities, rates), SHA-256 duplicate bill warnings, editable review grid, and non-double-counting save options.

### 5. Family Wallet, Offline Sync & PWA
- **Family Roles & Isolation** (`/app/family`): Supports `owner`, `admin`, `member`, and `restricted` roles with Supabase RLS (`supabase/migrations/0005_v3_features.sql`), member contribution breakdowns, shared grocery lists, private transaction protection, and an isolated **Kids Pocket Money Demo** experience.
- **Offline Outbox & Guest Mode**: Works immediately in Guest Mode; authenticated accounts queue offline expense edits into user-isolated `localStorage` outboxes with idempotent `clientMutationId` replay on reconnect, sensitive cache cleanup on sign-out, and preview-based duplicate-free Guest-to-Cloud migration.

---

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS 3.4, Lucide Icons, Recharts 2.15 (lazy-loaded), Tesseract.js 6 (lazy-loaded)
- **Backend / API**: Node.js + Express 4 + Zod (TypeScript)
- **Database & Auth**: Supabase (`PostgreSQL`, Auth Google/Email/PKCE, Row-Level Security, Storage, Edge Functions)
- **Testing**: Vitest 3.2 (unit/domain/sync tests) + Playwright/axe-core E2E & accessibility verification

---

## Local Setup & Scripts

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (copy `.env.example` to `.env`):
   - `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (publishable anon key only — **never** expose service-role keys in frontend `VITE_*` variables)
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, optional server `PORT` (default `4000`)
   - See [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) for SQL migrations `0001` through `0005`.
3. Development & verification commands:
   ```bash
   npm run dev              # Runs API (port 4000) and Vite client (port 5173)
   npm run typecheck        # Typechecks frontend, shared engine, and Express server
   npm test                 # Runs Vitest suite across all test modules
   npm run build            # Compiles TypeScript + builds Vite production assets
   npm start                # Starts production Express server serving dist/ + /api/*
   npm run verify:supabase  # Verifies live Supabase Auth/REST & RLS safety
   ```

---

## Key Documentation
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Supabase Setup & Migrations](docs/SUPABASE_SETUP.md)
- [Upgrade Progress & Audit Log](docs/PROGRESS.md)
