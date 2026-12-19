-- PaisaBachao V4.3 - Additive Same-Day Bill/EMI Payment Guard
-- Run in Supabase SQL Editor AFTER 0001-0008.
-- SAFETY GUARANTEES:
--   * Strictly additive / idempotent function replacement: never drops tables, never deletes or alters user rows.
--   * Does NOT edit already-applied migrations (0001-0008).
--   * Enforces at most ONE payment per bill reminder per local calendar day in the account's profiles.timezone,
--     AND preserves the expected-due-date concurrency guard so stale clicks/retries cannot pay the wrong installment.
--   * Atomic transaction: if inserting the linked expense fails, the bill reminder remains unpaid and unchanged.
--   * Does NOT run SQL on production automatically.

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
  v_timezone text := 'Asia/Kolkata';
  v_today date;
  v_paid_today boolean := false;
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

  -- Authoritative local calendar date for the account's configured timezone
  select coalesce(nullif(trim(timezone), ''), 'Asia/Kolkata')
    into v_timezone
  from public.profiles
  where id = v_uid;

  v_timezone := coalesce(nullif(trim(v_timezone), ''), 'Asia/Kolkata');
  begin
    v_today := (now() at time zone v_timezone)::date;
  exception when others then
    v_timezone := 'Asia/Kolkata';
    v_today := (now() at time zone v_timezone)::date;
  end;

  select * into v_bill
  from public.bill_reminders
  where id = p_bill_id
    and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_installment_key := p_bill_id::text || ':' || p_expected_due_date::text;

  -- 1. Expected-due-date / installment concurrency guard: stale clicks & retries cannot pay the wrong installment
  if v_bill.is_paid = true
     or v_bill.due_date <> p_expected_due_date
     or v_bill.last_paid_installment_key = v_installment_key then
    return jsonb_build_object(
      'status', 'already_paid',
      'bill_id', v_bill.id,
      'due_date', v_bill.due_date,
      'is_paid', v_bill.is_paid,
      'last_paid_date', v_bill.last_paid_date,
      'last_paid_installment_key', v_bill.last_paid_installment_key,
      'anchor_day_of_month', v_bill.anchor_day_of_month,
      'linked_expense_id', v_bill.linked_expense_id,
      'payment_history', v_bill.payment_history,
      'account_today', v_today,
      'updated_at', v_bill.updated_at
    );
  end if;

  -- 2. Same-day guard (account timezone): block paying the next installment on the same local calendar day
  v_paid_today := (
    v_bill.last_paid_date = v_today
    or exists (
      select 1
      from jsonb_array_elements(coalesce(v_bill.payment_history, '[]'::jsonb)) as elem
      where elem->>'paidDate' = v_today::text
    )
  );

  if v_paid_today then
    return jsonb_build_object(
      'status', 'already_paid_today',
      'bill_id', v_bill.id,
      'due_date', v_bill.due_date,
      'is_paid', v_bill.is_paid,
      'last_paid_date', v_bill.last_paid_date,
      'last_paid_installment_key', v_bill.last_paid_installment_key,
      'anchor_day_of_month', v_bill.anchor_day_of_month,
      'linked_expense_id', v_bill.linked_expense_id,
      'payment_history', v_bill.payment_history,
      'account_today', v_today,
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
        v_today,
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
    'paidDate', v_today::text,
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
    last_paid_date = v_today,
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
    'account_today', v_today,
    'updated_at', v_bill.updated_at
  );
end;
$$;

revoke execute on function public.mark_bill_reminder_paid_atomic(
  uuid, date, date, boolean, text, text, text, text
) from public, anon;

grant execute on function public.mark_bill_reminder_paid_atomic(
  uuid, date, date, boolean, text, text, text, text
) to authenticated, service_role;
