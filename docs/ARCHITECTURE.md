# PaisaBachao V2.0 Architecture

## Stack Overview

- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS + React Router + Lucide Icons + Recharts + Tesseract.js (local OCR) + PWA Service Worker.
- **Shared Core Domain:** `shared/smartBasket.ts` (pure TypeScript optimizer shared identically between frontend UI, Node/Express backend, and Vitest test suite).
- **Backend API:** Node.js + Express + TypeScript (`server/`) providing `/api/health`, `/api/providers/*`, `/api/basket/optimize`, `/api/recharge/operators`, `/api/offers/public`, `/api/contact`, and `/api/account/*` (verified against Supabase JWTs when Supabase is configured).
- **Database & Auth:** Supabase (PostgreSQL + Auth + RLS + Private Storage for optional saved bills + Deno Edge Functions in `supabase/functions/`).
- **Guest & Offline Mode:** Unified repository abstraction (`src/lib/storageRepository.ts`) backed by `localStorage` (`paisabachao-v2-guest`) with automatic detection & safe one-click migration of V1 (`paisabachao-v1`) data.

## Core Design Principles

1. **Truthful Savings & Pricing:** Actual recorded savings (`income - expenses` / goal contributions / recorded under-budget) are strictly separated from estimated opportunities (Smart Basket savings or calculator projections). Prices always display their source (`Manual`, `Local Shop`, `Curated Reference`, or `Authorized API`) and last updated timestamp.
2. **Privacy & Security:** Bill OCR executes locally in the user's browser via `tesseract.js`; bill images are only stored privately when explicitly opted in. Family sharing is enforced at the database layer via PostgreSQL Row Level Security (`owner` vs `member` roles, `visibility = 'family' | 'private'`).
3. **Accessibility:** Readable typography (16px+ base), >=44px touch targets, explicit labels, light & dark modes, and multilingual UI (`English`, `हिंदी`, `Hinglish`) tailored for both non-technical users and senior citizens.
