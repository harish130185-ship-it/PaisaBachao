-- PaisaBachao V3.0 - Additive Schema Migration (Backward Compatible with V2.0)
-- Run in Supabase SQL Editor after 0001-0004. Never drops or truncates existing data.

-- 1. Profile preferences for V3 (Timezone, Easy Mode, High Contrast, Historical Budgets, Advisor state)
alter table public.profiles
  add column if not exists timezone text not null default 'Asia/Kolkata',
  add column if not exists large_text_mode boolean not null default false,
  add column if not exists easy_mode boolean not null default false,
  add column if not exists high_contrast_mode boolean not null default false,
  add column if not exists hide_amounts boolean not null default false,
  add column if not exists last_payment_method text not null default 'upi',
  add column if not exists monthly_budgets jsonb not null default '{}'::jsonb,
  add column if not exists primary_goals text[] not null default array[]::text[],
  add column if not exists dismissed_insights text[] not null default array[]::text[];

-- 2. Expenses enhancements (payment method, transaction type, deal savings, bill duplicate hash, offline idempotency)
alter table public.expenses
  add column if not exists payment_method text not null default 'other'
    check (payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other')),
  add column if not exists transaction_type text not null default 'expense'
    check (transaction_type in ('expense', 'refund', 'transfer', 'goal_contribution')),
  add column if not exists deal_saved_amount numeric(12, 2) not null default 0 check (deal_saved_amount >= 0),
  add column if not exists bill_hash text,
  add column if not exists client_mutation_id text;

create unique index if not exists idx_expenses_user_client_mutation
  on public.expenses (user_id, client_mutation_id)
  where client_mutation_id is not null;

-- 3. Savings Goals enhancements (icon + contribution/withdrawal ledger)
alter table public.savings_goals
  add column if not exists icon text default 'piggy-bank',
  add column if not exists transactions jsonb not null default '[]'::jsonb;

-- 4. Store configs enhancements (handling fee, coupon rules, membership delivery waiver)
alter table public.store_configs
  add column if not exists handling_fee numeric(10, 2) not null default 0 check (handling_fee >= 0),
  add column if not exists coupon_code text,
  add column if not exists coupon_min_order numeric(10, 2) check (coupon_min_order is null or coupon_min_order >= 0),
  add column if not exists coupon_percent numeric(5, 2) check (coupon_percent is null or (coupon_percent >= 0 and coupon_percent <= 100)),
  add column if not exists coupon_max_discount numeric(10, 2) check (coupon_max_discount is null or coupon_max_discount >= 0),
  add column if not exists membership_free_delivery boolean not null default false,
  add column if not exists membership_note text;

-- 5. Price quotes loose vs pack mode
alter table public.price_quotes
  add column if not exists pricing_mode text not null default 'pack' check (pricing_mode in ('pack', 'loose'));

-- 6. Bill records enhancements for duplicate bill protection & GST/discount breakdown
alter table public.bill_records
  add column if not exists gst_amount numeric(12, 2) default 0,
  add column if not exists discount_amount numeric(12, 2) default 0,
  add column if not exists bill_hash text;

create index if not exists idx_bill_records_hash on public.bill_records (user_id, bill_hash);

-- 7. Bills, EMI & Subscription Reminders table
create table if not exists public.bill_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  category text not null,
  amount numeric(12, 2) not null check (amount >= 0),
  due_date date not null,
  frequency text not null default 'monthly' check (frequency in ('one-time', 'monthly', 'quarterly', 'yearly')),
  reminder_days_before integer not null default 3 check (reminder_days_before in (0, 1, 3, 7)),
  is_paid boolean not null default false,
  last_paid_date date,
  linked_expense_id uuid references public.expenses(id) on delete set null,
  notes text,
  payment_history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.bill_reminders enable row level security;

drop policy if exists "bill_reminders_own_all" on public.bill_reminders;
create policy "bill_reminders_own_all" on public.bill_reminders
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 8. Saved Basket Comparisons table
create table if not exists public.saved_basket_comparisons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  recommended_label text not null,
  total_payable numeric(12, 2) not null,
  best_single_store_label text,
  best_single_store_total numeric(12, 2),
  estimated_savings_vs_best_single numeric(12, 2) not null default 0,
  item_count integer not null default 0,
  stores_summary jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.saved_basket_comparisons enable row level security;

drop policy if exists "saved_comparisons_own_all" on public.saved_basket_comparisons;
create policy "saved_comparisons_own_all" on public.saved_basket_comparisons
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 9. Expand Family Roles safely (owner, admin, member, restricted) + optional child/supervised allowance
alter table public.family_members drop constraint if exists family_members_role_check;
alter table public.family_members
  add constraint family_members_role_check check (role in ('owner', 'admin', 'member', 'restricted'));

alter table public.family_members
  add column if not exists allowance_limit numeric(12, 2) check (allowance_limit is null or allowance_limit >= 0);

alter table public.family_invites drop constraint if exists family_invites_role_check;
alter table public.family_invites
  add constraint family_invites_role_check check (role in ('admin', 'member', 'restricted'));

-- Grants for new tables
grant select, insert, update, delete on table
  public.bill_reminders,
  public.saved_basket_comparisons
to authenticated, service_role;
