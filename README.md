# PaisaBachao V2.0 — *Har Kharch Mein Bachat*

PaisaBachao V2.0 is a full-stack household savings, expense management, grocery comparison, and Smart Basket optimization platform built for Indian families.

> **V1 Backup:** The original static V1 prototype is preserved intact inside [`backup/v1/`](./backup/v1).  
> **Progress & Architecture Docs:** See [`docs/PROGRESS.md`](./docs/PROGRESS.md), [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), and [`docs/SUPABASE_SETUP.md`](./docs/SUPABASE_SETUP.md).

## Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS, Vite, React Router, Recharts, Lucide Icons, Tesseract.js (local in-browser bill OCR), PWA Service Worker
- **Shared Core Domain:** `shared/smartBasket.ts` (exact subset-enumeration Smart Basket optimizer with delivery fees, platform fees, discounts, and minimum order rules)
- **Backend API:** Node.js + Express (`server/src/`) with modular provider adapters (`Amazon Creators API` stub, manual/verified comparison adapters, official telecom links)
- **Database & Auth:** Supabase PostgreSQL + Row Level Security + Auth (Google, Email, Verification, Password Reset) + Private Storage + Edge Functions (`supabase/`)
- **Guest Mode & Safe V1 Migration:** Full offline-capable local mode (`paisabachao-v2-guest`) with safe non-destructive migration of existing `paisabachao-v1` data

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Optional: Copy `.env.example` to `.env` and add your Supabase Project URL and Publishable Key (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SECRET_KEY`). Guest Mode works immediately even without `.env`.
3. Run both Vite web app (`http://localhost:5173`) and Express backend (`http://127.0.0.1:4000`):
   ```bash
   npm run dev
   ```
4. Run unit tests and production build:
   ```bash
   npm test
   npm run build
   ```
   Serve the built production app + API together:
   ```bash
   npm start
   ```
