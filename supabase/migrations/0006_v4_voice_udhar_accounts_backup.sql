-- PaisaBachao V4.0 (Voice-First Upgrade) - Strictly Additive, Backward-Compatible Migration
-- Run in Supabase SQL Editor after 0001-0005.
-- SAFETY GUARANTEES:
--   * Never drops or truncates any table.
--   * Never deletes or overwrites existing user data.
--   * All new columns have safe defaults or are nullable.
--   * Strict Row-Level Security (RLS) and explicit privileges enabled on every new table.

-- 1. Extend profiles for Gujarati ('gu'), Simple/Advanced mode, Voice opt-in & Dashboard prefs
alter table public.profiles drop constraint if exists profiles_preferred_language_check;
alter table public.profiles
  add constraint profiles_preferred_language_check
  check (preferred_language in ('en', 'hi', 'hg', 'gu'));

alter table public.profiles
  add column if not exists simple_mode boolean not null default true,
  add column if not exists quick_voice_save boolean not null default false,
  add column if not exists favorite_categories text[] not null default array[]::text[],
  add column if not exists dashboard_prefs jsonb not null default '{}'::jsonb;

-- 2. Extend expenses for Accounts, Transfers, Udhar Khata, Credit Card Payments & Voice Metadata
alter table public.expenses drop constraint if exists expenses_transaction_type_check;
alter table public.expenses
  add constraint expenses_transaction_type_check
  check (
    transaction_type in (
      'expense',
      'refund',
      'transfer',
      'goal_contribution',
      'loan_given',
      'loan_received',
      'loan_repayment',
      'interest',
      'cc_payment'
    )
  );

alter table public.expenses
  add column if not exists account_id text,
  add column if not exists to_account_id text,
  add column if not exists merchant text,
  add column if not exists person_name text,
  add column if not exists entry_source text default 'manual'
    check (entry_source in ('manual', 'voice', 'notification', 'ocr', 'paste_alert', 'recurring', 'import')),
  add column if not exists confidence_score numeric(4, 3),
  add column if not exists udhar_entry_id text,
  add column if not exists entry_time text;

create index if not exists idx_expenses_user_account on public.expenses (user_id, account_id);
create index if not exists idx_expenses_user_person on public.expenses (user_id, person_name);

-- 3. Multi-Account Ledger (Cash, Savings, Current, Credit Card, Wallet, Asset, Liability)
create table if not exists public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  family_id uuid references public.family_groups(id) on delete set null,
  name text not null,
  kind text not null default 'savings'
    check (kind in ('cash', 'savings', 'current', 'credit_card', 'wallet', 'asset', 'liability')),
  opening_balance numeric(14, 2) not null default 0,
  credit_limit numeric(14, 2) check (credit_limit is null or credit_limit >= 0),
  upi_enabled boolean not null default false,
  is_default boolean not null default false,
  is_archived boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.finance_accounts enable row level security;
drop policy if exists "finance_accounts_own_all" on public.finance_accounts;
create policy "finance_accounts_own_all" on public.finance_accounts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create index if not exists idx_finance_accounts_user on public.finance_accounts (user_id);

-- 4. Indian Udhar Khata (Money Given / Received / Repayments)
create table if not exists public.udhar_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  person_name text not null,
  direction text not null check (direction in ('given', 'received')),
  principal_amount numeric(14, 2) not null check (principal_amount > 0),
  repaid_amount numeric(14, 2) not null default 0 check (repaid_amount >= 0),
  interest_amount numeric(14, 2) not null default 0 check (interest_amount >= 0),
  entry_date date not null default current_date,
  due_date date,
  status text not null default 'open' check (status in ('open', 'partial', 'settled')),
  account_id text,
  payment_method text not null default 'upi',
  notes text,
  repayments jsonb not null default '[]'::jsonb,
  client_mutation_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.udhar_entries enable row level security;
drop policy if exists "udhar_entries_own_all" on public.udhar_entries;
create policy "udhar_entries_own_all" on public.udhar_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create unique index if not exists idx_udhar_user_client_mutation
  on public.udhar_entries (user_id, client_mutation_id)
  where client_mutation_id is not null;

-- 5. Recurring Transactions Rules
create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  description text not null,
  amount numeric(12, 2) not null check (amount > 0),
  category text not null,
  transaction_type text not null default 'expense'
    check (transaction_type in ('expense', 'income', 'transfer')),
  payment_method text not null default 'upi',
  account_id text,
  frequency text not null default 'monthly'
    check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  day_of_month integer check (day_of_month is null or (day_of_month >= 1 and day_of_month <= 31)),
  next_due_date date not null,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.recurring_rules enable row level security;
drop policy if exists "recurring_rules_own_all" on public.recurring_rules;
create policy "recurring_rules_own_all" on public.recurring_rules
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 6. Google Drive Backup Connection Metadata & Logs (encrypted refresh tokens strictly server-side ONLY!)
create table if not exists public.backup_connections (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  provider text not null default 'google_drive' check (provider in ('google_drive')),
  connected_email text,
  frequency text not null default 'off' check (frequency in ('off', 'daily', 'weekly', 'monthly', 'manual')),
  preferred_time text not null default '22:00',
  day_of_week integer check (day_of_week is null or (day_of_week >= 0 and day_of_week <= 6)),
  day_of_month integer check (day_of_month is null or (day_of_month >= 1 and day_of_month <= 31)),
  wifi_only boolean not null default true,
  timezone text not null default 'Asia/Kolkata',
  retention_daily integer not null default 7 check (retention_daily >= 1 and retention_daily <= 90),
  retention_weekly integer not null default 4 check (retention_weekly >= 1 and retention_weekly <= 52),
  retention_monthly integer not null default 12 check (retention_monthly >= 1 and retention_monthly <= 60),
  last_backup_at timestamptz,
  last_backup_size_bytes bigint,
  last_backup_status text check (last_backup_status is null or last_backup_status in ('verified', 'failed', 'in_progress')),
  last_error text,
  updated_at timestamptz not null default now()
);

-- Server-only encrypted OAuth refresh tokens table (NO client/anon/authenticated SELECT policy!)
create table if not exists public.backup_oauth_tokens (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  provider text not null default 'google_drive',
  encrypted_refresh_token text not null,
  token_iv text not null,
  token_tag text not null,
  scope text not null,
  updated_at timestamptz not null default now()
);

alter table public.backup_connections enable row level security;
drop policy if exists "backup_connections_own_all" on public.backup_connections;
create policy "backup_connections_own_all" on public.backup_connections
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.backup_oauth_tokens enable row level security;
-- Intentionally NO client policies on backup_oauth_tokens: accessible only via service_role on backend!

create table if not exists public.backup_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  backup_scope text not null check (backup_scope in ('server_synced', 'device_local')),
  frequency_bucket text not null check (frequency_bucket in ('daily', 'weekly', 'monthly', 'manual')),
  file_name text not null,
  drive_file_id text,
  size_bytes bigint not null default 0,
  record_counts jsonb not null default '{}'::jsonb,
  checksum_sha256 text,
  status text not null check (status in ('verified', 'failed', 'deleted')),
  error_message text,
  created_at timestamptz not null default now()
);

alter table public.backup_logs enable row level security;
drop policy if exists "backup_logs_own_all" on public.backup_logs;
create policy "backup_logs_own_all" on public.backup_logs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 7. Family Permissions Hardening (support owner, admin, editor, member, viewer, restricted + owner/admin update policy)
alter table public.family_members drop constraint if exists family_members_role_check;
alter table public.family_members
  add constraint family_members_role_check
  check (role in ('owner', 'admin', 'editor', 'member', 'viewer', 'restricted'));

alter table public.family_invites drop constraint if exists family_invites_role_check;
alter table public.family_invites
  add constraint family_invites_role_check
  check (role in ('admin', 'editor', 'member', 'viewer', 'restricted'));

drop policy if exists "family_members_update_owner" on public.family_members;
create policy "family_members_update_owner" on public.family_members
  for update
  using (public.is_family_owner(family_id))
  with check (public.is_family_owner(family_id));

-- Tighten shared shopping_items_write so 'viewer' and 'restricted' cannot mutate others' shared items
drop policy if exists "shopping_items_write" on public.shopping_items;
create policy "shopping_items_write" on public.shopping_items
  for all
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.shopping_lists sl
      join public.family_members fm on fm.family_id = sl.family_id and fm.user_id = auth.uid()
      where sl.id = shopping_items.list_id
        and sl.is_shared = true
        and sl.family_id is not null
        and fm.role in ('owner', 'admin', 'editor', 'member')
    )
  )
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.shopping_lists sl
      join public.family_members fm on fm.family_id = sl.family_id and fm.user_id = auth.uid()
      where sl.id = shopping_items.list_id
        and sl.is_shared = true
        and sl.family_id is not null
        and fm.role in ('owner', 'admin', 'editor', 'member')
    )
  );

-- Update accept_family_invite RPC to honor the invited role safely
create or replace function public.accept_family_invite(invite_code_input text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.family_invites;
  joiner_name text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into inv
  from public.family_invites
  where invite_code = upper(trim(invite_code_input))
    and status = 'pending'
    and expires_at > now()
  limit 1;

  if inv.id is null then
    raise exception 'Invite code is invalid or expired';
  end if;

  if inv.invited_email is not null and lower(inv.invited_email) <> lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'This invite was issued for a different email address';
  end if;

  select name into joiner_name from public.profiles where id = auth.uid();

  insert into public.family_members (family_id, user_id, display_name, role)
  values (inv.family_id, auth.uid(), coalesce(joiner_name, 'Member'), coalesce(inv.role, 'member'))
  on conflict (family_id, user_id) do nothing;

  update public.family_invites
  set status = 'accepted'
  where id = inv.id;

  return inv.family_id;
end;
$$;

-- 8. Explicit Least-Privilege Grants
grant select, insert, update, delete on table
  public.finance_accounts,
  public.udhar_entries,
  public.recurring_rules,
  public.backup_connections,
  public.backup_logs
to authenticated, service_role;

-- Strictly restrict backup_oauth_tokens to service_role only (never anon or authenticated)
revoke all on table public.backup_oauth_tokens from anon, authenticated;
grant select, insert, update, delete on table public.backup_oauth_tokens to service_role;
