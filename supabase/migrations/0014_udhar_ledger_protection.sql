-- PaisaBachao V4.7 - Database-Enforced Linked Udhar Protection & Atomic Reversal / Edit
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: preserves migrations 0012 and 0013 completely.
--   * Never drops tables, never deletes or rewrites existing historical rows, never performs uncontrolled repair.
--   * Blocks direct authenticated UPDATE or DELETE on linked Udhar principal/repayment rows in `public.expenses`
--     (fixes the Net Worth drift bug at the database layer, not just in UI, protecting against stale APKs & REST calls).
--   * Permits safe mutations ONLY inside SECURITY DEFINER atomic Udhar RPCs via transaction-local GUC
--     `pb.allow_udhar_expense_mutation` (reset to 'false' immediately after each statement) OR when `auth.uid()`
--     is null (service_role maintenance / ON DELETE CASCADE during account deletion).
--   * Adds atomic, idempotent `reverse_udhar_repayment_atomic` and `update_udhar_entry_atomic` RPCs.
--   * DO NOT apply directly to production without staging validation and explicit owner approval.

-- 1. Database-layer guard trigger on public.expenses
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
         or new.notes is distinct from old.notes then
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

-- 2. Re-declare create_udhar_entry_atomic (0012 logic preserved + transaction-local guard flag)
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
      insert into public.udhar_entries (
        id, user_id, person_name, direction, principal_amount, repaid_amount,
        entry_date, due_date, status, account_id, payment_method, is_historical,
        notes, repayments, client_mutation_id, updated_at
      )
      values (
        v_target_id, v_uid, trim(p_person_name), p_direction, v_amount, 0,
        coalesce(p_entry_date, current_date), p_due_date, 'open',
        nullif(trim(coalesce(p_account_id, '')), ''), v_pm, coalesce(p_is_historical, false),
        nullif(trim(coalesce(p_notes, '')), ''), '[]'::jsonb, v_mut_id, now()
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

-- 3. Re-declare delete_udhar_entry_atomic (0012 logic + transaction-local guard flag)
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

-- 4. Atomic, idempotent single-repayment reversal (updates balance, outstanding & history together)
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

  -- Partition existing repayments into matched element vs remaining array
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

  update public.udhar_entries
  set
    repaid_amount = v_next_repaid,
    status = v_next_status,
    repayments = v_remaining_reps,
    updated_at = now()
  where id = v_udhar.id
    and user_id = v_uid
  returning * into v_udhar;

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

-- 5. Atomic Udhar metadata update (keeps linked expense party name/description synchronized)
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

  update public.udhar_entries
  set
    person_name = v_clean_person,
    due_date = p_due_date,
    notes = nullif(trim(coalesce(p_notes, '')), ''),
    updated_at = now()
  where id = v_udhar.id
    and user_id = v_uid
  returning * into v_udhar;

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

-- 6. Least-privilege RPC grants
revoke execute on function public.create_udhar_entry_atomic(
  uuid, text, text, numeric, date, date, text, text, boolean, text, text, text
) from public, anon;
grant execute on function public.create_udhar_entry_atomic(
  uuid, text, text, numeric, date, date, text, text, boolean, text, text, text
) to authenticated, service_role;

revoke execute on function public.delete_udhar_entry_atomic(uuid) from public, anon;
grant execute on function public.delete_udhar_entry_atomic(uuid) to authenticated, service_role;

revoke execute on function public.reverse_udhar_repayment_atomic(uuid, text, text) from public, anon;
grant execute on function public.reverse_udhar_repayment_atomic(uuid, text, text) to authenticated, service_role;

revoke execute on function public.update_udhar_entry_atomic(uuid, text, date, text) from public, anon;
grant execute on function public.update_udhar_entry_atomic(uuid, text, date, text) to authenticated, service_role;
