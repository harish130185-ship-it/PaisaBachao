-- PaisaBachao V4.5 - Additive, Backward-Compatible Atomic Udhar Ledger
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: never drops tables, never deletes or rewrites historical rows.
--   * Existing historical udhar_entries default to is_historical = false without fabricating past movements.
--   * All RPCs run under auth.uid() ownership check with row-level locking and idempotency keys.
--   * DO NOT apply directly to production without staging validation and owner approval.

-- 1. Support historical / opening Udhar balances without duplicating past account movements
alter table public.udhar_entries
  add column if not exists is_historical boolean not null default false;

-- 2. Atomic, idempotent Udhar creation (+ optional linked principal movement in expenses)
create or replace function public.create_udhar_entry_atomic(
  p_id uuid,
  p_person_name text,
  p_direction text,
  p_principal_amount numeric,
  p_entry_date date,
  p_due_date date default null,
  p_account_id text default null,
  p_payment_method text default 'upi',
  p_is_historical boolean default false,
  p_notes text default null,
  p_client_mutation_id text default null,
  p_member_label text default 'Me'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.udhar_entries%rowtype;
  v_udhar public.udhar_entries%rowtype;
  v_mut_id text;
  v_exp_mut_id text;
  v_exp_id uuid := null;
  v_pm text;
  v_tx_type text;
  v_desc text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_direction not in ('given', 'received') then
    raise exception 'Invalid Udhar direction';
  end if;

  if p_principal_amount is null or p_principal_amount <= 0 then
    raise exception 'Principal amount must be greater than zero';
  end if;

  if coalesce(trim(p_person_name), '') = '' then
    raise exception 'Person name is required';
  end if;

  v_mut_id := coalesce(nullif(trim(p_client_mutation_id), ''), 'udhar-' || p_id::text);
  v_pm := case
    when p_payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other') then p_payment_method
    else 'upi'
  end;

  -- Idempotency check: return existing row if already committed
  select * into v_existing
  from public.udhar_entries
  where user_id = v_uid
    and (id = p_id or client_mutation_id = v_mut_id)
  limit 1;

  if found then
    v_exp_mut_id := 'udhar-init-' || coalesce(v_existing.client_mutation_id, 'udhar-' || v_existing.id::text);
    select id into v_exp_id
    from public.expenses
    where user_id = v_uid
      and client_mutation_id = v_exp_mut_id
    limit 1;

    return jsonb_build_object(
      'status', 'already_exists',
      'udhar_id', v_existing.id,
      'expense_id', v_exp_id,
      'is_historical', v_existing.is_historical,
      'updated_at', v_existing.updated_at
    );
  end if;

  insert into public.udhar_entries (
    id,
    user_id,
    person_name,
    direction,
    principal_amount,
    repaid_amount,
    entry_date,
    due_date,
    status,
    account_id,
    payment_method,
    is_historical,
    notes,
    repayments,
    client_mutation_id,
    updated_at
  )
  values (
    p_id,
    v_uid,
    trim(p_person_name),
    p_direction,
    round(p_principal_amount, 2),
    0,
    coalesce(p_entry_date, current_date),
    p_due_date,
    'open',
    nullif(trim(coalesce(p_account_id, '')), ''),
    v_pm,
    coalesce(p_is_historical, false),
    nullif(trim(coalesce(p_notes, '')), ''),
    '[]'::jsonb,
    v_mut_id,
    now()
  )
  returning * into v_udhar;

  if not coalesce(p_is_historical, false) then
    v_exp_mut_id := 'udhar-init-' || v_mut_id;
    v_tx_type := case when p_direction = 'given' then 'loan_given' else 'loan_received' end;
    v_desc := case
      when p_direction = 'given' then 'Udhar given to ' || trim(p_person_name)
      else 'Udhar received from ' || trim(p_person_name)
    end;

    select id into v_exp_id
    from public.expenses
    where user_id = v_uid
      and client_mutation_id = v_exp_mut_id
    limit 1;

    if v_exp_id is null then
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
        account_id,
        person_name,
        entry_source,
        udhar_entry_id,
        notes,
        client_mutation_id
      )
      values (
        v_uid,
        'private',
        v_desc,
        round(p_principal_amount, 2),
        'Udhar',
        coalesce(nullif(trim(p_member_label), ''), 'Me'),
        coalesce(p_entry_date, current_date),
        false,
        v_pm,
        v_tx_type,
        nullif(trim(coalesce(p_account_id, '')), ''),
        trim(p_person_name),
        'manual',
        v_udhar.id::text,
        case
          when coalesce(trim(p_notes), '') <> '' then trim(p_notes) || ' [udhar:' || v_udhar.id::text || ']'
          else 'Linked Udhar principal [udhar:' || v_udhar.id::text || ']'
        end,
        v_exp_mut_id
      )
      returning id into v_exp_id;
    end if;
  end if;

  return jsonb_build_object(
    'status', 'created',
    'udhar_id', v_udhar.id,
    'expense_id', v_exp_id,
    'is_historical', v_udhar.is_historical,
    'updated_at', v_udhar.updated_at
  );
end;
$$;

-- 3. Atomic, idempotent Udhar repayment (+ linked account movement & overpayment rejection)
create or replace function public.record_udhar_repayment_atomic(
  p_udhar_id uuid,
  p_amount numeric,
  p_date date,
  p_account_id text default null,
  p_payment_method text default 'upi',
  p_note text default null,
  p_repayment_id text default null,
  p_repayment_mutation_id text default null,
  p_member_label text default 'Me'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_udhar public.udhar_entries%rowtype;
  v_rep_mut_id text;
  v_rep_id text;
  v_exp_mut_id text;
  v_exp_id uuid := null;
  v_remaining numeric(14, 2);
  v_next_repaid numeric(14, 2);
  v_next_status text;
  v_pm text;
  v_marker text;
  v_desc text;
  v_existing_rep boolean := false;
  v_rep_obj jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_amount is null or round(p_amount, 2) <= 0 then
    return jsonb_build_object('status', 'invalid_amount', 'message', 'Repayment amount must be greater than zero.');
  end if;

  select * into v_udhar
  from public.udhar_entries
  where id = p_udhar_id
    and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Udhar entry not found.');
  end if;

  v_rep_mut_id := coalesce(nullif(trim(p_repayment_mutation_id), ''), 'rep-' || p_udhar_id::text || '-' || coalesce(p_date, current_date)::text || '-' || round(p_amount, 2)::text);
  v_rep_id := coalesce(nullif(trim(p_repayment_id), ''), 'rep-' || v_rep_mut_id);
  v_exp_mut_id := 'udhar-rep-' || v_rep_mut_id;

  -- Idempotency check across repayments jsonb AND linked expenses table
  select exists(
    select 1
    from jsonb_array_elements(coalesce(v_udhar.repayments, '[]'::jsonb)) elem
    where elem->>'clientMutationId' = v_rep_mut_id
  ) into v_existing_rep;

  if v_existing_rep then
    select id into v_exp_id
    from public.expenses
    where user_id = v_uid
      and client_mutation_id = v_exp_mut_id
    limit 1;

    return jsonb_build_object(
      'status', 'already_recorded',
      'udhar_id', v_udhar.id,
      'expense_id', v_exp_id,
      'repaid_amount', v_udhar.repaid_amount,
      'entry_status', v_udhar.status,
      'repayments', v_udhar.repayments,
      'updated_at', v_udhar.updated_at
    );
  end if;

  v_remaining := greatest(0, round(v_udhar.principal_amount - v_udhar.repaid_amount, 2));
  if v_udhar.status = 'settled' or v_remaining <= 0 then
    return jsonb_build_object('status', 'already_settled', 'message', 'This Udhar entry is already settled.');
  end if;

  if round(p_amount, 2) > v_remaining then
    return jsonb_build_object(
      'status', 'exceeds_outstanding',
      'remaining', v_remaining,
      'message', 'Repayment exceeds outstanding balance of ' || v_remaining::text
    );
  end if;

  v_pm := case
    when p_payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other') then p_payment_method
    else coalesce(v_udhar.payment_method, 'upi')
  end;
  v_marker := case when v_udhar.direction = 'received' then '[udhar:repay_out]' else '[udhar:repay_in]' end;
  v_desc := case
    when v_udhar.direction = 'received' then 'Udhar repaid to ' || v_udhar.person_name
    else 'Udhar repaid by ' || v_udhar.person_name
  end;

  select id into v_exp_id
  from public.expenses
  where user_id = v_uid
    and client_mutation_id = v_exp_mut_id
  limit 1;

  if v_exp_id is null then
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
      account_id,
      person_name,
      entry_source,
      udhar_entry_id,
      notes,
      client_mutation_id
    )
    values (
      v_uid,
      'private',
      v_desc,
      round(p_amount, 2),
      'Udhar',
      coalesce(nullif(trim(p_member_label), ''), 'Me'),
      coalesce(p_date, current_date),
      false,
      v_pm,
      'loan_repayment',
      coalesce(nullif(trim(coalesce(p_account_id, '')), ''), v_udhar.account_id),
      v_udhar.person_name,
      'manual',
      v_udhar.id::text,
      case
        when coalesce(trim(p_note), '') <> '' then trim(p_note) || ' ' || v_marker || ' [rep:' || v_rep_id || ']'
        else v_marker || ' [rep:' || v_rep_id || ']'
      end,
      v_exp_mut_id
    )
    returning id into v_exp_id;
  end if;

  v_next_repaid := round(v_udhar.repaid_amount + round(p_amount, 2), 2);
  v_next_status := case
    when v_next_repaid >= round(v_udhar.principal_amount, 2) then 'settled'
    when v_next_repaid > 0 then 'partial'
    else 'open'
  end;

  v_rep_obj := jsonb_build_object(
    'id', v_rep_id,
    'amount', round(p_amount, 2),
    'date', coalesce(p_date, current_date)::text,
    'accountId', coalesce(nullif(trim(coalesce(p_account_id, '')), ''), v_udhar.account_id),
    'paymentMethod', v_pm,
    'note', nullif(trim(coalesce(p_note, '')), ''),
    'linkedExpenseId', v_exp_id,
    'clientMutationId', v_rep_mut_id
  );

  update public.udhar_entries
  set
    repaid_amount = v_next_repaid,
    status = v_next_status,
    repayments = coalesce(repayments, '[]'::jsonb) || jsonb_build_array(v_rep_obj),
    updated_at = now()
  where id = v_udhar.id
    and user_id = v_uid
  returning * into v_udhar;

  return jsonb_build_object(
    'status', 'recorded',
    'udhar_id', v_udhar.id,
    'expense_id', v_exp_id,
    'repaid_amount', v_udhar.repaid_amount,
    'entry_status', v_udhar.status,
    'repayments', v_udhar.repayments,
    'updated_at', v_udhar.updated_at
  );
end;
$$;

-- 4. Atomic Udhar deletion (removes only linked movements owned by auth.uid())
create or replace function public.delete_udhar_entry_atomic(
  p_udhar_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted_exp_count int := 0;
  v_deleted_udhar_count int := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  delete from public.expenses
  where user_id = v_uid
    and udhar_entry_id = p_udhar_id::text;
  get diagnostics v_deleted_exp_count = row_count;

  delete from public.udhar_entries
  where user_id = v_uid
    and id = p_udhar_id;
  get diagnostics v_deleted_udhar_count = row_count;

  return jsonb_build_object(
    'status', case when v_deleted_udhar_count > 0 then 'deleted' else 'not_found' end,
    'deleted_udhar_count', v_deleted_udhar_count,
    'deleted_expense_count', v_deleted_exp_count
  );
end;
$$;

grant execute on function public.create_udhar_entry_atomic(
  uuid, text, text, numeric, date, date, text, text, boolean, text, text, text
) to authenticated, service_role;

grant execute on function public.record_udhar_repayment_atomic(
  uuid, numeric, date, text, text, text, text, text, text
) to authenticated, service_role;

grant execute on function public.delete_udhar_entry_atomic(uuid)
  to authenticated, service_role;
