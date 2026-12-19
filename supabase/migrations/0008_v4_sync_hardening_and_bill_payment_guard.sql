-- PaisaBachao V4.2 - Additive Sync Hardening, Durable Settings, Price History & Atomic Bill Payment Guard
-- Run in Supabase SQL Editor AFTER 0001-0007.
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: never drops tables, never deletes or overwrites user data.
--   * All new columns have safe defaults or are nullable.
--   * Preserves strict owner-only RLS for personal records and authorized family-member RLS for shared records.
--   * Does NOT touch production data or auto-import local browser records.

-- 1. Account-level settings that were previously device-only
alter table public.profiles
  add column if not exists voice_guidance boolean not null default false,
  add column if not exists voice_mode_consent boolean not null default false,
  add column if not exists merchant_category_rules jsonb not null default '{}'::jsonb;

-- 2. Incomes: payment method, idempotency mutation ID & updated_at
alter table public.incomes
  add column if not exists payment_method text not null default 'other'
    check (payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other')),
  add column if not exists client_mutation_id text,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_incomes_user_client_mutation
  on public.incomes (user_id, client_mutation_id)
  where client_mutation_id is not null;

-- 3. Idempotency client_mutation_id on remaining durable user tables (for duplicate-free retries & cloud restore)
alter table public.expense_categories
  add column if not exists client_mutation_id text;
create unique index if not exists idx_expense_categories_user_client_mutation
  on public.expense_categories (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.savings_goals
  add column if not exists client_mutation_id text;
create unique index if not exists idx_savings_goals_user_client_mutation
  on public.savings_goals (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.shopping_lists
  add column if not exists client_mutation_id text;
create unique index if not exists idx_shopping_lists_user_client_mutation
  on public.shopping_lists (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.shopping_items
  add column if not exists client_mutation_id text;
create unique index if not exists idx_shopping_items_user_client_mutation
  on public.shopping_items (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.wishlist_items
  add column if not exists client_mutation_id text;
create unique index if not exists idx_wishlist_items_user_client_mutation
  on public.wishlist_items (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.offers
  add column if not exists client_mutation_id text;
create unique index if not exists idx_offers_user_client_mutation
  on public.offers (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.recharge_plans
  add column if not exists client_mutation_id text;
create unique index if not exists idx_recharge_plans_user_client_mutation
  on public.recharge_plans (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.saved_basket_comparisons
  add column if not exists client_mutation_id text;
create unique index if not exists idx_saved_basket_comparisons_user_client_mutation
  on public.saved_basket_comparisons (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.bill_records
  add column if not exists client_mutation_id text;
create unique index if not exists idx_bill_records_user_client_mutation
  on public.bill_records (user_id, client_mutation_id)
  where client_mutation_id is not null;

-- 4. Durable Grocery Product Price History table (replaces device-only scopedPrefs.priceHistory)
create table if not exists public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_name text not null,
  store_name text not null,
  price numeric(10, 2) not null check (price >= 0),
  pack_quantity numeric(10, 3) not null default 1 check (pack_quantity > 0),
  pack_unit text not null default 'pack',
  data_source text not null default 'Manual entry',
  client_mutation_id text,
  checked_at timestamptz not null default now()
);

create index if not exists idx_product_price_history_user_checked
  on public.product_price_history (user_id, checked_at desc);

create unique index if not exists idx_product_price_history_user_client_mutation
  on public.product_price_history (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.product_price_history enable row level security;
drop policy if exists "product_price_history_own_all" on public.product_price_history;
create policy "product_price_history_own_all" on public.product_price_history
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on table public.product_price_history
  to authenticated, service_role;

-- 5. Bills/EMI installment guard columns + atomic RPC (prevents double-pay across rapid clicks, retries & two devices)
alter table public.bill_reminders
  add column if not exists anchor_day_of_month integer
    check (anchor_day_of_month is null or (anchor_day_of_month >= 1 and anchor_day_of_month <= 31)),
  add column if not exists last_paid_installment_key text;

create or replace function public.mark_bill_reminder_paid_atomic(
  p_bill_id uuid,
  p_expected_due_date date,
  p_paid_date date,
  p_create_expense boolean default true,
  p_expense_category text default 'Other',
  p_payment_method text default 'upi',
  p_member_label text default 'Me',
  p_payment_record_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bill public.bill_reminders%rowtype;
  v_installment_key text;
  v_expense_mut_id text;
  v_expense_id uuid := null;
  v_months int := 0;
  v_anchor int;
  v_first date;
  v_last_day int;
  v_next_due date;
  v_next_paid boolean;
  v_history jsonb;
  v_payment_rec jsonb;
  v_pm text;
  v_rec_id text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_bill
  from public.bill_reminders
  where id = p_bill_id
    and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_installment_key := p_bill_id::text || ':' || p_expected_due_date::text;

  -- Idempotency / concurrency guard: reject duplicate payment of the same installment
  if v_bill.is_paid = true
     or v_bill.due_date <> p_expected_due_date
     or v_bill.last_paid_installment_key = v_installment_key then
    return jsonb_build_object(
      'status', 'already_paid',
      'bill_id', v_bill.id,
      'due_date', v_bill.due_date,
      'is_paid', v_bill.is_paid,
      'last_paid_date', v_bill.last_paid_date,
      'linked_expense_id', v_bill.linked_expense_id,
      'payment_history', v_bill.payment_history,
      'updated_at', v_bill.updated_at
    );
  end if;

  v_pm := case
    when p_payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other') then p_payment_method
    else 'upi'
  end;

  if p_create_expense then
    v_expense_mut_id := 'bill-pay-' || v_bill.id::text || '-' || p_expected_due_date::text;
    select id into v_expense_id
    from public.expenses
    where user_id = v_uid
      and client_mutation_id = v_expense_mut_id
    limit 1;

    if v_expense_id is null then
      insert into public.expenses (
        user_id,
        visibility,
        description,
        amount,
        category,
        member_label,
        expense_date,
        is_recurring,
        payment_method,
        transaction_type,
        entry_source,
        notes,
        client_mutation_id
      )
      values (
        v_uid,
        'private',
        v_bill.title || ' (' || v_bill.category || ')',
        v_bill.amount,
        coalesce(nullif(trim(p_expense_category), ''), 'Other'),
        coalesce(nullif(trim(p_member_label), ''), 'Me'),
        p_paid_date,
        false,
        v_pm,
        'expense',
        'recurring',
        'Bill paid from reminder #' || v_bill.id::text || ' [' || v_installment_key || ']',
        v_expense_mut_id
      )
      returning id into v_expense_id;
    end if;
  else
    v_expense_id := v_bill.linked_expense_id;
  end if;

  v_anchor := coalesce(v_bill.anchor_day_of_month, extract(day from p_expected_due_date)::int);
  v_months := case v_bill.frequency
    when 'monthly' then 1
    when 'quarterly' then 3
    when 'yearly' then 12
    else 0
  end;

  if v_months > 0 then
    v_first := (date_trunc('month', p_expected_due_date)::date + make_interval(months => v_months))::date;
    v_last_day := extract(day from (v_first + interval '1 month' - interval '1 day'))::int;
    v_next_due := make_date(
      extract(year from v_first)::int,
      extract(month from v_first)::int,
      least(v_anchor, v_last_day)
    );
    v_next_paid := false;
  else
    v_next_due := p_expected_due_date;
    v_next_paid := true;
  end if;

  v_rec_id := coalesce(nullif(trim(p_payment_record_id), ''), 'bp-' || v_installment_key);
  v_payment_rec := jsonb_build_object(
    'id', v_rec_id,
    'paidDate', p_paid_date::text,
    'amount', v_bill.amount,
    'expenseId', v_expense_id,
    'installmentKey', v_installment_key
  );

  v_history := jsonb_build_array(v_payment_rec) || coalesce(v_bill.payment_history, '[]'::jsonb);

  update public.bill_reminders
  set
    is_paid = v_next_paid,
    due_date = v_next_due,
    anchor_day_of_month = v_anchor,
    last_paid_date = p_paid_date,
    last_paid_installment_key = v_installment_key,
    linked_expense_id = v_expense_id,
    payment_history = v_history,
    updated_at = now()
  where id = v_bill.id
    and user_id = v_uid
  returning * into v_bill;

  return jsonb_build_object(
    'status', 'paid',
    'bill_id', v_bill.id,
    'due_date', v_bill.due_date,
    'is_paid', v_bill.is_paid,
    'last_paid_date', v_bill.last_paid_date,
    'last_paid_installment_key', v_bill.last_paid_installment_key,
    'anchor_day_of_month', v_bill.anchor_day_of_month,
    'linked_expense_id', v_bill.linked_expense_id,
    'expense_id', v_expense_id,
    'payment_history', v_bill.payment_history,
    'updated_at', v_bill.updated_at
  );
end;
$$;

grant execute on function public.mark_bill_reminder_paid_atomic(
  uuid, date, date, boolean, text, text, text, text
) to authenticated, service_role;

-- 6. Extend Supabase Realtime replication safely to cover ALL synced tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'shopping_lists',
    'shopping_items',
    'store_configs',
    'price_quotes',
    'wishlist_items',
    'offers',
    'recharge_plans',
    'saved_basket_comparisons',
    'bill_records',
    'product_price_history',
    'family_groups',
    'family_members',
    'family_invites',
    'backup_connections',
    'backup_logs'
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
