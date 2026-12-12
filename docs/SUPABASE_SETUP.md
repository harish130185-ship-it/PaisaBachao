# Supabase Setup & Migration Guide

## 1. Environment Variables
Create `.env` from `.env.example` (never commit `.env` or expose service-role keys in `VITE_*` variables):

- `VITE_SUPABASE_URL` — Project API URL (`https://<project-ref>.supabase.co`)
- `VITE_SUPABASE_ANON_KEY` — Publishable / anon public key
- `SUPABASE_URL` — Project API URL (backend)
- `SUPABASE_ANON_KEY` — Anon key (backend)
- `PORT` — Express server port (default `4000`)

Optional backend-only credentials (never exposed in client code):
- `SUPABASE_SERVICE_ROLE_KEY` — Admin / cleanup tooling only
- `AMAZON_CREATORS_*` — Authorized live retail pricing provider credentials

## 2. Database Migrations (Additive & Idempotent)
Run the SQL files inside `supabase/migrations/` in numeric order using **Supabase Dashboard -> SQL Editor** or Supabase CLI (`supabase db push`):

1. `0001_core_schema.sql` — Core tables (`profiles`, `categories`, `expenses`, `incomes`, `budgets`, `savings_goals`, `shopping_items`, `store_configs`, `price_quotes`, `wishlist_items`, `recharge_plans`, `offers`, `families`, `family_members`, `family_invites`).
2. `0002_rls_policies.sql` — Row-Level Security enforcing user ownership and family permissions.
3. `0003_storage_buckets.sql` — Private `receipts` bucket policies for scanned bills.
4. `0004_table_grants.sql` — Schema/table `GRANT` statements for `anon` and `authenticated` roles (required so logged-in users and public offers queries do not hit `42501` permission denied).
5. `0005_v3_features.sql` — V3 additive migration:
   - Adds V3 columns to `profiles` (`monthly_budgets_json`, `primary_goals_json`, `large_text_mode`, `easy_mode`, `high_contrast_mode`, `hide_amounts`, `voice_guidance`, `last_payment_method`), `expenses` (`payment_method`, `transaction_type`, `deal_saved_amount`, `bill_hash`, `client_mutation_id`), `savings_goals` (`goal_icon`, `contributions_json`), `price_quotes` (`pricing_mode`), `store_configs` (`handling_fee`, coupon fields, membership waiver).
   - Creates `bill_reminders` and `saved_basket_comparisons` tables with owner RLS.
   - Expands `family_members` and `family_invites` role constraints to `owner | admin | member | restricted`.
   - Applies explicit `GRANT` permissions for `authenticated` and `service_role`.

> **Backward Compatibility**: Until `0004` and `0005` are executed on your Supabase instance, PaisaBachao V3 automatically falls back to V2 column projections and user-scoped local preferences so users never hit fatal load/save errors.

## 3. Verifying Your Configuration
Run:
```bash
npm run verify:supabase
```
Expected checks: `configured: true`, `secretKeyExposedInFrontend: false`, `authReachable: true`, `restReachable: true`.

## 4. Google (Gmail) OAuth & Redirect URL Configuration
PaisaBachao passes `redirectTo: `${window.location.origin}/auth/callback`` from `src/context/AuthContext.tsx` (there is no hardcoded `localhost` in frontend auth code). If Google login redirects back to `http://localhost:3000` (or another `localhost` URL), Supabase is rejecting `redirectTo` because the active origin is not allowlisted and falling back to its default **Site URL**.

Configure **Supabase Dashboard -> Authentication -> URL Configuration**:
1. **Site URL**: Set to your live production domain (e.g. `https://<your-app>.vercel.app`, without a trailing slash) instead of `http://localhost:3000`.
2. **Redirect URLs**: Add all allowed origins with wildcard paths so both production and local dev work:
   - `https://<your-app>.vercel.app/**` (or specifically `/auth/callback` and `/reset-password`)
   - `https://<your-project>-*.vercel.app/**` (optional, for Vercel preview URLs)
   - `http://localhost:5173/**` (Vite dev server)
   - `http://localhost:4173/**` (`npm run preview`)
   - `http://localhost:4000/**` (`npm start`)
3. **Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client**:
   - Ensure **Authorized redirect URIs** contains `https://<project-ref>.supabase.co/auth/v1/callback`.
