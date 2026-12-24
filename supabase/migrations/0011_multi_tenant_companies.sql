-- PaisaBachao Step 2 - Multi-Tenant Company Database Foundation & Enterprise Data Isolation
-- Run in Supabase SQL Editor or migration pipeline AFTER 0001-0010.
--
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: NEVER modifies, drops, or truncates any existing table.
--   * NEVER alters existing personal or family tables (profiles, expenses, incomes, finance_accounts,
--     udhar_entries, bill_reminders, savings_goals, family_groups, family_members, family_invites, etc.).
--   * Deny-by-default Row Level Security (RLS) on every new table.
--   * Zero client-side access for anon users; zero service_role exposure; zero self-promotion paths.
--   * Company membership NEVER grants access to personal or family financial records.
--   * Subscription expiry or leaving a company NEVER deletes or blocks personal/family data or login.
--   * Does NOT execute against production automatically; review & apply manually in staging first.

create extension if not exists "pgcrypto";

-- =============================================================================
-- 1. IMMUTABLE VALIDATION & TIMESTAMP HELPERS
-- =============================================================================

create or replace function public.is_valid_hex_color(p_value text)
returns boolean
language sql
immutable
as $$
  select p_value is not null and p_value ~ '^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$';
$$;

create or replace function public.is_valid_brand_image_url(p_value text)
returns boolean
language sql
immutable
as $$
  select
    p_value is null
    or (
      char_length(p_value) between 1 and 16384
      and p_value !~* '(<script|javascript:|vbscript:|onerror=|onload=|data:text/html)'
      and (
        p_value ~* '^https://[^\s]+$'
        or (p_value ~ '^/[A-Za-z0-9._/\-]+$' and p_value !~ '^//')
        or p_value ~* '^data:image/(svg\+xml|png|jpeg|jpg|webp|gif)(;charset=[A-Za-z0-9._\-]+)?(;base64)?,[^\s]+$'
      )
    );
$$;

create or replace function public.tg_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- =============================================================================
-- 2. PLATFORM ADMINS (authorized PaisaBachao operators; NO personal data access)
-- =============================================================================

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'super_admin'
    check (role in ('super_admin', 'platform_admin')),
  is_active boolean not null default true,
  notes text check (notes is null or char_length(notes) <= 300),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint platform_admins_revoked_inactive_check
    check (revoked_at is null or is_active = false)
);

create index if not exists idx_platform_admins_active
  on public.platform_admins (user_id)
  where is_active = true and revoked_at is null;

drop trigger if exists trg_platform_admins_updated_at on public.platform_admins;
create trigger trg_platform_admins_updated_at
  before update on public.platform_admins
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 3. COMPANIES
-- =============================================================================

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  company_code text not null
    check (
      btrim(company_code) = company_code
      and company_code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$'
    ),
  company_name text not null
    check (char_length(btrim(company_name)) between 1 and 100),
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 80),
  legal_name text
    check (legal_name is null or char_length(btrim(legal_name)) <= 160),
  industry text
    check (industry is null or char_length(btrim(industry)) <= 80),
  contact_person text
    check (contact_person is null or char_length(btrim(contact_person)) <= 120),
  contact_email text
    check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone text
    check (contact_phone is null or char_length(btrim(contact_phone)) <= 40),
  website text
    check (website is null or website ~* '^https?://[^\s]+$'),
  address text
    check (address is null or char_length(address) <= 300),
  city text
    check (city is null or char_length(city) <= 80),
  state text
    check (state is null or char_length(state) <= 80),
  country text not null default 'India'
    check (char_length(btrim(country)) between 1 and 80),
  timezone text not null default 'Asia/Kolkata'
    check (char_length(btrim(timezone)) between 1 and 64),
  default_language text not null default 'en'
    check (default_language in ('en', 'hi', 'hg', 'gu')),
  status text not null default 'draft'
    check (status in ('draft', 'active', 'suspended', 'archived')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_companies_code_ci
  on public.companies (lower(company_code));
create index if not exists idx_companies_status
  on public.companies (status);

drop trigger if exists trg_companies_updated_at on public.companies;
create trigger trg_companies_updated_at
  before update on public.companies
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 4. COMPANY BRANDING (1:1 with companies; mirrors Step 1 BrandConfig & 8 themes)
-- =============================================================================

create table if not exists public.company_branding (
  company_id uuid primary key references public.companies(id) on delete cascade,
  app_name text not null
    check (char_length(btrim(app_name)) between 1 and 80),
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 80),
  logo_url text
    check (public.is_valid_brand_image_url(logo_url)),
  app_icon_url text
    check (public.is_valid_brand_image_url(app_icon_url)),
  tagline text
    check (tagline is null or char_length(tagline) <= 100),
  welcome_message text
    check (welcome_message is null or char_length(welcome_message) <= 180),
  theme_id text not null default 'paisabachao'
    check (
      theme_id in (
        'paisabachao',
        'corporate_blue',
        'royal_purple',
        'sunrise_orange',
        'ruby_red',
        'black_gold',
        'ocean_teal',
        'custom'
      )
    ),
  primary_color text not null default '#087F5B'
    check (public.is_valid_hex_color(primary_color)),
  secondary_color text not null default '#065F46'
    check (public.is_valid_hex_color(secondary_color)),
  accent_color text not null default '#0F9A6E'
    check (public.is_valid_hex_color(accent_color)),
  branding_mode text not null default 'CO_BRANDED'
    check (branding_mode in ('PERSONAL', 'CO_BRANDED', 'WHITE_LABEL')),
  show_powered_by boolean not null default true,
  support_email text
    check (support_email is null or support_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  support_phone text
    check (support_phone is null or char_length(btrim(support_phone)) <= 40),
  updated_at timestamptz not null default now(),
  constraint company_branding_co_branded_powered_by_check
    check (branding_mode <> 'CO_BRANDED' or show_powered_by = true),
  constraint company_branding_personal_powered_by_check
    check (branding_mode <> 'PERSONAL' or show_powered_by = false)
);

drop trigger if exists trg_company_branding_updated_at on public.company_branding;
create trigger trg_company_branding_updated_at
  before update on public.company_branding
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 5. COMPANY MEMBERS (multi-company membership; strictly decoupled from personal data)
-- =============================================================================

create table if not exists public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  employee_code text
    check (employee_code is null or char_length(btrim(employee_code)) between 1 and 40),
  role text not null default 'employee'
    check (role in ('company_admin', 'employee')),
  status text not null default 'active'
    check (status in ('invited', 'active', 'suspended', 'left')),
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_members_unique_user_per_company unique (company_id, user_id),
  constraint company_members_left_timestamp_check
    check (status <> 'left' or left_at is not null)
);

create unique index if not exists idx_company_members_company_emp_code_ci
  on public.company_members (company_id, lower(btrim(employee_code)))
  where employee_code is not null and btrim(employee_code) <> '';
create index if not exists idx_company_members_user_id
  on public.company_members (user_id);
create index if not exists idx_company_members_company_id
  on public.company_members (company_id);
create index if not exists idx_company_members_active_user
  on public.company_members (user_id, company_id)
  where status = 'active';
create index if not exists idx_company_members_active_company
  on public.company_members (company_id, role)
  where status = 'active';

drop trigger if exists trg_company_members_updated_at on public.company_members;
create trigger trg_company_members_updated_at
  before update on public.company_members
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 6. COMPANY SUBSCRIPTIONS (future monthly/yearly billing; NO payment gateway yet)
-- =============================================================================

create table if not exists public.company_subscriptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id) on delete cascade,
  plan text not null default 'trial'
    check (plan in ('trial', 'basic', 'professional', 'enterprise')),
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'yearly')),
  employee_limit integer not null default 10
    check (employee_limit >= 1 and employee_limit <= 100000),
  start_date timestamptz not null default now(),
  expiry_date timestamptz,
  trial_end_date timestamptz,
  subscription_status text not null default 'trialing'
    check (subscription_status in ('trialing', 'active', 'past_due', 'expired', 'canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_subscriptions_expiry_check
    check (expiry_date is null or expiry_date >= start_date),
  constraint company_subscriptions_trial_end_check
    check (trial_end_date is null or trial_end_date >= start_date)
);

create index if not exists idx_company_subscriptions_expiry
  on public.company_subscriptions (subscription_status, expiry_date);
create index if not exists idx_company_subscriptions_trial_end
  on public.company_subscriptions (trial_end_date)
  where subscription_status = 'trialing';

drop trigger if exists trg_company_subscriptions_updated_at on public.company_subscriptions;
create trigger trg_company_subscriptions_updated_at
  before update on public.company_subscriptions
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 7. COMPANY FEATURE CONTROL (extensible flags; never disables personal features)
-- =============================================================================

create table if not exists public.company_features (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  feature_key text not null
    check (feature_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  is_enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_features_unique_key unique (company_id, feature_key)
);

create index if not exists idx_company_features_company_enabled
  on public.company_features (company_id, feature_key)
  where is_enabled = true;

drop trigger if exists trg_company_features_updated_at on public.company_features;
create trigger trg_company_features_updated_at
  before update on public.company_features
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 8. COMPANY INVITATIONS (hashed single-use expiring tokens; NEVER stores raw tokens)
-- =============================================================================

create table if not exists public.company_invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invited_email text not null
    check (invited_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invited_role text not null default 'employee'
    check (invited_role in ('company_admin', 'employee')),
  employee_code text
    check (employee_code is null or char_length(btrim(employee_code)) between 1 and 40),
  invitation_token_hash text not null unique
    check (invitation_token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references auth.users(id) on delete set null,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_invitations_expiry_after_create_check
    check (expires_at > created_at),
  constraint company_invitations_accepted_ts_check
    check (status <> 'accepted' or accepted_at is not null),
  constraint company_invitations_revoked_ts_check
    check (status <> 'revoked' or revoked_at is not null)
);

create unique index if not exists idx_company_invitations_pending_unique
  on public.company_invitations (company_id, lower(invited_email))
  where status = 'pending';
create index if not exists idx_company_invitations_token_lookup
  on public.company_invitations (invitation_token_hash)
  where status = 'pending';
create index if not exists idx_company_invitations_company_status
  on public.company_invitations (company_id, status, expires_at);

drop trigger if exists trg_company_invitations_updated_at on public.company_invitations;
create trigger trg_company_invitations_updated_at
  before update on public.company_invitations
  for each row execute function public.tg_set_updated_at();

-- =============================================================================
-- 9. COMPANY AUDIT LOGS (append-only; NO financial entries, tokens, or secrets)
-- =============================================================================

create table if not exists public.company_audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text not null
    check (actor_role in ('platform_admin', 'company_admin', 'employee', 'system', 'service_role')),
  action text not null
    check (action ~ '^[a-z][a-z0-9_.\-]{1,63}$'),
  entity_type text not null
    check (
      entity_type in (
        'company',
        'company_branding',
        'company_members',
        'company_subscriptions',
        'company_features',
        'company_invitations',
        'platform_admins'
      )
    ),
  entity_id text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists idx_company_audit_logs_company_created
  on public.company_audit_logs (company_id, created_at desc);
create index if not exists idx_company_audit_logs_actor_created
  on public.company_audit_logs (actor_user_id, created_at desc);

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'company_audit_logs is append-only and cannot be modified or deleted';
end;
$$;

drop trigger if exists trg_company_audit_logs_immutable on public.company_audit_logs;
create trigger trg_company_audit_logs_immutable
  before update or delete on public.company_audit_logs
  for each row execute function public.prevent_audit_log_mutation();

-- =============================================================================
-- 10. NON-RECURSIVE SECURITY DEFINER AUTHORIZATION HELPERS
-- =============================================================================

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
      and pa.is_active = true
      and pa.revoked_at is null
  );
$$;

create or replace function public.is_company_active_member(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and p_company_id is not null
    and exists (
      select 1
      from public.company_members cm
      join public.companies c on c.id = cm.company_id
      where cm.company_id = p_company_id
        and cm.user_id = auth.uid()
        and cm.status = 'active'
        and c.status = 'active'
    );
$$;

create or replace function public.is_company_admin(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and p_company_id is not null
    and exists (
      select 1
      from public.company_members cm
      join public.companies c on c.id = cm.company_id
      where cm.company_id = p_company_id
        and cm.user_id = auth.uid()
        and cm.role = 'company_admin'
        and cm.status = 'active'
        and c.status in ('draft', 'active', 'suspended')
    );
$$;

create or replace function public.is_company_writable(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_company_id is not null and exists (
    select 1
    from public.companies c
    where c.id = p_company_id
      and c.status in ('draft', 'active')
  );
$$;

create or replace function public.is_company_subscription_active(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_company_id is not null and exists (
    select 1
    from public.company_subscriptions cs
    where cs.company_id = p_company_id
      and cs.subscription_status in ('trialing', 'active')
      and (cs.expiry_date is null or cs.expiry_date > now())
      and (
        cs.subscription_status <> 'trialing'
        or cs.trial_end_date is null
        or cs.trial_end_date > now()
      )
  );
$$;

-- =============================================================================
-- 11. INTERNAL AUDIT WRITER (strips forbidden keys; not executable by clients)
-- =============================================================================

create or replace function public.write_company_audit_log(
  p_company_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_clean_meta jsonb;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    v_actor_role := 'service_role';
  elsif v_actor_id is null then
    v_actor_role := 'system';
  elsif public.is_platform_admin() then
    v_actor_role := 'platform_admin';
  elsif p_company_id is not null and public.is_company_admin(p_company_id) then
    v_actor_role := 'company_admin';
  else
    v_actor_role := 'employee';
  end if;

  -- Defense in depth: strip any secret, token, password, or financial keys
  v_clean_meta := coalesce(p_metadata, '{}'::jsonb)
    - 'token'
    - 'raw_token'
    - 'invitation_token_hash'
    - 'password'
    - 'secret'
    - 'access_token'
    - 'refresh_token'
    - 'api_key'
    - 'service_role_key'
    - 'amount'
    - 'balance'
    - 'income'
    - 'expense'
    - 'email'
    - 'invited_email';

  insert into public.company_audit_logs (
    company_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    metadata
  ) values (
    p_company_id,
    v_actor_id,
    v_actor_role,
    p_action,
    p_entity_type,
    p_entity_id,
    v_clean_meta
  );
end;
$$;

-- =============================================================================
-- 12. INTEGRITY, CONCURRENCY & ESCALATION GUARD TRIGGERS
-- =============================================================================

-- A. Seed default branding & standard 10 feature flags on new company creation
create or replace function public.tg_company_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
begin
  insert into public.company_branding (
    company_id,
    app_name,
    display_name,
    theme_id,
    primary_color,
    secondary_color,
    accent_color,
    branding_mode,
    show_powered_by,
    support_email,
    support_phone
  ) values (
    new.id,
    left(new.display_name, 80),
    left(new.display_name, 80),
    'paisabachao',
    '#087F5B',
    '#065F46',
    '#0F9A6E',
    'CO_BRANDED',
    true,
    new.contact_email,
    new.contact_phone
  )
  on conflict (company_id) do nothing;

  foreach v_key in array array[
    'voice_entry',
    'advanced_reports',
    'custom_branding',
    'company_notices',
    'company_offers',
    'employee_benefits',
    'saving_challenges',
    'custom_domain',
    'advertisement_free',
    'corporate_dashboard'
  ]
  loop
    insert into public.company_features (company_id, feature_key, is_enabled)
    values (new.id, v_key, false)
    on conflict (company_id, feature_key) do nothing;
  end loop;

  perform public.write_company_audit_log(
    new.id,
    'company.created',
    'company',
    new.id::text,
    jsonb_build_object(
      'company_code', new.company_code,
      'status', new.status,
      'default_language', new.default_language
    )
  );

  return new;
end;
$$;

drop trigger if exists trg_companies_after_insert on public.companies;
create trigger trg_companies_after_insert
  after insert on public.companies
  for each row execute function public.tg_company_after_insert();

-- B. Prevent company_admin from altering company status or protected identity fields directly
create or replace function public.tg_companies_write_guard()
returns trigger
language plpgsql
security invoker
as $$
declare
  v_is_privileged boolean;
begin
  v_is_privileged := (
    current_user in ('postgres', 'service_role', 'supabase_admin')
    or coalesce(auth.role(), '') = 'service_role'
    or public.is_platform_admin()
  );

  if not v_is_privileged then
    if new.status is distinct from old.status then
      raise exception 'Only platform administrators can change company status';
    end if;
    if lower(new.company_code) is distinct from lower(old.company_code) then
      raise exception 'Only platform administrators can change company_code';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'created_by is immutable';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_companies_write_guard on public.companies;
create trigger trg_companies_write_guard
  before update on public.companies
  for each row execute function public.tg_companies_write_guard();

-- C. SECURITY INVOKER role/escalation guard for company_members
-- (Runs as caller so current_user is 'authenticated' for REST clients, NOT 'postgres'!)
create or replace function public.tg_company_members_role_guard()
returns trigger
language plpgsql
security invoker
as $$
declare
  v_is_privileged boolean;
begin
  v_is_privileged := (
    current_user in ('postgres', 'service_role', 'supabase_admin')
    or coalesce(auth.role(), '') = 'service_role'
    or public.is_platform_admin()
  );

  if tg_op = 'INSERT' then
    if not v_is_privileged then
      raise exception 'Direct membership inserts are forbidden; use a verified invitation';
    end if;
  elsif tg_op = 'UPDATE' then
    if not v_is_privileged then
      if new.company_id is distinct from old.company_id
         or new.user_id is distinct from old.user_id then
        raise exception 'Cannot reassign company_id or user_id on membership records';
      end if;
      if new.role is distinct from old.role then
        raise exception 'Only platform administrators can change membership roles';
      end if;
      if old.role = 'company_admin' and new.status is distinct from old.status then
        raise exception 'Company admins cannot change status of company_admin records';
      end if;
      if old.status = 'left' and new.status = 'active' then
        raise exception 'Former members must accept a new invitation to rejoin';
      end if;
    end if;
  end if;

  -- Maintain lifecycle timestamps automatically
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    new.joined_at := coalesce(new.joined_at, now());
    new.left_at := null;
  elsif new.status = 'left' and (tg_op = 'INSERT' or old.status is distinct from 'left') then
    new.left_at := coalesce(new.left_at, now());
  end if;

  return new;
end;
$$;

drop trigger if exists trg_company_members_role_guard on public.company_members;
create trigger trg_company_members_role_guard
  before insert or update on public.company_members
  for each row execute function public.tg_company_members_role_guard();

-- D. Concurrency-safe employee limit enforcement (locks parent company row FOR UPDATE)
create or replace function public.tg_company_members_employee_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_active_count integer;
begin
  -- Offboarding / suspension / invited states never get blocked by seat limits
  if new.status <> 'active' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'active' and old.company_id = new.company_id then
    return new;
  end if;

  -- Serialize concurrent seat activations for this company
  perform 1 from public.companies where id = new.company_id for update;

  select cs.employee_limit
    into v_limit
  from public.company_subscriptions cs
  where cs.company_id = new.company_id
  for update;

  if v_limit is null then
    raise exception 'Company has no active subscription configured';
  end if;

  select count(*)::integer
    into v_active_count
  from public.company_members cm
  where cm.company_id = new.company_id
    and cm.status = 'active'
    and cm.id <> new.id;

  if v_active_count >= v_limit then
    raise exception 'Company employee limit (%) has been reached', v_limit;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_company_members_employee_limit on public.company_members;
create trigger trg_company_members_employee_limit
  before insert or update on public.company_members
  for each row execute function public.tg_company_members_employee_limit();

-- E. Automatic audit triggers for changes
create or replace function public.tg_audit_companies_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
begin
  if new.status is distinct from old.status then
    v_action := 'company.status_changed';
  else
    v_action := 'company.updated';
  end if;

  perform public.write_company_audit_log(
    new.id,
    v_action,
    'company',
    new.id::text,
    jsonb_build_object(
      'old_status', old.status,
      'new_status', new.status,
      'default_language', new.default_language,
      'timezone', new.timezone
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_companies_audit_update on public.companies;
create trigger trg_companies_audit_update
  after update on public.companies
  for each row execute function public.tg_audit_companies_update();

create or replace function public.tg_audit_company_branding()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.write_company_audit_log(
    new.company_id,
    'branding.updated',
    'company_branding',
    new.company_id::text,
    jsonb_build_object(
      'theme_id', new.theme_id,
      'branding_mode', new.branding_mode,
      'show_powered_by', new.show_powered_by,
      'has_logo', (new.logo_url is not null)
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_company_branding_audit on public.company_branding;
create trigger trg_company_branding_audit
  after update on public.company_branding
  for each row execute function public.tg_audit_company_branding();

create or replace function public.tg_audit_company_members()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'member.added';
    perform public.write_company_audit_log(
      new.company_id,
      v_action,
      'company_members',
      new.id::text,
      jsonb_build_object(
        'member_user_id', new.user_id,
        'role', new.role,
        'status', new.status
      )
    );
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      v_action := 'member.role_changed';
    elsif new.status = 'suspended' and old.status is distinct from 'suspended' then
      v_action := 'member.suspended';
    elsif new.status = 'left' and old.status is distinct from 'left' then
      v_action := 'member.left';
    else
      v_action := 'member.updated';
    end if;

    perform public.write_company_audit_log(
      new.company_id,
      v_action,
      'company_members',
      new.id::text,
      jsonb_build_object(
        'member_user_id', new.user_id,
        'old_role', old.role,
        'new_role', new.role,
        'old_status', old.status,
        'new_status', new.status
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_company_members_audit on public.company_members;
create trigger trg_company_members_audit
  after insert or update on public.company_members
  for each row execute function public.tg_audit_company_members();

create or replace function public.tg_audit_company_subscriptions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.write_company_audit_log(
    new.company_id,
    case when tg_op = 'INSERT' then 'subscription.created' else 'subscription.updated' end,
    'company_subscriptions',
    new.id::text,
    jsonb_build_object(
      'plan', new.plan,
      'billing_cycle', new.billing_cycle,
      'employee_limit', new.employee_limit,
      'subscription_status', new.subscription_status,
      'expiry_date', new.expiry_date
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_company_subscriptions_audit on public.company_subscriptions;
create trigger trg_company_subscriptions_audit
  after insert or update on public.company_subscriptions
  for each row execute function public.tg_audit_company_subscriptions();

create or replace function public.tg_audit_company_features()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.write_company_audit_log(
    new.company_id,
    'feature.updated',
    'company_features',
    new.id::text,
    jsonb_build_object(
      'feature_key', new.feature_key,
      'is_enabled', new.is_enabled
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_company_features_audit on public.company_features;
create trigger trg_company_features_audit
  after insert or update on public.company_features
  for each row execute function public.tg_audit_company_features();

-- =============================================================================
-- 13. SECURE RPCs (INVITATIONS, SELF-LEAVE, VERIFIED BRANDING LOADER)
-- =============================================================================

-- A. Issue a single-use, expiring invitation (raw token returned ONCE; only SHA-256 hash stored)
create or replace function public.create_company_invitation(
  p_company_id uuid,
  p_invited_email text,
  p_invited_role text default 'employee',
  p_employee_code text default null,
  p_expires_in_hours integer default 168
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_is_plat boolean := public.is_platform_admin();
  v_email text := lower(btrim(coalesce(p_invited_email, '')));
  v_role text := coalesce(nullif(btrim(p_invited_role), ''), 'employee');
  v_emp_code text := nullif(btrim(coalesce(p_employee_code, '')), '');
  v_hours integer := coalesce(p_expires_in_hours, 168);
  v_limit integer;
  v_active_count integer;
  v_raw_token text;
  v_token_hash text;
  v_expires_at timestamptz;
  v_inv_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not v_is_plat then
    if not public.is_company_admin(p_company_id) or not public.is_company_writable(p_company_id) then
      raise exception 'Not authorized to invite members to this company';
    end if;
    if v_role <> 'employee' then
      raise exception 'Only platform administrators can invite company_admin users';
    end if;
  end if;

  if v_role not in ('company_admin', 'employee') then
    raise exception 'Invalid invited role';
  end if;

  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Invalid email address';
  end if;

  if v_hours < 1 or v_hours > 720 then
    raise exception 'Invitation expiry must be between 1 and 720 hours';
  end if;

  -- Lock company row and verify active subscription + available seats
  perform 1 from public.companies where id = p_company_id and status in ('draft', 'active') for update;
  if not found then
    raise exception 'Company is not eligible to issue invitations';
  end if;

  if not public.is_company_subscription_active(p_company_id) then
    raise exception 'Company subscription is inactive or expired';
  end if;

  select cs.employee_limit
    into v_limit
  from public.company_subscriptions cs
  where cs.company_id = p_company_id
  for update;

  select count(*)::integer
    into v_active_count
  from public.company_members cm
  where cm.company_id = p_company_id
    and cm.status = 'active';

  if v_limit is null or v_active_count >= v_limit then
    raise exception 'Company employee limit has been reached';
  end if;

  v_raw_token := encode(gen_random_bytes(32), 'hex');
  v_token_hash := encode(digest(v_raw_token, 'sha256'), 'hex');
  v_expires_at := now() + make_interval(hours => v_hours);

  insert into public.company_invitations (
    company_id,
    invited_email,
    invited_role,
    employee_code,
    invitation_token_hash,
    expires_at,
    status,
    invited_by
  ) values (
    p_company_id,
    v_email,
    v_role,
    v_emp_code,
    v_token_hash,
    v_expires_at,
    'pending',
    v_uid
  )
  returning id into v_inv_id;

  perform public.write_company_audit_log(
    p_company_id,
    'invitation.created',
    'company_invitations',
    v_inv_id::text,
    jsonb_build_object(
      'invited_role', v_role,
      'expires_at', v_expires_at
    )
  );

  -- Return raw token ONCE to authorized issuer for out-of-band delivery; never stored in DB.
  return jsonb_build_object(
    'invitation_id', v_inv_id,
    'token', v_raw_token,
    'invited_role', v_role,
    'expires_at', v_expires_at
  );
end;
$$;

-- B. Revoke a pending invitation
create or replace function public.revoke_company_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.company_invitations%rowtype;
  v_is_plat boolean := public.is_platform_admin();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_inv
  from public.company_invitations
  where id = p_invitation_id
  for update;

  if not found then
    raise exception 'Invitation not found';
  end if;

  if not v_is_plat then
    if not public.is_company_admin(v_inv.company_id) or not public.is_company_writable(v_inv.company_id) then
      raise exception 'Not authorized to revoke this invitation';
    end if;
    if v_inv.invited_role <> 'employee' then
      raise exception 'Only platform administrators can revoke company_admin invitations';
    end if;
  end if;

  if v_inv.status <> 'pending' then
    raise exception 'Only pending invitations can be revoked';
  end if;

  update public.company_invitations
  set
    status = 'revoked',
    revoked_by = v_uid,
    revoked_at = now()
  where id = v_inv.id;

  perform public.write_company_audit_log(
    v_inv.company_id,
    'invitation.revoked',
    'company_invitations',
    v_inv.id::text,
    jsonb_build_object('invited_role', v_inv.invited_role)
  );

  return jsonb_build_object(
    'invitation_id', v_inv.id,
    'status', 'revoked'
  );
end;
$$;

-- C. Accept a single-use, expiring invitation (verifies hash, email match, company active, subscription active & seat limit)
create or replace function public.accept_company_invitation(p_raw_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_user_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_clean_token text := btrim(coalesce(p_raw_token, ''));
  v_token_hash text;
  v_inv public.company_invitations%rowtype;
  v_existing public.company_members%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_user_email = '' then
    raise exception 'Verified account email is required to accept an invitation';
  end if;

  if char_length(v_clean_token) < 32 then
    raise exception 'Invitation token is invalid or expired';
  end if;

  v_token_hash := encode(digest(v_clean_token, 'sha256'), 'hex');

  select * into v_inv
  from public.company_invitations
  where invitation_token_hash = v_token_hash
  for update;

  if not found or v_inv.status <> 'pending' then
    raise exception 'Invitation token is invalid or expired';
  end if;

  if v_inv.expires_at <= now() then
    update public.company_invitations
    set status = 'expired'
    where id = v_inv.id;
    raise exception 'Invitation token is invalid or expired';
  end if;

  if lower(v_inv.invited_email) <> v_user_email then
    raise exception 'This invitation was issued for a different email address';
  end if;

  -- Lock parent company row to serialize concurrent invitation acceptances
  perform 1
  from public.companies
  where id = v_inv.company_id
    and status = 'active'
  for update;

  if not found then
    raise exception 'Company is not currently active';
  end if;

  if not public.is_company_subscription_active(v_inv.company_id) then
    raise exception 'Company subscription is inactive or expired';
  end if;

  select * into v_existing
  from public.company_members
  where company_id = v_inv.company_id
    and user_id = v_uid
  for update;

  if found then
    if v_existing.status = 'suspended' then
      raise exception 'Membership is currently suspended; contact company administration';
    elsif v_existing.status = 'active' then
      raise exception 'You are already an active member of this company';
    end if;

    -- Re-activate former/invited member (employee_limit trigger enforces seat cap)
    update public.company_members
    set
      role = v_inv.invited_role,
      status = 'active',
      employee_code = coalesce(v_inv.employee_code, employee_code),
      joined_at = now(),
      left_at = null
    where id = v_existing.id;
  else
    -- Insert new active member (employee_limit trigger enforces seat cap)
    insert into public.company_members (
      company_id,
      user_id,
      employee_code,
      role,
      status,
      joined_at
    ) values (
      v_inv.company_id,
      v_uid,
      v_inv.employee_code,
      v_inv.invited_role,
      'active',
      now()
    );
  end if;

  update public.company_invitations
  set
    status = 'accepted',
    accepted_by = v_uid,
    accepted_at = now()
  where id = v_inv.id;

  perform public.write_company_audit_log(
    v_inv.company_id,
    'invitation.accepted',
    'company_invitations',
    v_inv.id::text,
    jsonb_build_object(
      'accepted_by', v_uid,
      'invited_role', v_inv.invited_role
    )
  );

  return jsonb_build_object(
    'company_id', v_inv.company_id,
    'role', v_inv.invited_role,
    'status', 'active'
  );
end;
$$;

-- D. Voluntary departure (preserves login account & 100% of personal/family data)
create or replace function public.leave_company(p_company_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_member public.company_members%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_member
  from public.company_members
  where company_id = p_company_id
    and user_id = v_uid
  for update;

  if not found or v_member.status = 'left' then
    return jsonb_build_object('status', 'not_a_member');
  end if;

  update public.company_members
  set
    status = 'left',
    left_at = now()
  where id = v_member.id;

  return jsonb_build_object(
    'company_id', p_company_id,
    'status', 'left'
  );
end;
$$;

-- E. Verified company branding loader (compatible with Step 1 VerifiedCompanyBrandSource)
-- Returns NULL whenever membership is inactive/suspended/left, company is not active,
-- subscription is expired/inactive, or custom_branding feature is disabled.
create or replace function public.get_my_active_company_branding(
  p_company_id uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'companyId', c.id,
    'companyCode', c.company_code,
    'companyName', c.company_name,
    'displayName', cb.display_name,
    'appName', cb.app_name,
    'logoUrl', cb.logo_url,
    'appIconUrl', cb.app_icon_url,
    'tagline', cb.tagline,
    'welcomeMessage', cb.welcome_message,
    'themeId', cb.theme_id,
    'primaryColor', cb.primary_color,
    'secondaryColor', cb.secondary_color,
    'accentColor', cb.accent_color,
    'brandingMode', cb.branding_mode,
    'showPoweredBy', cb.show_powered_by,
    'supportEmail', cb.support_email,
    'supportPhone', cb.support_phone,
    'websiteUrl', c.website,
    'defaultLanguage', c.default_language,
    'companyStatus', c.status,
    'subscriptionActive', public.is_company_subscription_active(c.id),
    'customBrandingEnabled', coalesce(cf.is_enabled, false)
  )
  from public.company_members cm
  join public.companies c on c.id = cm.company_id
  join public.company_branding cb on cb.company_id = c.id
  left join public.company_features cf
    on cf.company_id = c.id and cf.feature_key = 'custom_branding'
  where auth.uid() is not null
    and cm.user_id = auth.uid()
    and cm.status = 'active'
    and c.status = 'active'
    and (p_company_id is null or c.id = p_company_id)
    and public.is_company_subscription_active(c.id)
    and coalesce(cf.is_enabled, false) = true
  order by cm.joined_at desc nulls last, cm.created_at desc
  limit 1;
$$;

-- F. Minimal membership summary for authenticated user (supports multi-company switching)
create or replace function public.get_my_company_memberships()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'companyId', c.id,
        'companyCode', c.company_code,
        'displayName', c.display_name,
        'role', cm.role,
        'status', cm.status,
        'joinedAt', cm.joined_at,
        'subscriptionActive', public.is_company_subscription_active(c.id),
        'enabledFeatures', coalesce(
          (
            select jsonb_agg(cf.feature_key order by cf.feature_key)
            from public.company_features cf
            where cf.company_id = c.id
              and cf.is_enabled = true
          ),
          '[]'::jsonb
        )
      )
      order by cm.joined_at desc nulls last, cm.created_at desc
    ),
    '[]'::jsonb
  )
  from public.company_members cm
  join public.companies c on c.id = cm.company_id
  where auth.uid() is not null
    and cm.user_id = auth.uid()
    and cm.status = 'active'
    and c.status = 'active';
$$;

-- =============================================================================
-- 14. ROW LEVEL SECURITY (DENY-BY-DEFAULT)
-- =============================================================================

alter table public.platform_admins enable row level security;
alter table public.companies enable row level security;
alter table public.company_branding enable row level security;
alter table public.company_members enable row level security;
alter table public.company_subscriptions enable row level security;
alter table public.company_features enable row level security;
alter table public.company_invitations enable row level security;
alter table public.company_audit_logs enable row level security;

-- platform_admins: self-read (active only) or active platform admin read; ZERO client writes
drop policy if exists "platform_admins_select" on public.platform_admins;
create policy "platform_admins_select" on public.platform_admins
  for select using (
    (user_id = auth.uid() and is_active = true and revoked_at is null)
    or public.is_platform_admin()
  );

-- companies
drop policy if exists "companies_select" on public.companies;
create policy "companies_select" on public.companies
  for select using (
    public.is_platform_admin()
    or public.is_company_admin(id)
    or public.is_company_active_member(id)
  );

drop policy if exists "companies_insert_platform_admin" on public.companies;
create policy "companies_insert_platform_admin" on public.companies
  for insert with check (public.is_platform_admin());

drop policy if exists "companies_update" on public.companies;
create policy "companies_update" on public.companies
  for update
  using (
    public.is_platform_admin()
    or (public.is_company_admin(id) and public.is_company_writable(id))
  )
  with check (
    public.is_platform_admin()
    or (public.is_company_admin(id) and public.is_company_writable(id))
  );

-- company_branding
drop policy if exists "company_branding_select" on public.company_branding;
create policy "company_branding_select" on public.company_branding
  for select using (
    public.is_platform_admin()
    or public.is_company_admin(company_id)
    or public.is_company_active_member(company_id)
  );

drop policy if exists "company_branding_insert_platform_admin" on public.company_branding;
create policy "company_branding_insert_platform_admin" on public.company_branding
  for insert with check (public.is_platform_admin());

drop policy if exists "company_branding_update" on public.company_branding;
create policy "company_branding_update" on public.company_branding
  for update
  using (
    public.is_platform_admin()
    or (public.is_company_admin(company_id) and public.is_company_writable(company_id))
  )
  with check (
    public.is_platform_admin()
    or (public.is_company_admin(company_id) and public.is_company_writable(company_id))
  );

-- company_members
drop policy if exists "company_members_select" on public.company_members;
create policy "company_members_select" on public.company_members
  for select using (
    public.is_platform_admin()
    or public.is_company_admin(company_id)
    or user_id = auth.uid()
  );

drop policy if exists "company_members_insert_platform_admin" on public.company_members;
create policy "company_members_insert_platform_admin" on public.company_members
  for insert with check (public.is_platform_admin());

drop policy if exists "company_members_update" on public.company_members;
create policy "company_members_update" on public.company_members
  for update
  using (
    public.is_platform_admin()
    or (
      public.is_company_admin(company_id)
      and public.is_company_writable(company_id)
      and role = 'employee'
    )
  )
  with check (
    public.is_platform_admin()
    or (
      public.is_company_admin(company_id)
      and public.is_company_writable(company_id)
      and role = 'employee'
    )
  );

-- company_subscriptions: employees cannot read billing; company admins are read-only
drop policy if exists "company_subscriptions_select" on public.company_subscriptions;
create policy "company_subscriptions_select" on public.company_subscriptions
  for select using (
    public.is_platform_admin()
    or public.is_company_admin(company_id)
  );

drop policy if exists "company_subscriptions_insert_platform_admin" on public.company_subscriptions;
create policy "company_subscriptions_insert_platform_admin" on public.company_subscriptions
  for insert with check (public.is_platform_admin());

drop policy if exists "company_subscriptions_update_platform_admin" on public.company_subscriptions;
create policy "company_subscriptions_update_platform_admin" on public.company_subscriptions
  for update
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- company_features: read for active members/admins; write strictly platform admins
drop policy if exists "company_features_select" on public.company_features;
create policy "company_features_select" on public.company_features
  for select using (
    public.is_platform_admin()
    or public.is_company_admin(company_id)
    or public.is_company_active_member(company_id)
  );

drop policy if exists "company_features_insert_platform_admin" on public.company_features;
create policy "company_features_insert_platform_admin" on public.company_features
  for insert with check (public.is_platform_admin());

drop policy if exists "company_features_update_platform_admin" on public.company_features;
create policy "company_features_update_platform_admin" on public.company_features
  for update
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- company_invitations: read for company/platform admins (token hash column excluded by GRANT); writes via RPC only
drop policy if exists "company_invitations_select" on public.company_invitations;
create policy "company_invitations_select" on public.company_invitations
  for select using (
    public.is_platform_admin()
    or public.is_company_admin(company_id)
  );

-- company_audit_logs: read-only for platform admins & company admins (own company only)
drop policy if exists "company_audit_logs_select" on public.company_audit_logs;
create policy "company_audit_logs_select" on public.company_audit_logs
  for select using (
    public.is_platform_admin()
    or (company_id is not null and public.is_company_admin(company_id))
  );

-- =============================================================================
-- 15. LEAST-PRIVILEGE GRANTS & REVOKES
-- =============================================================================

-- Start clean: deny everything from public, anon, authenticated on all new tables
revoke all on table
  public.platform_admins,
  public.companies,
  public.company_branding,
  public.company_members,
  public.company_subscriptions,
  public.company_features,
  public.company_invitations,
  public.company_audit_logs
from public, anon, authenticated;

-- Service role (server-side / migrations only; never expose to frontend)
grant select, insert, update, delete on table
  public.platform_admins,
  public.companies,
  public.company_branding,
  public.company_members,
  public.company_subscriptions,
  public.company_features,
  public.company_invitations
to service_role;

grant select, insert on table
  public.company_audit_logs
to service_role;

-- Minimal authenticated grants (RLS enforces row & role boundaries)
grant select on table public.platform_admins to authenticated;
grant select, insert, update on table public.companies to authenticated;
grant select, insert, update on table public.company_branding to authenticated;
grant select, insert, update on table public.company_members to authenticated;
grant select, insert, update on table public.company_subscriptions to authenticated;
grant select, insert, update on table public.company_features to authenticated;
grant select on table public.company_audit_logs to authenticated;

-- Exclude invitation_token_hash from client-readable columns
grant select (
  id,
  company_id,
  invited_email,
  invited_role,
  employee_code,
  expires_at,
  status,
  invited_by,
  accepted_by,
  accepted_at,
  revoked_by,
  revoked_at,
  created_at,
  updated_at
) on table public.company_invitations to authenticated;

-- Restrict function execution strictly (internal triggers & audit writer denied to clients)
revoke all on function
  public.is_valid_hex_color(text),
  public.is_valid_brand_image_url(text),
  public.tg_set_updated_at(),
  public.prevent_audit_log_mutation(),
  public.is_platform_admin(),
  public.is_company_active_member(uuid),
  public.is_company_admin(uuid),
  public.is_company_writable(uuid),
  public.is_company_subscription_active(uuid),
  public.write_company_audit_log(uuid, text, text, text, jsonb),
  public.tg_company_after_insert(),
  public.tg_companies_write_guard(),
  public.tg_company_members_role_guard(),
  public.tg_company_members_employee_limit(),
  public.tg_audit_companies_update(),
  public.tg_audit_company_branding(),
  public.tg_audit_company_members(),
  public.tg_audit_company_subscriptions(),
  public.tg_audit_company_features(),
  public.create_company_invitation(uuid, text, text, text, integer),
  public.revoke_company_invitation(uuid),
  public.accept_company_invitation(text),
  public.leave_company(uuid),
  public.get_my_active_company_branding(uuid),
  public.get_my_company_memberships()
from public, anon, authenticated;

-- Validators used inside CHECK constraints must be executable where constraints run
grant execute on function
  public.is_valid_hex_color(text),
  public.is_valid_brand_image_url(text)
to authenticated, service_role;

-- RLS helper predicates & client RPCs
grant execute on function
  public.is_platform_admin(),
  public.is_company_active_member(uuid),
  public.is_company_admin(uuid),
  public.is_company_writable(uuid),
  public.is_company_subscription_active(uuid),
  public.create_company_invitation(uuid, text, text, text, integer),
  public.revoke_company_invitation(uuid),
  public.accept_company_invitation(text),
  public.leave_company(uuid),
  public.get_my_active_company_branding(uuid),
  public.get_my_company_memberships()
to authenticated, service_role;

grant execute on function
  public.write_company_audit_log(uuid, text, text, text, jsonb)
to service_role;
