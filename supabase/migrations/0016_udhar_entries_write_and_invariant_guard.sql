-- PaisaBachao V4.9 - Additive udhar_entries Write Protection & Financial Invariant Guard
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: NEVER modifies already-applied migrations 0012-0015.
--   * Never drops tables, never deletes, repairs, or rewrites existing historical rows.
--   * Closes the direct-REST `public.udhar_entries` bypass with `BEFORE INSERT OR UPDATE OR DELETE`
--     trigger `trg_guard_udhar_entries`, allowing authenticated writes ONLY inside authorized
--     SECURITY DEFINER atomic Udhar RPCs via transaction-local GUC `pb.allow_udhar_entry_mutation`
--     (reset to 'false' immediately after each statement) OR when `auth.uid()` is null
--     (`service_role` maintenance / `ON DELETE CASCADE` during account deletion).
--   * Enforces strict financial invariants on INSERT and on any financial-column UPDATE:
--       - valid direction ('given'|'received') and non-empty person_name
--       - finite, 2-decimal, bounded principal_amount (> 0), repaid_amount (0..principal), interest_amount (>= 0)
--       - exact status consistency (0 -> 'open', 0 < repaid < principal -> 'partial', repaid = principal -> 'settled')
--       - valid repayments JSONB array of objects with finite positive 2-decimal amounts and no duplicate IDs/mutationIds
--       - exact total match: sum(repayments.amount) = repaid_amount (REJECTS nonzero repaid_amount with empty history!)
--     while preserving explicitly supported historical records (e.g., is_historical = true with repaid = 0 & []
--     or with valid matching repayment history) and metadata-only edits to pre-existing legacy rows.
--   * Hardens `restore_udhar_entry_with_movements_atomic` to reject inconsistent status, empty-history nonzero
--     repayments, wrong repayment expense transaction_type, and unrelated expense mutation-ID collisions.
--   * Preserves RLS (`udhar_entries_own_all`), family isolation, offline replay, and account deletion cascades.
--   * DO NOT apply directly to production without staging validation and explicit owner approval.

-- 1. Shared strict invariant validator for public.udhar_entries
create or replace function public.validate_udhar_row_invariants(
  p_person_name text,
  p_direction text,
  p_principal_amount numeric,
  p_repaid_amount numeric,
  p_interest_amount numeric,
  p_status text,
  p_repayments jsonb
)
returns void
language plpgsql
immutable
set search_path = public
as $$
declare
  v_rep_elem jsonb;
  v_amt_type text;
  v_amt_text text;
  v_rep_amt numeric;
  v_rep_sum numeric(14, 2) := 0;
  v_expected_status text;
  v_seen_ids text[] := array[]::text[];
  v_seen_muts text[] := array[]::text[];
  v_elem_id text;
  v_elem_mut text;
begin
  if p_direction is null or p_direction not in ('given', 'received') then
    raise exception 'Invalid Udhar direction.';
  end if;

  if coalesce(trim(p_person_name), '') = '' then
    raise exception 'Person name is required.';
  end if;

  if p_principal_amount is null
     or p_principal_amount = 'NaN'::numeric
     or p_principal_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or p_principal_amount <= 0
     or p_principal_amount <> trunc(p_principal_amount, 2)
     or p_principal_amount > 9999999999.99 then
    raise exception 'Invalid principal amount.';
  end if;

  if p_repaid_amount is null
     or p_repaid_amount = 'NaN'::numeric
     or p_repaid_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or p_repaid_amount < 0
     or p_repaid_amount <> trunc(p_repaid_amount, 2)
     or p_repaid_amount > 9999999999.99 then
    raise exception 'Invalid repaid amount.';
  end if;

  if p_repaid_amount > p_principal_amount then
    raise exception 'Repaid amount cannot exceed principal amount.';
  end if;

  if p_interest_amount is null
     or p_interest_amount = 'NaN'::numeric
     or p_interest_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or p_interest_amount < 0
     or p_interest_amount <> trunc(p_interest_amount, 2)
     or p_interest_amount > 9999999999.99 then
    raise exception 'Invalid interest amount.';
  end if;

  if p_status is null or p_status not in ('open', 'partial', 'settled') then
    raise exception 'Invalid Udhar status.';
  end if;

  v_expected_status := case
    when p_repaid_amount >= p_principal_amount then 'settled'
    when p_repaid_amount > 0 then 'partial'
    else 'open'
  end;

  if p_status <> v_expected_status then
    raise exception 'Udhar status "%" is inconsistent with principal % and repaid % (expected "%").',
      p_status, p_principal_amount, p_repaid_amount, v_expected_status;
  end if;

  if p_repayments is null or jsonb_typeof(p_repayments) <> 'array' then
    raise exception 'Repayments must be a JSON array.';
  end if;

  for v_rep_elem in select value from jsonb_array_elements(p_repayments) loop
    if jsonb_typeof(v_rep_elem) <> 'object' then
      raise exception 'Each repayment entry must be a JSON object.';
    end if;

    v_amt_type := jsonb_typeof(v_rep_elem->'amount');
    if v_amt_type = 'number' then
      v_amt_text := v_rep_elem->>'amount';
    elsif v_amt_type = 'string' then
      v_amt_text := trim(v_rep_elem->>'amount');
    else
      raise exception 'Invalid repayment amount type.';
    end if;

    if v_amt_text is null or v_amt_text !~ '^[0-9]+(\.[0-9]+)?$' then
      raise exception 'Invalid repayment amount.';
    end if;

    v_rep_amt := v_amt_text::numeric;
    if v_rep_amt is null
       or v_rep_amt = 'NaN'::numeric
       or v_rep_amt in ('Infinity'::numeric, '-Infinity'::numeric)
       or v_rep_amt <= 0
       or v_rep_amt <> trunc(v_rep_amt, 2)
       or v_rep_amt > 9999999999.99 then
      raise exception 'Invalid repayment amount.';
    end if;

    v_elem_id := nullif(trim(coalesce(v_rep_elem->>'id', '')), '');
    if v_elem_id is not null then
      if v_elem_id = any(v_seen_ids) then
        raise exception 'Duplicate repayment ID "%" in repayment history.', v_elem_id;
      end if;
      v_seen_ids := array_append(v_seen_ids, v_elem_id);
    end if;

    v_elem_mut := nullif(trim(coalesce(v_rep_elem->>'clientMutationId', '')), '');
    if v_elem_mut is not null then
      if v_elem_mut = any(v_seen_muts) then
        raise exception 'Duplicate repayment mutation ID "%" in repayment history.', v_elem_mut;
      end if;
      v_seen_muts := array_append(v_seen_muts, v_elem_mut);
    end if;

    v_rep_sum := v_rep_sum + v_rep_amt;
  end loop;

  -- Strictly require exact total match even when repayments is empty (blocks repaid > 0 with [])
  if round(v_rep_sum, 2) <> round(p_repaid_amount, 2) then
    raise exception 'Repayment history total (%) does not match repaid amount (%).',
      round(v_rep_sum, 2), round(p_repaid_amount, 2);
  end if;
end;
$$;

revoke execute on function public.validate_udhar_row_invariants(
  text, text, numeric, numeric, numeric, text, jsonb
) from public, anon, authenticated;

-- 2. Database-layer INSERT/UPDATE/DELETE guard trigger on public.udhar_entries
create or replace function public.guard_udhar_entries()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allow boolean := coalesce(current_setting('pb.allow_udhar_entry_mutation', true), 'false') = 'true';
  v_financial_changed boolean := false;
begin
  -- Preserve service_role maintenance and ON DELETE CASCADE during account deletion
  if auth.uid() is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if not v_allow then
    if tg_op = 'INSERT' then
      raise exception 'Udhar entries cannot be inserted directly. Use Accounts -> Udhar Khata.';
    elsif tg_op = 'UPDATE' then
      raise exception 'Udhar entries cannot be modified directly. Use Accounts -> Udhar Khata.';
    else
      raise exception 'Udhar entries cannot be deleted directly. Use Accounts -> Udhar Khata.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    perform public.validate_udhar_row_invariants(
      new.person_name,
      new.direction,
      new.principal_amount,
      new.repaid_amount,
      new.interest_amount,
      new.status,
      new.repayments
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_financial_changed :=
      new.direction is distinct from old.direction
      or new.principal_amount is distinct from old.principal_amount
      or new.repaid_amount is distinct from old.repaid_amount
      or new.interest_amount is distinct from old.interest_amount
      or new.status is distinct from old.status
      or new.repayments is distinct from old.repayments
      or new.is_historical is distinct from old.is_historical
      or new.account_id is distinct from old.account_id
      or new.payment_method is distinct from old.payment_method
      or new.entry_date is distinct from old.entry_date
      or new.user_id is distinct from old.user_id
      or new.client_mutation_id is distinct from old.client_mutation_id;

    -- Metadata-only updates (person_name, due_date, notes) stay permitted on legacy rows
    if v_financial_changed then
      perform public.validate_udhar_row_invariants(
        new.person_name,
        new.direction,
        new.principal_amount,
        new.repaid_amount,
        new.interest_amount,
        new.status,
        new.repayments
      );
    end if;
    return new;
  end if;

  return old;
end;
$$;

revoke execute on function public.guard_udhar_entries() from public, anon, authenticated;

drop trigger if exists trg_guard_udhar_entries on public.udhar_entries;
create trigger trg_guard_udhar_entries
  before insert or update or delete on public.udhar_entries
  for each row execute function public.guard_udhar_entries();

-- 3. Re-declare create_udhar_entry_atomic (0014 logic + transaction-local entry mutation flag)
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

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-mut:' || v_mut_id, 0));
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-id:' || p_id::text, 0));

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

  v_target_id := p_id;
  for v_attempt in 1..2 loop
    begin
      perform set_config('pb.allow_udhar_entry_mutation', 'true', true);
      insert into public.udhar_entries (
        id, user_id, person_name, direction, principal_amount, repaid_amount,
        interest_amount, entry_date, due_date, status, account_id, payment_method,
        is_historical, notes, repayments, client_mutation_id, updated_at
      )
      values (
        v_target_id, v_uid, trim(p_person_name), p_direction, v_amount, 0,
        0, coalesce(p_entry_date, current_date), p_due_date, 'open',
        nullif(trim(coalesce(p_account_id, '')), ''), v_pm, coalesce(p_is_historical, false),
        nullif(trim(coalesce(p_notes, '')), ''), '[]'::jsonb, v_mut_id, now()
      )
      returning * into v_udhar;
      perform set_config('pb.allow_udhar_entry_mutation', 'false', true);
      v_inserted := true;
      exit;
    exception when unique_violation then
      perform set_config('pb.allow_udhar_entry_mutation', 'false', true);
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
      if v_attempt = 1 then
        v_target_id := gen_random_uuid();
      else
        raise exception 'Unable to create Udhar entry. Please retry.';
      end if;
    end;
  end loop;

  perform set_config('pb.allow_udhar_entry_mutation', 'false', true);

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
    where user_id = v_uid and client_mutation_id = v_exp_mut_id
    limit 1;

    if v_exp_id is not null and v_exp_udhar_id is distinct from v_udhar.id::text then
      raise exception 'Client mutation ID is already linked to another record';
    end if;

    if v_exp_id is null then
      perform set_config('pb.allow_udhar_expense_mutation', 'true', true);
      insert into public.expenses (
        user_id, visibility, description, amount, category, member_label,
        expense_date, is_recurring, payment_method, transaction_type, account_id,
        person_name, entry_source, udhar_entry_id, notes, client_mutation_id
      )
      values (
        v_uid, 'private', v_desc, v_amount, 'Udhar',
        coalesce(nullif(trim(p_member_label), ''), 'Me'),
        coalesce(p_entry_date, current_date), false, v_pm, v_tx_type,
        nullif(trim(coalesce(p_account_id, '')), ''), trim(p_person_name),
        'manual', v_udhar.id::text,
        case
          when coalesce(trim(p_notes), '') <> '' then trim(p_notes) || ' [udhar:' || v_udhar.id::text || ']'
          else 'Linked Udhar principal [udhar:' || v_udhar.id::text || ']'
        end,
        v_exp_mut_id
      )
      on conflict (user_id, client_mutation_id) where client_mutation_id is not null
      do nothing
      returning id into v_exp_id;
      perform set_config('pb.allow_udhar_expense_mutation', 'false', true);

      if v_exp_id is null then
        select id, udhar_entry_id into v_exp_id, v_exp_udhar_id
        from public.expenses
        where user_id = v_uid and client_mutation_id = v_exp_mut_id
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

-- 4. Re-declare record_udhar_repayment_atomic (0015 logic + transaction-local entry mutation flag)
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
    perform set_config('pb.allow_udhar_expense_mutation', 'true', true);
    insert into public.expenses (
      user_id, visibility, description, amount, category, member_label,
      expense_date, is_recurring, payment_method, transaction_type, account_id,
      person_name, entry_source, udhar_entry_id, notes, client_mutation_id
    )
    values (
      v_uid, 'private', v_desc, v_amount, 'Udhar',
      coalesce(nullif(trim(p_member_label), ''), 'Me'),
      coalesce(p_date, current_date), false, v_pm, 'loan_repayment',
      coalesce(nullif(trim(coalesce(p_account_id, '')), ''), v_udhar.account_id),
      v_udhar.person_name, 'manual', v_udhar.id::text,
      case
        when coalesce(trim(p_note), '') <> '' then trim(p_note) || ' ' || v_marker || ' [rep:' || v_rep_id || ']'
        else v_marker || ' [rep:' || v_rep_id || ']'
      end,
      v_exp_mut_id
    )
    on conflict (user_id, client_mutation_id) where client_mutation_id is not null
    do nothing
    returning id into v_exp_id;
    perform set_config('pb.allow_udhar_expense_mutation', 'false', true);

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

  perform set_config('pb.allow_udhar_entry_mutation', 'true', true);
  update public.udhar_entries
  set
    repaid_amount = v_next_repaid,
    status = v_next_status,
    repayments = coalesce(repayments, '[]'::jsonb) || jsonb_build_array(v_rep_obj),
    updated_at = now()
  where id = v_udhar.id
    and user_id = v_uid
  returning * into v_udhar;
  perform set_config('pb.allow_udhar_entry_mutation', 'false', true);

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

-- 5. Re-declare delete_udhar_entry_atomic (0014 logic + transaction-local entry mutation flag)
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

  perform set_config('pb.allow_udhar_expense_mutation', 'true', true);
  delete from public.expenses
  where user_id = v_uid
    and udhar_entry_id = p_udhar_id::text;
  get diagnostics v_deleted_exp_count = row_count;
  perform set_config('pb.allow_udhar_expense_mutation', 'false', true);

  perform set_config('pb.allow_udhar_entry_mutation', 'true', true);
  delete from public.udhar_entries
  where user_id = v_uid
    and id = p_udhar_id;
  get diagnostics v_deleted_udhar_count = row_count;
  perform set_config('pb.allow_udhar_entry_mutation', 'false', true);

  return jsonb_build_object(
    'status', case when v_deleted_udhar_count > 0 then 'deleted' else 'not_found' end,
    'deleted_udhar_count', v_deleted_udhar_count,
    'deleted_expense_count', v_deleted_exp_count
  );
end;
$$;

-- 6. Re-declare reverse_udhar_repayment_atomic (0014 logic + transaction-local entry mutation flag)
create or replace function public.reverse_udhar_repayment_atomic(
  p_udhar_id uuid,
  p_repayment_id text,
  p_repayment_mutation_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_udhar public.udhar_entries%rowtype;
  v_rep_id text := nullif(trim(coalesce(p_repayment_id, '')), '');
  v_rep_mut_id text := nullif(trim(coalesce(p_repayment_mutation_id, '')), '');
  v_matched jsonb := null;
  v_remaining_reps jsonb := '[]'::jsonb;
  v_next_repaid numeric(14, 2) := 0;
  v_next_status text;
  v_linked_exp_id text;
  v_matched_rep_id text;
  v_matched_mut_id text;
  v_deleted_exp_count int := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_udhar_id is null or (v_rep_id is null and v_rep_mut_id is null) then
    return jsonb_build_object('status', 'not_found', 'message', 'Repayment reference is required.');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-rev:' || p_udhar_id::text, 0));

  select * into v_udhar
  from public.udhar_entries
  where id = p_udhar_id
    and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Udhar entry not found.');
  end if;

  select elem into v_matched
  from jsonb_array_elements(coalesce(v_udhar.repayments, '[]'::jsonb)) elem
  where (v_rep_id is not null and elem->>'id' = v_rep_id)
     or (v_rep_mut_id is not null and elem->>'clientMutationId' = v_rep_mut_id)
  limit 1;

  if v_matched is null then
    return jsonb_build_object(
      'status', 'already_reversed',
      'udhar_id', v_udhar.id,
      'repaid_amount', v_udhar.repaid_amount,
      'entry_status', v_udhar.status,
      'repayments', v_udhar.repayments,
      'deleted_expense_count', 0,
      'updated_at', v_udhar.updated_at
    );
  end if;

  v_matched_rep_id := nullif(trim(coalesce(v_matched->>'id', '')), '');
  v_matched_mut_id := nullif(trim(coalesce(v_matched->>'clientMutationId', '')), '');
  v_linked_exp_id := nullif(trim(coalesce(v_matched->>'linkedExpenseId', '')), '');

  select coalesce(jsonb_agg(elem), '[]'::jsonb),
         coalesce(round(sum(greatest(0, coalesce((elem->>'amount')::numeric, 0))), 2), 0)
  into v_remaining_reps, v_next_repaid
  from jsonb_array_elements(coalesce(v_udhar.repayments, '[]'::jsonb)) elem
  where not (
    (v_matched_rep_id is not null and elem->>'id' = v_matched_rep_id)
    or (v_matched_mut_id is not null and elem->>'clientMutationId' = v_matched_mut_id)
  );

  v_next_repaid := least(greatest(0, round(v_udhar.principal_amount, 2)), greatest(0, v_next_repaid));
  v_next_status := case
    when v_next_repaid >= round(v_udhar.principal_amount, 2) and v_udhar.principal_amount > 0 then 'settled'
    when v_next_repaid > 0 then 'partial'
    else 'open'
  end;

  perform set_config('pb.allow_udhar_expense_mutation', 'true', true);
  delete from public.expenses
  where user_id = v_uid
    and udhar_entry_id = v_udhar.id::text
    and transaction_type = 'loan_repayment'
    and (
      (v_linked_exp_id is not null and id::text = v_linked_exp_id)
      or (v_matched_mut_id is not null and client_mutation_id = 'udhar-rep-' || v_matched_mut_id)
      or (v_matched_rep_id is not null and position('[rep:' || v_matched_rep_id || ']' in coalesce(notes, '')) > 0)
    );
  get diagnostics v_deleted_exp_count = row_count;
  perform set_config('pb.allow_udhar_expense_mutation', 'false', true);

  perform set_config('pb.allow_udhar_entry_mutation', 'true', true);
  update public.udhar_entries
  set
    repaid_amount = v_next_repaid,
    status = v_next_status,
    repayments = v_remaining_reps,
    updated_at = now()
  where id = v_udhar.id
    and user_id = v_uid
  returning * into v_udhar;
  perform set_config('pb.allow_udhar_entry_mutation', 'false', true);

  return jsonb_build_object(
    'status', 'reversed',
    'udhar_id', v_udhar.id,
    'repaid_amount', v_udhar.repaid_amount,
    'entry_status', v_udhar.status,
    'repayments', v_udhar.repayments,
    'deleted_expense_count', v_deleted_exp_count,
    'updated_at', v_udhar.updated_at
  );
end;
$$;

-- 7. Re-declare update_udhar_entry_atomic (0014 logic + transaction-local entry mutation flag)
create or replace function public.update_udhar_entry_atomic(
  p_udhar_id uuid,
  p_person_name text,
  p_due_date date default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_udhar public.udhar_entries%rowtype;
  v_clean_person text := trim(coalesce(p_person_name, ''));
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_udhar_id is null then
    return jsonb_build_object('status', 'not_found', 'message', 'Udhar entry not found.');
  end if;

  if v_clean_person = '' then
    return jsonb_build_object('status', 'invalid_input', 'message', 'Person name is required.');
  end if;

  select * into v_udhar
  from public.udhar_entries
  where id = p_udhar_id
    and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Udhar entry not found.');
  end if;

  perform set_config('pb.allow_udhar_entry_mutation', 'true', true);
  update public.udhar_entries
  set
    person_name = v_clean_person,
    due_date = p_due_date,
    notes = nullif(trim(coalesce(p_notes, '')), ''),
    updated_at = now()
  where id = v_udhar.id
    and user_id = v_uid
  returning * into v_udhar;
  perform set_config('pb.allow_udhar_entry_mutation', 'false', true);

  perform set_config('pb.allow_udhar_expense_mutation', 'true', true);
  update public.expenses
  set
    person_name = v_clean_person,
    description = case
      when transaction_type = 'loan_given' then 'Udhar given to ' || v_clean_person
      when transaction_type = 'loan_received' then 'Udhar received from ' || v_clean_person
      when transaction_type = 'loan_repayment' and v_udhar.direction = 'received' then 'Udhar repaid to ' || v_clean_person
      when transaction_type = 'loan_repayment' then 'Udhar repaid by ' || v_clean_person
      else description
    end,
    updated_at = now()
  where user_id = v_uid
    and udhar_entry_id = v_udhar.id::text;
  perform set_config('pb.allow_udhar_expense_mutation', 'false', true);

  return jsonb_build_object(
    'status', 'updated',
    'udhar_id', v_udhar.id,
    'person_name', v_udhar.person_name,
    'due_date', v_udhar.due_date,
    'notes', v_udhar.notes,
    'updated_at', v_udhar.updated_at
  );
end;
$$;

-- 8. Hardened restore_udhar_entry_with_movements_atomic (0015 logic + strict invariants + entry mutation flag)
create or replace function public.restore_udhar_entry_with_movements_atomic(
  p_id uuid,
  p_person_name text,
  p_direction text,
  p_principal_amount numeric,
  p_repaid_amount numeric default 0,
  p_interest_amount numeric default 0,
  p_entry_date date default current_date,
  p_due_date date default null,
  p_status text default 'open',
  p_account_id text default null,
  p_payment_method text default 'upi',
  p_is_historical boolean default false,
  p_notes text default null,
  p_repayments jsonb default '[]'::jsonb,
  p_client_mutation_id text default null,
  p_principal_expense jsonb default null,
  p_repayment_expenses jsonb default '[]'::jsonb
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
  v_pm text;
  v_status text;
  v_principal numeric(12, 2);
  v_repaid numeric(12, 2);
  v_interest numeric(12, 2);
  v_repayments jsonb := coalesce(p_repayments, '[]'::jsonb);
  v_target_id uuid;
  v_inserted boolean := false;
  v_expense_ids jsonb := '[]'::jsonb;
  v_exp_id uuid;
  v_exp_target_id uuid;
  v_exp_amt numeric;
  v_exp_mut_id text;
  v_exp_pm text;
  v_exp_date date;
  v_exp_desc text;
  v_exp_notes text;
  v_exp_tx text;
  v_rep_exp jsonb;
  v_used_rep_indices int[] := array[]::int[];
  v_matched_idx int;
  v_cand_idx int;
  v_cand_elem jsonb;
  v_cand_amt numeric;
  v_cand_id text;
  v_cand_mut text;
  v_cand_date text;
  v_cand_linked text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_id is null then
    raise exception 'Udhar ID is required';
  end if;

  v_mut_id := nullif(trim(coalesce(p_client_mutation_id, '')), '');
  if v_mut_id is null or char_length(v_mut_id) > 200 then
    raise exception 'Valid client mutation ID is required';
  end if;

  v_status := coalesce(nullif(trim(p_status), ''), case
    when p_repaid_amount is not null and p_principal_amount is not null and p_repaid_amount >= p_principal_amount then 'settled'
    when p_repaid_amount is not null and p_repaid_amount > 0 then 'partial'
    else 'open'
  end);

  -- Strict validation BEFORE any write: rejects overpayment, inconsistent status, invalid/duplicate
  -- repayment items, and mismatched totals INCLUDING nonzero repaid_amount with empty history.
  perform public.validate_udhar_row_invariants(
    p_person_name,
    p_direction,
    p_principal_amount,
    p_repaid_amount,
    p_interest_amount,
    v_status,
    v_repayments
  );

  v_principal := p_principal_amount::numeric(12, 2);
  v_repaid := p_repaid_amount::numeric(12, 2);
  v_interest := p_interest_amount::numeric(12, 2);

  v_pm := case
    when p_payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other') then p_payment_method
    else 'upi'
  end;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-mut:' || v_mut_id, 0));
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':udhar-id:' || p_id::text, 0));

  select * into v_existing
  from public.udhar_entries
  where user_id = v_uid
    and (id = p_id or client_mutation_id = v_mut_id)
  limit 1;

  if found then
    return jsonb_build_object(
      'status', 'already_exists',
      'udhar_id', v_existing.id,
      'expense_ids', '[]'::jsonb,
      'updated_at', v_existing.updated_at
    );
  end if;

  v_target_id := p_id;
  for v_attempt in 1..2 loop
    begin
      perform set_config('pb.allow_udhar_entry_mutation', 'true', true);
      insert into public.udhar_entries (
        id, user_id, person_name, direction, principal_amount, repaid_amount,
        interest_amount, entry_date, due_date, status, account_id, payment_method,
        is_historical, notes, repayments, client_mutation_id, updated_at
      )
      values (
        v_target_id, v_uid, trim(p_person_name), p_direction, v_principal, v_repaid,
        v_interest, coalesce(p_entry_date, current_date), p_due_date, v_status,
        nullif(trim(coalesce(p_account_id, '')), ''), v_pm, coalesce(p_is_historical, false),
        nullif(trim(coalesce(p_notes, '')), ''), v_repayments, v_mut_id, now()
      )
      returning * into v_udhar;
      perform set_config('pb.allow_udhar_entry_mutation', 'false', true);
      v_inserted := true;
      exit;
    exception when unique_violation then
      perform set_config('pb.allow_udhar_entry_mutation', 'false', true);
      select * into v_existing
      from public.udhar_entries
      where user_id = v_uid
        and (id = p_id or client_mutation_id = v_mut_id)
      limit 1;
      if found then
        return jsonb_build_object(
          'status', 'already_exists',
          'udhar_id', v_existing.id,
          'expense_ids', '[]'::jsonb,
          'updated_at', v_existing.updated_at
        );
      end if;
      if v_attempt = 1 then
        v_target_id := gen_random_uuid();
      else
        raise exception 'Unable to restore Udhar entry. Please retry.';
      end if;
    end;
  end loop;

  perform set_config('pb.allow_udhar_entry_mutation', 'false', true);

  if not v_inserted then
    raise exception 'Unable to restore Udhar entry. Please retry.';
  end if;

  perform set_config('pb.allow_udhar_expense_mutation', 'true', true);

  -- Optional single matched principal movement (forced private & owner-scoped)
  if p_principal_expense is not null and jsonb_typeof(p_principal_expense) = 'object' then
    if coalesce(p_is_historical, false) then
      raise exception 'Historical Udhar entry cannot include a principal movement';
    end if;

    v_exp_amt := (p_principal_expense->>'amount')::numeric;
    if v_exp_amt is null
       or v_exp_amt = 'NaN'::numeric
       or v_exp_amt in ('Infinity'::numeric, '-Infinity'::numeric)
       or round(v_exp_amt, 2) <> round(v_principal, 2) then
      raise exception 'Principal movement amount does not match Udhar principal';
    end if;

    v_exp_tx := case when p_direction = 'given' then 'loan_given' else 'loan_received' end;
    if coalesce(p_principal_expense->>'transaction_type', v_exp_tx) <> v_exp_tx then
      raise exception 'Principal movement transaction type does not match Udhar direction';
    end if;

    v_exp_mut_id := coalesce(
      nullif(trim(coalesce(p_principal_expense->>'client_mutation_id', '')), ''),
      'udhar-init-' || v_mut_id
    );
    v_exp_pm := case
      when p_principal_expense->>'payment_method' in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other')
        then p_principal_expense->>'payment_method'
      else v_pm
    end;
    v_exp_date := coalesce(nullif(p_principal_expense->>'expense_date', '')::date, v_udhar.entry_date);
    v_exp_desc := coalesce(
      nullif(trim(coalesce(p_principal_expense->>'description', '')), ''),
      case when p_direction = 'given' then 'Udhar given to ' || trim(p_person_name)
           else 'Udhar received from ' || trim(p_person_name) end
    );
    v_exp_notes := nullif(trim(coalesce(p_principal_expense->>'notes', '')), '');
    v_exp_target_id := case
      when coalesce(p_principal_expense->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (p_principal_expense->>'id')::uuid
      else gen_random_uuid()
    end;

    v_exp_id := null;
    for v_attempt in 1..2 loop
      begin
        insert into public.expenses (
          id, user_id, family_id, visibility, description, amount, category,
          member_label, expense_date, is_recurring, payment_method, transaction_type,
          account_id, person_name, entry_source, entry_time, udhar_entry_id, notes,
          bill_storage_path, client_mutation_id
        )
        values (
          v_exp_target_id, v_uid, null, 'private', v_exp_desc, v_principal,
          coalesce(nullif(trim(coalesce(p_principal_expense->>'category', '')), ''), 'Udhar'),
          coalesce(nullif(trim(coalesce(p_principal_expense->>'member_label', '')), ''), 'Me'),
          v_exp_date, false, v_exp_pm, v_exp_tx,
          coalesce(nullif(trim(coalesce(p_principal_expense->>'account_id', '')), ''), v_udhar.account_id),
          trim(p_person_name),
          coalesce(nullif(trim(coalesce(p_principal_expense->>'entry_source', '')), ''), 'import'),
          nullif(trim(coalesce(p_principal_expense->>'entry_time', '')), ''),
          v_udhar.id::text, v_exp_notes, null, v_exp_mut_id
        )
        returning id into v_exp_id;
        exit;
      exception when unique_violation then
        select id into v_exp_id
        from public.expenses
        where user_id = v_uid
          and udhar_entry_id = v_udhar.id::text
          and (id = v_exp_target_id or client_mutation_id = v_exp_mut_id)
        limit 1;
        if v_exp_id is not null then
          exit;
        end if;
        if v_attempt = 1 then
          v_exp_target_id := gen_random_uuid();
        else
          raise exception 'Unable to restore principal movement';
        end if;
      end;
    end loop;

    if v_exp_id is not null then
      v_expense_ids := v_expense_ids || jsonb_build_array(v_exp_id::text);
    end if;
  end if;

  -- Optional matched repayment movements (strict 1:1 against verified repayments jsonb)
  if p_repayment_expenses is not null and jsonb_typeof(p_repayment_expenses) = 'array' then
    for v_rep_exp in select value from jsonb_array_elements(p_repayment_expenses) loop
      if jsonb_typeof(v_rep_exp) <> 'object' then
        raise exception 'Invalid repayment movement entry';
      end if;
      if coalesce(v_rep_exp->>'transaction_type', 'loan_repayment') <> 'loan_repayment' then
        raise exception 'Repayment movement transaction type must be loan_repayment';
      end if;
      v_exp_amt := (v_rep_exp->>'amount')::numeric;
      if v_exp_amt is null
         or v_exp_amt = 'NaN'::numeric
         or v_exp_amt in ('Infinity'::numeric, '-Infinity'::numeric)
         or v_exp_amt <= 0
         or v_exp_amt <> trunc(v_exp_amt, 2)
         or v_exp_amt > 9999999999.99 then
        raise exception 'Invalid repayment movement amount';
      end if;

      v_exp_mut_id := nullif(trim(coalesce(v_rep_exp->>'client_mutation_id', '')), '');
      v_exp_notes := nullif(trim(coalesce(v_rep_exp->>'notes', '')), '');
      v_exp_date := coalesce(nullif(v_rep_exp->>'expense_date', '')::date, v_udhar.entry_date);

      v_matched_idx := null;
      v_cand_idx := 0;
      for v_cand_elem in select value from jsonb_array_elements(v_repayments) loop
        v_cand_idx := v_cand_idx + 1;
        if v_cand_idx = any(v_used_rep_indices) then
          continue;
        end if;
        v_cand_amt := (v_cand_elem->>'amount')::numeric;
        v_cand_id := nullif(trim(coalesce(v_cand_elem->>'id', '')), '');
        v_cand_mut := nullif(trim(coalesce(v_cand_elem->>'clientMutationId', '')), '');
        v_cand_date := nullif(trim(coalesce(v_cand_elem->>'date', '')), '');
        v_cand_linked := nullif(trim(coalesce(v_cand_elem->>'linkedExpenseId', '')), '');

        if round(v_cand_amt, 2) = round(v_exp_amt, 2)
           and (
             (v_cand_mut is not null and v_exp_mut_id = 'udhar-rep-' || v_cand_mut)
             or (v_cand_linked is not null and coalesce(v_rep_exp->>'id', '') = v_cand_linked)
             or (v_cand_id is not null and position('[rep:' || v_cand_id || ']' in coalesce(v_exp_notes, '')) > 0)
             or (v_cand_date is not null and v_cand_date = v_exp_date::text)
           ) then
          v_matched_idx := v_cand_idx;
          exit;
        end if;
      end loop;

      if v_matched_idx is null then
        raise exception 'Repayment movement does not match any verified repayment in Udhar entry';
      end if;
      v_used_rep_indices := array_append(v_used_rep_indices, v_matched_idx);

      v_exp_mut_id := coalesce(
        v_exp_mut_id,
        'restore-udhar-rep-' || v_udhar.id::text || '-' || v_matched_idx::text
      );
      v_exp_pm := case
        when v_rep_exp->>'payment_method' in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other')
          then v_rep_exp->>'payment_method'
        else v_pm
      end;
      v_exp_desc := coalesce(
        nullif(trim(coalesce(v_rep_exp->>'description', '')), ''),
        case when p_direction = 'received' then 'Udhar repaid to ' || trim(p_person_name)
             else 'Udhar repaid by ' || trim(p_person_name) end
      );
      v_exp_target_id := case
        when coalesce(v_rep_exp->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (v_rep_exp->>'id')::uuid
        else gen_random_uuid()
      end;

      v_exp_id := null;
      for v_attempt in 1..2 loop
        begin
          insert into public.expenses (
            id, user_id, family_id, visibility, description, amount, category,
            member_label, expense_date, is_recurring, payment_method, transaction_type,
            account_id, person_name, entry_source, entry_time, udhar_entry_id, notes,
            bill_storage_path, client_mutation_id
          )
          values (
            v_exp_target_id, v_uid, null, 'private', v_exp_desc, v_exp_amt::numeric(12, 2),
            coalesce(nullif(trim(coalesce(v_rep_exp->>'category', '')), ''), 'Udhar'),
            coalesce(nullif(trim(coalesce(v_rep_exp->>'member_label', '')), ''), 'Me'),
            v_exp_date, false, v_exp_pm, 'loan_repayment',
            coalesce(nullif(trim(coalesce(v_rep_exp->>'account_id', '')), ''), v_udhar.account_id),
            trim(p_person_name),
            coalesce(nullif(trim(coalesce(v_rep_exp->>'entry_source', '')), ''), 'import'),
            nullif(trim(coalesce(v_rep_exp->>'entry_time', '')), ''),
            v_udhar.id::text, v_exp_notes, null, v_exp_mut_id
          )
          returning id into v_exp_id;
          exit;
        exception when unique_violation then
          select id into v_exp_id
          from public.expenses
          where user_id = v_uid
            and udhar_entry_id = v_udhar.id::text
            and (id = v_exp_target_id or client_mutation_id = v_exp_mut_id)
          limit 1;
          if v_exp_id is not null then
            exit;
          end if;
          if v_attempt = 1 then
            v_exp_target_id := gen_random_uuid();
          else
            raise exception 'Unable to restore repayment movement';
          end if;
        end;
      end loop;

      if v_exp_id is not null then
        v_expense_ids := v_expense_ids || jsonb_build_array(v_exp_id::text);
      end if;
    end loop;
  end if;

  perform set_config('pb.allow_udhar_expense_mutation', 'false', true);

  return jsonb_build_object(
    'status', 'restored',
    'udhar_id', v_udhar.id,
    'expense_ids', v_expense_ids,
    'updated_at', v_udhar.updated_at
  );
end;
$$;

-- 9. Least-privilege RPC grants (preserving 0012-0015 revokes & grants)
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

revoke execute on function public.delete_udhar_entry_atomic(uuid) from public, anon;
grant execute on function public.delete_udhar_entry_atomic(uuid) to authenticated, service_role;

revoke execute on function public.reverse_udhar_repayment_atomic(uuid, text, text) from public, anon;
grant execute on function public.reverse_udhar_repayment_atomic(uuid, text, text) to authenticated, service_role;

revoke execute on function public.update_udhar_entry_atomic(uuid, text, date, text) from public, anon;
grant execute on function public.update_udhar_entry_atomic(uuid, text, date, text) to authenticated, service_role;

revoke execute on function public.restore_udhar_entry_with_movements_atomic(
  uuid, text, text, numeric, numeric, numeric, date, date, text, text, text, boolean, text, jsonb, text, jsonb, jsonb
) from public, anon;
grant execute on function public.restore_udhar_entry_with_movements_atomic(
  uuid, text, text, numeric, numeric, numeric, date, date, text, text, text, boolean, text, jsonb, text, jsonb, jsonb
) to authenticated, service_role;
