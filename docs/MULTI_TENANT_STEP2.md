# PaisaBachao Step 2 — Multi-Tenant Company Database Foundation & Enterprise Data Isolation

> **Status:** Foundation complete — **NOT executed on production Supabase**.  
> **Migration:** [`supabase/migrations/0011_multi_tenant_companies.sql`](../supabase/migrations/0011_multi_tenant_companies.sql)  
> **Rollback:** [`supabase/rollbacks/0011_multi_tenant_companies_rollback.sql`](../supabase/rollbacks/0011_multi_tenant_companies_rollback.sql)  
> **Security Test Suite:** [`supabase/tests/0011_multi_tenant_rls_security.sql`](../supabase/tests/0011_multi_tenant_rls_security.sql)

Existing personal and family tables (`profiles`, `expenses`, `incomes`, `finance_accounts`, `udhar_entries`, `bill_reminders`, `savings_goals`, `family_groups`, `family_members`, `family_invites`, `shopping_lists`, `shopping_items`, `backup_oauth_tokens`, etc.) are **completely untouched**.

---

## 1. Database Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS["auth.users (existing)"] ||--o| PLATFORM_ADMINS["platform_admins"]
    AUTH_USERS ||--o{ COMPANY_MEMBERS["company_members"]
    AUTH_USERS ||--o{ COMPANIES["companies (created_by)"]
    AUTH_USERS ||--o{ COMPANY_AUDIT_LOGS["company_audit_logs (actor_user_id)"]
    AUTH_USERS ||--o| PROFILES["profiles (existing - untouched)"]

    COMPANIES ||--|| COMPANY_BRANDING["company_branding"]
    COMPANIES ||--o| COMPANY_SUBSCRIPTIONS["company_subscriptions"]
    COMPANIES ||--o{ COMPANY_FEATURES["company_features"]
    COMPANIES ||--o{ COMPANY_MEMBERS["company_members"]
    COMPANIES ||--o{ COMPANY_INVITATIONS["company_invitations"]
    COMPANIES ||--o{ COMPANY_AUDIT_LOGS["company_audit_logs"]

    COMPANIES {
        uuid id PK
        text company_code "UNIQUE (case-insensitive)"
        text company_name
        text display_name
        text status "draft|active|suspended|archived"
        text timezone "default Asia/Kolkata"
        text default_language "en|hi|hg|gu"
    }

    COMPANY_BRANDING {
        uuid company_id PK,FK
        text app_name
        text display_name
        text theme_id "8 Step-1 presets"
        text primary_color "validated hex"
        text branding_mode "PERSONAL|CO_BRANDED|WHITE_LABEL"
        boolean show_powered_by
    }

    COMPANY_MEMBERS {
        uuid id PK
        uuid company_id FK
        uuid user_id FK
        text employee_code "UNIQUE per company (CI) when set"
        text role "company_admin|employee"
        text status "invited|active|suspended|left"
    }

    PLATFORM_ADMINS {
        uuid user_id PK,FK
        text role "super_admin|platform_admin"
        boolean is_active
        timestamptz revoked_at
    }

    COMPANY_SUBSCRIPTIONS {
        uuid id PK
        uuid company_id PK_UNIQUE,FK
        text plan "trial|basic|professional|enterprise"
        text billing_cycle "monthly|yearly"
        integer employee_limit "enforced FOR UPDATE"
        text subscription_status "trialing|active|past_due|expired|canceled"
        timestamptz expiry_date
    }

    COMPANY_FEATURES {
        uuid id PK
        uuid company_id FK
        text feature_key "10 seeded + extensible"
        boolean is_enabled
        jsonb config
    }

    COMPANY_INVITATIONS {
        uuid id PK
        uuid company_id FK
        text invited_email
        text invited_role "company_admin|employee"
        text invitation_token_hash "SHA-256 hex ONLY"
        timestamptz expires_at
        text status "pending|accepted|revoked|expired"
    }

    COMPANY_AUDIT_LOGS {
        uuid id PK
        uuid company_id FK
        uuid actor_user_id FK
        text actor_role
        text action "append-only"
        jsonb metadata "sanitized keys only"
    }
```

> **Note:** No `company_id` column is added to any existing personal or family financial table. Corporate membership and personal/family data ownership remain strictly independent.

---

## 2. RLS Permission Matrix

| Table | `anon` | Personal User | Active Employee (Own Co.) | Suspended / Former Employee | Company Admin (Own Co.) | Platform Admin | `service_role` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `platform_admins` | Deny | Deny (0 rows) | Deny (0 rows) | Deny (0 rows) | Deny (0 rows) | SELECT self/active | ALL |
| `companies` | Deny | Deny | SELECT (`active` only) | Deny | SELECT (`draft`/`active`/`suspended`), UPDATE (`draft`/`active`; no `status`/`company_code`/`created_by` change) | SELECT, INSERT, UPDATE | ALL |
| `company_branding` | Deny | Deny | SELECT (`active` only) | Deny | SELECT, UPDATE (`draft`/`active` only) | SELECT, INSERT, UPDATE | ALL |
| `company_members` | Deny | SELECT own (0 rows) | SELECT own row only | SELECT own row only (status check) | SELECT own co.; UPDATE `employee` `status`/`employee_code` only (`draft`/`active`); no role changes, no direct INSERT | SELECT, INSERT, UPDATE | ALL |
| `company_subscriptions` | Deny | Deny | Deny | Deny | SELECT own co. (read-only) | SELECT, INSERT, UPDATE | ALL |
| `company_features` | Deny | Deny | SELECT own `active` co. | Deny | SELECT own co. (read-only) | SELECT, INSERT, UPDATE | ALL |
| `company_invitations` | Deny | Deny | Deny | Deny | SELECT safe cols only (no `invitation_token_hash`); create/revoke `employee` invites via RPC (`draft`/`active`) | SELECT safe cols; create/revoke any role via RPC | ALL |
| `company_audit_logs` | Deny | Deny | Deny | Deny | SELECT own co. only (read-only) | SELECT all (read-only) | SELECT, INSERT (no UPDATE/DELETE) |
| **Existing personal/family tables** (`expenses`, `incomes`, `udhar_entries`, `bill_reminders`, `finance_accounts`, `profiles`, `family_*`, etc.) | Deny | Own / family only (unchanged) | Own / family only (unchanged) | Own / family only (unchanged) | **NO access** to employee records | **NO access** to user records | Existing server ops only |

### Secure RPC Execution Rules
- `accept_company_invitation(p_raw_token)`: hashes raw token with SHA-256, checks `status = 'pending'`, unexpired, JWT email match, `companies.status = 'active'`, active subscription, rejects suspended members, locks company row `FOR UPDATE`, enforces `employee_limit`, marks invite `accepted` (single-use).
- `create_company_invitation(...)`: requires Platform Admin or writable Company Admin (`employee` role only), active subscription, available seat capacity, returns raw token **once**, persists **only** SHA-256 hash.
- `revoke_company_invitation(p_invitation_id)`: revokes pending invites with authorization check.
- `leave_company(p_company_id)`: voluntary offboarding; marks `status = 'left'`, sets `left_at = now()`, immediately revokes corporate access/branding while keeping the user's login and 100% of personal/family data intact.
- `get_my_active_company_branding(p_company_id)`: returns `NULL` unless membership is `active`, company is `active`, subscription is active/unexpired, and `custom_branding` feature is enabled.
- `get_my_company_memberships()`: returns only the caller's own active memberships and enabled feature keys.
- **No `company_code` join path exists** anywhere in SQL or TypeScript.
- **Column-level `GRANT`** excludes `invitation_token_hash` from `authenticated` — query `COMPANY_INVITATION_SAFE_COLUMNS` instead of `select('*')`.

---

## 3. Initial Platform Admin (Super Admin) Provisioning Procedure

Never hardcode credentials, emails, passwords, or service-role keys in source files or migrations.

1. Have the designated operator sign up through standard Supabase Auth (with MFA / strong password enabled in Supabase Auth settings).
2. Copy their exact `auth.users.id` UUID from **Supabase Dashboard → Authentication → Users**.
3. In **Supabase Dashboard → SQL Editor** (running as the privileged `postgres` role), execute manually — replacing `<OPERATOR_AUTH_USER_UUID>` with the real UUID:

```sql
insert into public.platform_admins (user_id, role, is_active, notes)
values (
  '<OPERATOR_AUTH_USER_UUID>'::uuid,
  'super_admin',
  true,
  'Initial platform operator provisioned via SQL Editor'
)
on conflict (user_id) do update
set
  role = excluded.role,
  is_active = true,
  revoked_at = null,
  notes = excluded.notes;
```

4. To revoke a Platform Admin later (never delete audit history):

```sql
update public.platform_admins
set is_active = false, revoked_at = now()
where user_id = '<OPERATOR_AUTH_USER_UUID>'::uuid;
```

---

## 4. Migration Execution Instructions (Staging First!)

1. **Take a full database backup / snapshot** in Supabase before applying any migration.
2. Confirm migrations `0001`–`0010` are already applied on the target environment.
3. Open **Staging / Test Supabase → SQL Editor** (or run via your Supabase CLI migration pipeline pointing strictly to a local/staging project).
4. Execute `supabase/migrations/0011_multi_tenant_companies.sql` once.
5. Run the isolated security test suite (wrapped in `BEGIN ... ROLLBACK`, leaves zero rows):
   ```sql
   -- Paste and run supabase/tests/0011_multi_tenant_rls_security.sql ONLY in local/staging!
   ```
   Confirm the NOTICE log prints:
   `ALL STEP 2 RLS & SECURITY CHECKS PASSED (transaction rolling back now)`
6. Run the read-only verification queries below.
7. Only after staging sign-off, apply `0011_multi_tenant_companies.sql` to production during a controlled maintenance window. **Do not** run `0011_multi_tenant_rls_security.sql` on production.
8. Keep `createVerifiedCompanyBrandSource` **disabled by default** in frontend code until Step 2 migration and staging verification are approved.

---

## 5. Verification SQL Queries (Read-Only)

```sql
-- 1. Confirm all 8 new tables exist and have RLS enabled
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'platform_admins', 'companies', 'company_branding', 'company_members',
    'company_subscriptions', 'company_features', 'company_invitations', 'company_audit_logs'
  )
order by tablename;

-- 2. Confirm anon has ZERO privileges on all 8 new tables
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'PUBLIC')
  and table_name in (
    'platform_admins', 'companies', 'company_branding', 'company_members',
    'company_subscriptions', 'company_features', 'company_invitations', 'company_audit_logs'
  );

-- 3. Confirm invitation_token_hash is NOT readable by authenticated
select column_name, grantee, privilege_type
from information_schema.role_column_grants
where table_schema = 'public'
  and table_name = 'company_invitations'
  and column_name = 'invitation_token_hash'
  and grantee in ('anon', 'authenticated', 'PUBLIC');

-- 4. Confirm all Step 2 indexes exist
select tablename, indexname
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'platform_admins', 'companies', 'company_branding', 'company_members',
    'company_subscriptions', 'company_features', 'company_invitations', 'company_audit_logs'
  )
order by tablename, indexname;

-- 5. Confirm zero existing financial tables received company_id or extra policies
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and column_name = 'company_id'
order by table_name;
```

---

## 6. Safe Rollback Instructions

If you need to revert Step 2 **before** any real company data exists (or after exporting a backup):

1. Export any rows in the 8 Step 2 tables if needed.
2. Execute `supabase/rollbacks/0011_multi_tenant_companies_rollback.sql`.
3. Verify existing personal/family tables remain untouched (`profiles`, `expenses`, `incomes`, `udhar_entries`, `bill_reminders`, `family_groups`, `family_members`, etc.).

---

## 7. Known Limitations (Step 2 Scope)

- Live PostgreSQL / Supabase execution of `0011_multi_tenant_companies.sql` and `0011_multi_tenant_rls_security.sql` could not be executed directly in this local Windows environment because `supabase`, `psql`, `docker`, and `initdb` are not installed.
- Super Admin UI, Company Admin UI, invitation delivery emails, payment gateway billing, and enabling `companyBrandSource` in `App.tsx` are intentionally deferred to Step 3+.
- `pgcrypto` `digest()` / `gen_random_bytes()` relies on the `pgcrypto` extension (already enabled by `0001_core_schema.sql`).
