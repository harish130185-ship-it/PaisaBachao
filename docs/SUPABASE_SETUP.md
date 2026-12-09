# Supabase & Hosting Setup Guide (PaisaBachao V2.0)

PaisaBachao V2.0 works immediately in **Guest / Local Mode** (including safe migration from V1 `paisabachao-v1` `localStorage`) without any cloud configuration. Follow these steps in order to connect your Supabase cloud project using the modern **Publishable API Key (`sb_publishable_...`)**.

## 1. Add Project URL & Publishable Key Locally (`.env`)

1. Open your Supabase Dashboard → **Project Settings → API Keys** (or **Data API** for the Project URL).
2. Copy:
   - **Project URL** (looks like `https://<your-project-ref>.supabase.co`)
   - **Publishable key** (starts with `sb_publishable_...`)
3. Paste them into your local `.env` file (which is excluded from Git by `.gitignore`):
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...

   SUPABASE_URL=https://<your-project-ref>.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
4. **Security rule:** Never put `SUPABASE_SECRET_KEY` (`sb_secret_...`) in any `VITE_*` variable or frontend source file. Keep `SUPABASE_SECRET_KEY` strictly server-side in `.env` (only needed on Express for `DELETE /api/account`).
5. **Legacy alias compatibility:** Existing `.env` setups using `VITE_SUPABASE_ANON_KEY`, `SUPABASE_ANON_KEY`, or server-side `SUPABASE_SERVICE_ROLE_KEY` continue to work automatically as fallback aliases, while `sb_secret_...` keys are always blocked from frontend `VITE_*` variables.

## 2. Run the Four SQL Migrations in Order

Open **SQL Editor → New query** in your Supabase Dashboard and execute each file sequentially:

1. [`supabase/migrations/0001_core_schema.sql`](../supabase/migrations/0001_core_schema.sql)  
   Creates `profiles`, `family_groups`, `family_members`, `family_invites`, `expense_categories`, `incomes`, `expenses`, `savings_goals`, and indexes.
2. [`supabase/migrations/0002_shopping_and_catalog.sql`](../supabase/migrations/0002_shopping_and_catalog.sql)  
   Creates `shopping_lists`, `shopping_items`, `store_configs`, `price_quotes`, `wishlist_items`, `recharge_plans`, `offers`, `bill_records`, and `contact_messages`.
3. [`supabase/migrations/0003_rls_and_functions.sql`](../supabase/migrations/0003_rls_and_functions.sql)  
   Enables Row Level Security (RLS) on every table, creates triggers (`on_auth_user_created`, `on_family_group_created`), creates the `accept_family_invite` RPC, and creates the private `bill-uploads` storage bucket with folder-level RLS policies.
4. [`supabase/migrations/0004_table_grants.sql`](../supabase/migrations/0004_table_grants.sql)  
   Grants explicit `schema`, `table`, `sequence`, and `function` privileges to `authenticated` (all tables, protected by RLS) and `anon` (`offers`/`recharge_plans` read and `contact_messages` insert), avoiding `42501 permission denied for table ...` errors.

## 3. Verify the Live Database Connection

Run the verification script locally (or hit `GET /api/health/supabase` on Express):

```bash
npm run verify:supabase
```

Confirm:
- `configured: true`
- `keyFormat: "publishable"`
- `secretKeyExposedInFrontend: false`
- `authReachable: true` & `restReachable: true`
- `migrationsApplied: true`

## 4. Configure Authentication & Google Sign-In (After Verification Passes)

1. Go to **Authentication → Providers → Email** and enable **Confirm email**.
2. Go to **Authentication → URL Configuration**:
   - Set **Site URL** to your production domain (`https://paisabachao.railplus.in`) or `http://localhost:5173` for local-only testing.
   - Add **Redirect URLs**:
     - `https://paisabachao.railplus.in/auth/callback`
     - `https://paisabachao.railplus.in/reset-password`
     - `http://localhost:5173/auth/callback`
     - `http://localhost:5173/reset-password`
3. For **Google Sign-In**:
   - Create an OAuth 2.0 Client ID in Google Cloud Console with authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`.
   - Enable **Google** in **Authentication → Providers → Google** and paste Client ID & Client Secret.

## 5. Vercel Production Environment & SPA Rewrites

1. [`vercel.json`](../vercel.json) configures SPA rewrites for `/login`, `/auth/callback`, `/reset-password`, and `/app/*` while keeping `/api/*` and static files excluded from the HTML fallback.
2. In Vercel Project Settings → **Environment Variables (Production)**, set:
   - `VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`
   - Never put `sb_secret_...` or `service_role` keys in any `VITE_*` variable.
3. **Important:** After adding or changing `VITE_*` environment variables in Vercel, trigger a fresh **Production rebuild / redeploy** so Vite bakes the updated publishable keys into the client bundle.

## 5. Deploy Edge Functions (Optional / Serverless Account Actions)

```bash
supabase functions deploy delete-account
supabase functions deploy export-data
supabase functions deploy price-provider-proxy
```
