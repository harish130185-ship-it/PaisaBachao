-- PaisaBachao V4.1 - Additive Cross-Device Sync, Preferences & Idempotency Migration
-- Run in Supabase SQL Editor after 0001-0006.
-- Strictly additive: never drops tables, never deletes or overwrites user data.

-- 1. Account-level theme preference synced across Web & Android APK
alter table public.profiles
  add column if not exists theme_mode text not null default 'light'
    check (theme_mode in ('light', 'dark', 'system'));

-- 2. Stable client mutation IDs for duplicate-free one-time imports & offline retries
alter table public.finance_accounts
  add column if not exists client_mutation_id text;

create unique index if not exists idx_finance_accounts_user_client_mutation
  on public.finance_accounts (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.recurring_rules
  add column if not exists client_mutation_id text;

create unique index if not exists idx_recurring_rules_user_client_mutation
  on public.recurring_rules (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.bill_reminders
  add column if not exists client_mutation_id text;

create unique index if not exists idx_bill_reminders_user_client_mutation
  on public.bill_reminders (user_id, client_mutation_id)
  where client_mutation_id is not null;

-- 3. Enable Supabase Realtime replication safely for live Web <-> Mobile sync
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'profiles',
    'expenses',
    'incomes',
    'expense_categories',
    'savings_goals',
    'finance_accounts',
    'udhar_entries',
    'recurring_rules',
    'bill_reminders'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_table then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
