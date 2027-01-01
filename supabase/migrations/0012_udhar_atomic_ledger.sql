-- PaisaBachao V4.5 - Additive, Backward-Compatible Atomic Udhar Ledger (Hardened)
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: never drops tables, never deletes or rewrites historical rows.
--   * Existing historical udhar_entries default to is_historical = false without fabricating past movements.
--   * Rejects NaN, Infinity, -Infinity, NULL, zero, negative, >2 decimal, and >9999999999.99 amounts
--     (matching the narrower public.expenses.amount numeric(12, 2) ceiling across both tables).
--   * Requires explicit non-empty stable client mutation IDs for create and repayment idempotency.
--   * All RPCs are SECURITY DEFINER with fixed search_path = public, auth.uid() ownership checks,
--     row/advisory locking, zero cross-user existence leakage, and EXECUTE revoked from PUBLIC & anon.
--   * Re-applying this file on a database that ran an earlier draft of 0012 is safe and idempotent.
--   * DO NOT apply directly to production without staging validation and owner approval.

-- 1. Support historical / opening Udhar balances without duplicating past account movements
alter table public.udhar_entries
  add column if not exists is_historical boolean not null default false;

-- 1b. Non-destructive NOT VALID finite/range constraints (do not fail or rewrite existing rows;
--     protect both tables against future direct-insert NaN/Infinity corruption).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'udhar_entries_principal_finite_check'
      and conrelid = 'public.udhar_entries'::regclass
  ) then
    alter table public.udhar_entries
      add constraint udhar_entries_principal_finite_check
      check (
        principal_amount <> 'NaN'::numeric
        and principal_amount not in ('Infinity'::numeric, '-Infinity'::numeric)
        and principal_amount > 0
        and principal_amount <= 9999999999.99
        and principal_amount = trunc(principal_amount, 2)
      ) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'udhar_entries_repaid_finite_check'
      and conrelid = 'public.udhar_entries'::regclass
  ) then
    alter table public.udhar_entries
      add constraint udhar_entries_repaid_finite_check
      check (
        repaid_amount <> 'NaN'::numeric
        and repaid_amount not in ('Infinity'::numeric, '-Infinity'::numeric)
        and repaid_amount >= 0
        and repaid_amount <= 9999999999.99
        and repaid_amount = trunc(repaid_amount, 2)
      ) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'expenses_amount_finite_check'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_amount_finite_check
      check (
        amount <> 'NaN'::numeric
        and amount not in ('Infinity'::numeric, '-Infinity'::numeric)
        and amount >= 0
        and amount <= 9999999999.99
        and amount = trunc(amount, 2)
      ) not valid;
  end if;
end $$;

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
  v_target_id uuid;
  v_mut_id text;
  v_exp_mut_id text;
  v_exp_id uuid := null;
  v_exp_udhar_id text;
  v_amount numeric(12, 2);
  v_pm text;
  v_tx_type text;
  v_desc text;
  v_inserted boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_id is null then
    raise exception 'Udhar ID is required';
  end if;

  if p_direction is null or p_direction not in ('given', 'received') then
    raise exception 'Invalid Udhar direction';
  end if;

  -- Strict finite, range, and 2-decimal monetary precision validation (shared numeric(12,2) ceiling)
  if p_principal_amount is null
     or p_principal_amount = 'NaN'::numeric
     or p_principal_amount in ('Infinity'::numeric, '-Infinity'::numeric) then
    raise exception 'Principal amount must be a finite number';
  end if;

  if p_principal_amount <= 0 then
    raise exception 'Principal amount must be greater than zero';
  end if;

  if p_principal_amount <> trunc(p_principal_amount, 2) then
    raise exception 'Principal amount supports at most 2 decimal places';
  end if;

  if p_principal_amount > 9999999999.99 then
    raise exception 'Principal amount exceeds maximum supported limit';
  end if;

  v_amount := p_principal_amount::numeric(12, 2);

  if coalesce(trim(p_person_name), '') = '' then
    raise exception 'Person name is required';
  end if;

  v_mut_id := nullif(trim(coalesce(p_client_mutation_id, '')), '');
  if v_mut_id is null then
    raise exception 'Client mutation ID is required';
  end if;

  if char_length(v_mut_id) > 200 then
    raise exception 'Client mutation ID is too long';
  end if;

  v_pm := case
    when p_payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other') then p_payment_method
    else 'upi'
  end;

  -- Serialize concurrent duplicate creates for the same user + mutation key / ID
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-mut:' || v_mut_id, 0));
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-id:' || p_id::text, 0));

  -- Idempotency check scoped strictly to auth.uid()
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
      and udhar_entry_id = v_existing.id::text
    limit 1;

    return jsonb_build_object(
      'status', 'already_exists',
      'udhar_id', v_existing.id,
      'expense_id', v_exp_id,
      'is_historical', v_existing.is_historical,
      'updated_at', v_existing.updated_at
    );
  end if;

  -- Insert with race-safe unique_violation handling AND zero cross-user PK existence leakage:
  -- if p_id collides globally with another user's row (not found under user_id = v_uid),
  -- transparently isolate this caller's new row under a fresh server UUID.
  v_target_id := p_id;
  for v_attempt in 1..2 loop
    begin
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
        v_target_id,
        v_uid,
        trim(p_person_name),
        p_direction,
        v_amount,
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
      v_inserted := true;
      exit;
    exception when unique_violation then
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
          and udhar_entry_id = v_existing.id::text
        limit 1;

        return jsonb_build_object(
          'status', 'already_exists',
          'udhar_id', v_existing.id,
          'expense_id', v_exp_id,
          'is_historical', v_existing.is_historical,
          'updated_at', v_existing.updated_at
        );
      end if;

      -- Foreign-user PK collision: retry once with a fresh UUID without leaking existence
      if v_attempt = 1 then
        v_target_id := gen_random_uuid();
      else
        raise exception 'Unable to create Udhar entry. Please retry.';
      end if;
    end;
  end loop;

  if not v_inserted then
    raise exception 'Unable to create Udhar entry. Please retry.';
  end if;

  if not coalesce(p_is_historical, false) then
    v_exp_mut_id := 'udhar-init-' || v_mut_id;
    v_tx_type := case when p_direction = 'given' then 'loan_given' else 'loan_received' end;
    v_desc := case
      when p_direction = 'given' then 'Udhar given to ' || trim(p_person_name)
      else 'Udhar received from ' || trim(p_person_name)
    end;

    select id, udhar_entry_id into v_exp_id, v_exp_udhar_id
    from public.expenses
    where user_id = v_uid
      and client_mutation_id = v_exp_mut_id
    limit 1;

    if v_exp_id is not null and v_exp_udhar_id is distinct from v_udhar.id::text then
      raise exception 'Client mutation ID is already linked to another record';
    end if;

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
        v_amount,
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
      on conflict (user_id, client_mutation_id) where client_mutation_id is not null
      do nothing
      returning id into v_exp_id;

      if v_exp_id is null then
        select id, udhar_entry_id into v_exp_id, v_exp_udhar_id
        from public.expenses
        where user_id = v_uid
          and client_mutation_id = v_exp_mut_id
        limit 1;

        if v_exp_id is null or v_exp_udhar_id is distinct from v_udhar.id::text then
          raise exception 'Unable to link Udhar principal movement. Please retry.';
        end if;
      end if;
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

-- 3. Atomic, idempotent Udhar repayment (+ linked account movement & strict overpayment/amount validation)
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
  v_exp_udhar_id text;
  v_amount numeric(12, 2);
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

  -- Strict finite, range, and 2-decimal monetary precision validation BEFORE row lock
  if p_amount is null
     or p_amount = 'NaN'::numeric
     or p_amount in ('Infinity'::numeric, '-Infinity'::numeric) then
    return jsonb_build_object('status', 'invalid_amount', 'message', 'Repayment amount must be a finite number.');
  end if;

  if p_amount <= 0 then
    return jsonb_build_object('status', 'invalid_amount', 'message', 'Repayment amount must be greater than zero.');
  end if;

  if p_amount <> trunc(p_amount, 2) then
    return jsonb_build_object('status', 'invalid_amount', 'message', 'Repayment amount supports at most 2 decimal places.');
  end if;

  if p_amount > 9999999999.99 then
    return jsonb_build_object('status', 'invalid_amount', 'message', 'Repayment amount exceeds maximum supported limit.');
  end if;

  v_amount := p_amount::numeric(12, 2);

  -- Require explicit stable mutation ID so two distinct same-date, same-amount repayments
  -- can never silently merge or collide
  v_rep_mut_id := nullif(trim(coalesce(p_repayment_mutation_id, '')), '');
  if v_rep_mut_id is null then
    return jsonb_build_object('status', 'invalid_mutation_id', 'message', 'Repayment mutation ID is required.');
  end if;

  if char_length(v_rep_mut_id) > 200 then
    return jsonb_build_object('status', 'invalid_mutation_id', 'message', 'Repayment mutation ID is too long.');
  end if;

  if p_udhar_id is null then
    return jsonb_build_object('status', 'not_found', 'message', 'Udhar entry not found.');
  end if;

  select * into v_udhar
  from public.udhar_entries
  where id = p_udhar_id
    and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Udhar entry not found.');
  end if;

  -- Guard against corrupt pre-existing rows (e.g. NaN/Infinity created outside RPC)
  if v_udhar.principal_amount is null
     or v_udhar.principal_amount = 'NaN'::numeric
     or v_udhar.principal_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or v_udhar.principal_amount <= 0
     or v_udhar.repaid_amount is null
     or v_udhar.repaid_amount = 'NaN'::numeric
     or v_udhar.repaid_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or v_udhar.repaid_amount < 0 then
    return jsonb_build_object('status', 'invalid_amount', 'message', 'Udhar entry has an invalid stored balance.');
  end if;

  v_rep_id := coalesce(nullif(trim(p_repayment_id), ''), 'rep-' || v_rep_mut_id);
  v_exp_mut_id := 'udhar-rep-' || v_rep_mut_id;

  -- Idempotency check across repayments jsonb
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
      and udhar_entry_id = v_udhar.id::text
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

  if v_amount > v_remaining then
    return jsonb_build_object(
      'status', 'exceeds_outstanding',
      'remaining', v_remaining,
      'message', 'Repayment exceeds outstanding balance of ' || v_remaining::text
    );
  end if;

  if round(v_udhar.repaid_amount + v_amount, 2) > 9999999999.99 then
    return jsonb_build_object(
      'status', 'invalid_amount',
      'message', 'Cumulative repaid amount exceeds maximum supported limit.'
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

  select id, udhar_entry_id into v_exp_id, v_exp_udhar_id
  from public.expenses
  where user_id = v_uid
    and client_mutation_id = v_exp_mut_id
  limit 1;

  if v_exp_id is not null and v_exp_udhar_id is distinct from v_udhar.id::text then
    return jsonb_build_object(
      'status', 'invalid_mutation_id',
      'message', 'Repayment mutation ID is already linked to another record.'
    );
  end if;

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
      v_amount,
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
    on conflict (user_id, client_mutation_id) where client_mutation_id is not null
    do nothing
    returning id into v_exp_id;

    if v_exp_id is null then
      select id, udhar_entry_id into v_exp_id, v_exp_udhar_id
      from public.expenses
      where user_id = v_uid
        and client_mutation_id = v_exp_mut_id
      limit 1;

      if v_exp_id is null or v_exp_udhar_id is distinct from v_udhar.id::text then
        return jsonb_build_object(
          'status', 'invalid_mutation_id',
          'message', 'Repayment mutation ID is already linked to another record.'
        );
      end if;
    end if;
  end if;

  v_next_repaid := round(v_udhar.repaid_amount + v_amount, 2);
  v_next_status := case
    when v_next_repaid >= round(v_udhar.principal_amount, 2) then 'settled'
    when v_next_repaid > 0 then 'partial'
    else 'open'
  end;

  v_rep_obj := jsonb_build_object(
    'id', v_rep_id,
    'amount', v_amount,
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

  if p_udhar_id is null then
    return jsonb_build_object(
      'status', 'not_found',
      'deleted_udhar_count', 0,
      'deleted_expense_count', 0
    );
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

-- 5. Least-privilege RPC grants: explicitly revoke PUBLIC & anon (matching 0009)
revoke execute on function public.create_udhar_entry_atomic(
  uuid, text, text, numeric, date, date, text, text, boolean, text, text, text
) from public, anon;

grant execute on function public.create_udhar_entry_atomic(
  uuid, text, text, numeric, date, date, text, text, boolean, text, text, text
) to authenticated, service_role;

revoke execute on function public.record_udhar_repayment_atomic(
  uuid, numeric, date, text, text, text, text, text, text
) from public, anon;

grant execute on function public.record_udhar_repayment_atomic(
  uuid, numeric, date, text, text, text, text, text, text
) to authenticated, service_role;

revoke execute on function public.delete_udhar_entry_atomic(uuid)
  from public, anon;

grant execute on function public.delete_udhar_entry_atomic(uuid)
  to authenticated, service_role;
