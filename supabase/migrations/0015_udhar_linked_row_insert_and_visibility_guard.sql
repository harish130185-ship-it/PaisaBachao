-- PaisaBachao V4.8 - Additive Linked Udhar Visibility, Family Scope & Forged Insert Guard
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: NEVER modifies already-applied migration 0014.
--   * Never drops tables, never deletes or rewrites existing historical rows.
--   * Extends `guard_linked_udhar_expenses()` to block authenticated changes to `visibility`,
--     `family_id`, and `user_id` on linked Udhar rows in `public.expenses` (preventing private
--     Udhar movements from being exposed to family groups or reassigned).
--   * Adds `BEFORE INSERT` trigger `trg_guard_linked_udhar_expenses_insert` blocking forged
--     direct authenticated inserts of linked Udhar rows (`udhar_entry_id` or
--     `loan_given`/`loan_received`/`loan_repayment`) outside trusted atomic RPCs.
--   * Re-declares `record_udhar_repayment_atomic` (exact 0012 logic preserved + transaction-local
--     `pb.allow_udhar_expense_mutation` flag so repayments pass the new BEFORE INSERT guard).
--   * Adds strictly validated, owner-scoped `restore_udhar_entry_with_movements_atomic` RPC so
--     authorized backup restore inserts an Udhar entry and its matching private linked movements
--     atomically without weakening anti-forgery guarantees.
--   * Preserves `service_role` / `auth.uid() is null` cascades for account deletion.
--   * DO NOT apply directly to production without staging validation and explicit owner approval.

-- 1. Harden UPDATE/DELETE guard on public.expenses (adds visibility, family_id, user_id protection)
create or replace function public.guard_linked_udhar_expenses()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allow boolean := coalesce(current_setting('pb.allow_udhar_expense_mutation', true), 'false') = 'true';
  v_is_old_linked boolean := false;
  v_is_new_linked boolean := false;
begin
  -- Allow trusted server-side atomic RPCs and service_role/account-deletion cascades
  if v_allow or auth.uid() is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_is_old_linked :=
      coalesce(trim(old.udhar_entry_id), '') <> ''
      or old.transaction_type in ('loan_given', 'loan_received', 'loan_repayment');

    if v_is_old_linked then
      raise exception 'Linked Udhar entries cannot be deleted from ordinary Transactions. Use Accounts -> Udhar Khata.';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    v_is_old_linked :=
      coalesce(trim(old.udhar_entry_id), '') <> ''
      or old.transaction_type in ('loan_given', 'loan_received', 'loan_repayment');
    v_is_new_linked :=
      coalesce(trim(new.udhar_entry_id), '') <> ''
      or new.transaction_type in ('loan_given', 'loan_received', 'loan_repayment');

    if v_is_old_linked or v_is_new_linked then
      if new.amount is distinct from old.amount
         or new.transaction_type is distinct from old.transaction_type
         or new.udhar_entry_id is distinct from old.udhar_entry_id
         or new.account_id is distinct from old.account_id
         or new.to_account_id is distinct from old.to_account_id
         or new.expense_date is distinct from old.expense_date
         or new.payment_method is distinct from old.payment_method
         or new.person_name is distinct from old.person_name
         or new.description is distinct from old.description
         or new.notes is distinct from old.notes
         or new.visibility is distinct from old.visibility
         or new.family_id is distinct from old.family_id
         or new.user_id is distinct from old.user_id then
        raise exception 'Linked Udhar entries cannot be modified from ordinary Transactions. Use Accounts -> Udhar Khata.';
      end if;
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_linked_udhar_expenses() from public, anon, authenticated;

drop trigger if exists trg_guard_linked_udhar_expenses on public.expenses;
create trigger trg_guard_linked_udhar_expenses
  before update or delete on public.expenses
  for each row execute function public.guard_linked_udhar_expenses();

-- 2. Block forged direct authenticated INSERT of linked Udhar rows on public.expenses
create or replace function public.guard_linked_udhar_expenses_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allow boolean := coalesce(current_setting('pb.allow_udhar_expense_mutation', true), 'false') = 'true';
  v_is_linked boolean := false;
begin
  -- Allow trusted server-side atomic RPCs and service_role maintenance
  if v_allow or auth.uid() is null then
    return new;
  end if;

  v_is_linked :=
    coalesce(trim(new.udhar_entry_id), '') <> ''
    or new.transaction_type in ('loan_given', 'loan_received', 'loan_repayment');

  if v_is_linked then
    raise exception 'Linked Udhar transactions cannot be inserted directly. Use Accounts -> Udhar Khata.';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_linked_udhar_expenses_insert() from public, anon, authenticated;

drop trigger if exists trg_guard_linked_udhar_expenses_insert on public.expenses;
create trigger trg_guard_linked_udhar_expenses_insert
  before insert on public.expenses
  for each row execute function public.guard_linked_udhar_expenses_insert();

-- 3. Re-declare record_udhar_repayment_atomic (0012 logic preserved + transaction-local guard flag)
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

-- 4. Atomic, strictly validated backup-restore RPC for an Udhar entry + its private linked movements
--    NEVER allows forging standalone linked expenses, non-private visibility, family_id sharing,
--    mismatched principal/repayment sums, or overwriting existing Udhar rows.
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
  v_rep_sum numeric(14, 2) := 0;
  v_rep_elem jsonb;
  v_rep_amt numeric;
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

  if p_direction is null or p_direction not in ('given', 'received') then
    raise exception 'Invalid Udhar direction';
  end if;

  if coalesce(trim(p_person_name), '') = '' then
    raise exception 'Person name is required';
  end if;

  v_mut_id := nullif(trim(coalesce(p_client_mutation_id, '')), '');
  if v_mut_id is null or char_length(v_mut_id) > 200 then
    raise exception 'Valid client mutation ID is required';
  end if;

  if p_principal_amount is null
     or p_principal_amount = 'NaN'::numeric
     or p_principal_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or p_principal_amount <= 0
     or p_principal_amount <> trunc(p_principal_amount, 2)
     or p_principal_amount > 9999999999.99 then
    raise exception 'Invalid principal amount';
  end if;

  if p_repaid_amount is null
     or p_repaid_amount = 'NaN'::numeric
     or p_repaid_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or p_repaid_amount < 0
     or p_repaid_amount <> trunc(p_repaid_amount, 2)
     or p_repaid_amount > p_principal_amount then
    raise exception 'Invalid repaid amount';
  end if;

  if p_interest_amount is null
     or p_interest_amount = 'NaN'::numeric
     or p_interest_amount in ('Infinity'::numeric, '-Infinity'::numeric)
     or p_interest_amount < 0
     or p_interest_amount <> trunc(p_interest_amount, 2)
     or p_interest_amount > 9999999999.99 then
    raise exception 'Invalid interest amount';
  end if;

  if jsonb_typeof(v_repayments) <> 'array' then
    raise exception 'Repayments must be a JSON array';
  end if;

  for v_rep_elem in select value from jsonb_array_elements(v_repayments) loop
    if jsonb_typeof(v_rep_elem) <> 'object' then
      raise exception 'Invalid repayment entry';
    end if;
    v_rep_amt := (v_rep_elem->>'amount')::numeric;
    if v_rep_amt is null
       or v_rep_amt = 'NaN'::numeric
       or v_rep_amt in ('Infinity'::numeric, '-Infinity'::numeric)
       or v_rep_amt <= 0
       or v_rep_amt <> trunc(v_rep_amt, 2)
       or v_rep_amt > 9999999999.99 then
      raise exception 'Invalid repayment amount in restore payload';
    end if;
    v_rep_sum := v_rep_sum + v_rep_amt;
  end loop;

  v_principal := p_principal_amount::numeric(12, 2);
  v_repaid := p_repaid_amount::numeric(12, 2);
  v_interest := p_interest_amount::numeric(12, 2);

  if jsonb_array_length(v_repayments) > 0 and round(v_rep_sum, 2) <> round(v_repaid, 2) then
    raise exception 'Repayment history sum does not match repaid amount';
  end if;

  v_pm := case
    when p_payment_method in ('upi', 'cash', 'card', 'netbanking', 'wallet', 'other') then p_payment_method
    else 'upi'
  end;

  v_status := case
    when v_repaid >= v_principal then 'settled'
    when v_repaid > 0 then 'partial'
    when p_status in ('open', 'partial', 'settled') then p_status
    else 'open'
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
      v_inserted := true;
      exit;
    exception when unique_violation then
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

      -- Find an unmatched element in v_repayments matching amount + identity/date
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

-- 5. Least-privilege RPC grants
revoke execute on function public.record_udhar_repayment_atomic(
  uuid, numeric, date, text, text, text, text, text, text
) from public, anon;
grant execute on function public.record_udhar_repayment_atomic(
  uuid, numeric, date, text, text, text, text, text, text
) to authenticated, service_role;

revoke execute on function public.restore_udhar_entry_with_movements_atomic(
  uuid, text, text, numeric, numeric, numeric, date, date, text, text, text, boolean, text, jsonb, text, jsonb, jsonb
) from public, anon;
grant execute on function public.restore_udhar_entry_with_movements_atomic(
  uuid, text, text, numeric, numeric, numeric, date, date, text, text, text, boolean, text, jsonb, text, jsonb, jsonb
) to authenticated, service_role;
