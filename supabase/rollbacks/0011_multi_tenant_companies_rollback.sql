-- PaisaBachao Step 2 - Safe Rollback Script for 0011_multi_tenant_companies.sql
--
-- WARNING:
--   * DO NOT RUN IN PRODUCTION unless you intentionally want to remove the multi-tenant
--     company schema and ALL records inside those 8 new Step 2 tables.
--   * NEVER touches existing personal or family tables (profiles, expenses, incomes,
--     finance_accounts, udhar_entries, bill_reminders, savings_goals, family_groups,
--     family_members, family_invites, shopping_lists, etc.).
--   * If real corporate data exists, export a full backup first!
--   * Review in staging/local Postgres before running.

begin;

-- 1. Drop Step 2 RPCs & helpers (reverse dependency order)
drop function if exists public.get_my_company_memberships();
drop function if exists public.get_my_active_company_branding(uuid);
drop function if exists public.leave_company(uuid);
drop function if exists public.accept_company_invitation(text);
drop function if exists public.revoke_company_invitation(uuid);
drop function if exists public.create_company_invitation(uuid, text, text, text, integer);

-- 2. Drop Step 2 tables (CASCADE cleans up triggers, indexes, and RLS policies on ONLY these tables)
drop table if exists public.company_audit_logs cascade;
drop table if exists public.company_invitations cascade;
drop table if exists public.company_features cascade;
drop table if exists public.company_subscriptions cascade;
drop table if exists public.company_members cascade;
drop table if exists public.company_branding cascade;
drop table if exists public.companies cascade;
drop table if exists public.platform_admins cascade;

-- 3. Drop Step 2 trigger functions, audit helper, authorization helpers, and validators
drop function if exists public.tg_audit_company_features();
drop function if exists public.tg_audit_company_subscriptions();
drop function if exists public.tg_audit_company_members();
drop function if exists public.tg_audit_company_branding();
drop function if exists public.tg_audit_companies_update();
drop function if exists public.tg_company_members_employee_limit();
drop function if exists public.tg_company_members_role_guard();
drop function if exists public.tg_companies_write_guard();
drop function if exists public.tg_company_after_insert();
drop function if exists public.write_company_audit_log(uuid, text, text, text, jsonb);
drop function if exists public.is_company_subscription_active(uuid);
drop function if exists public.is_company_writable(uuid);
drop function if exists public.is_company_admin(uuid);
drop function if exists public.is_company_active_member(uuid);
drop function if exists public.is_platform_admin();
drop function if exists public.prevent_audit_log_mutation();
drop function if exists public.tg_set_updated_at();
drop function if exists public.is_valid_brand_image_url(text);
drop function if exists public.is_valid_hex_color(text);

commit;
