# Supabase & Hosting Setup Guide (PaisaBachao V2.0)

PaisaBachao V2.0 works immediately in **Guest / Local Mode** (including safe migration from V1 `paisabachao-v1` `localStorage`) without any cloud configuration. To enable **multi-user accounts, Google Sign-In, Email Verification, Password Reset, Cloud Sync, Private Bill Storage, and Family Groups**, connect a Supabase project:

## 1. Create Supabase Project & Apply Migrations

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard (or use Supabase CLI) and run the three migration files in order:
   1. `supabase/migrations/0001_core_schema.sql`
   2. `supabase/migrations/0002_shopping_and_catalog.sql`
   3. `supabase/migrations/0003_rls_and_functions.sql`

## 2. Configure Authentication & Google Sign-In

1. Go to **Authentication → Providers → Email**:
   - Enable **Confirm email** for email verification.
2. Go to **Authentication → URL Configuration**:
   - Set **Site URL** to your local dev URL (`http://localhost:5173`) or production Vercel URL.
   - Add Redirect URLs:
     - `http://localhost:5173/auth/callback`
     - `http://localhost:5173/reset-password`
     - `https://<your-domain>/auth/callback`
     - `https://<your-domain>/reset-password`
3. For **Google Sign-In**:
   - Create an OAuth 2.0 Client ID in Google Cloud Console with authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`.
   - Paste Client ID & Client Secret into **Authentication → Providers → Google**.

## 3. Configure Environment Variables

Copy `.env.example` to `.env` and fill in:
- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` (server-side only, used for `DELETE /api/account`).

## 4. Deploy Edge Functions (Optional / Serverless Account Actions)

```bash
supabase functions deploy delete-account
supabase functions deploy export-data
supabase functions deploy price-provider-proxy
```
