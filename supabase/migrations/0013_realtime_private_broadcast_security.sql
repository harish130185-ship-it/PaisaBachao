-- PaisaBachao V4.6 - Server-Enforced Private Realtime Broadcast Security
-- Fixes cross-user DELETE metadata (UUID) leaks on unfiltered postgres_changes subscriptions.
--
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: never drops tables, never modifies or deletes user data.
--   * Removes all 24 sensitive user/family tables from the `supabase_realtime` postgres_changes
--     publication so NO wildcard or unfiltered subscriber (even authenticated) can ever receive
--     another user's INSERT, UPDATE, or DELETE event or deleted row UUID.
--   * Replaces postgres_changes with PRIVATE Realtime Broadcast (`private := true`) carrying ONLY
--     minimal invalidation metadata (`{"table": ..., "op": ...}` — zero row IDs, zero amounts,
--     zero names, zero notes, zero emails). Clients re-fetch authoritative rows via RLS-enforced REST.
--   * Strict RLS policy on `realtime.messages` restricts SELECT (subscribe) to exact lowercase UUID
--     topics:
--       - `pb-user:<auth.uid()>` for personal owner-scoped sync
--       - `pb-family:<family_id>` ONLY for verified family owners/members
--   * No client INSERT/UPDATE/DELETE policy on `realtime.messages` (clients cannot spoof broadcasts),
--     and NO anon policies anywhere.
--   * Company membership NEVER grants access to `pb-user:*` or `pb-family:*` topics.
--   * Safe rollback: re-add tables to publication only if strictly required (not recommended) or
--     drop triggers + policy; existing app data and REST/RPC operations are completely unaffected.
--   * DO NOT apply directly to production without staging validation and owner approval.

-- 1. Remove all personal/family financial & account tables from `supabase_realtime` postgres_changes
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
    'bill_reminders',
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
      execute format('alter publication supabase_realtime drop table public.%I', tbl);
    exception
      when undefined_object then null;
      when undefined_table then null;
      when object_not_in_prerequisite_state then null;
    end;
  end loop;
end $$;

-- 2. Strict server-side topic authorization helper (exact lowercase UUID format, deny-by-default)
create or replace function public.can_subscribe_realtime_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target_uid text;
  v_family_uuid uuid;
begin
  if v_uid is null or p_topic is null then
    return false;
  end if;

  -- Strictly owner-scoped personal channel: pb-user:<lowercase-uuid>
  if p_topic ~ '^pb-user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_target_uid := substring(p_topic from 9);
    return v_target_uid = lower(v_uid::text);
  end if;

  -- Strictly family-scoped shared channel: pb-family:<lowercase-uuid>
  if p_topic ~ '^pb-family:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    begin
      v_family_uuid := substring(p_topic from 11)::uuid;
    exception when invalid_text_representation then
      return false;
    end;
    return public.is_family_owner(v_family_uuid) or public.is_family_member(v_family_uuid);
  end if;

  return false;
end;
$$;

revoke execute on function public.can_subscribe_realtime_topic(text) from public, anon;
grant execute on function public.can_subscribe_realtime_topic(text) to authenticated, service_role;

-- 3. Narrow RLS policy on realtime.messages (private Broadcast SELECT only; NO client INSERT/spoofing; NO anon)
do $$
begin
  if to_regclass('realtime.messages') is not null then
    -- RLS is pre-enabled on Supabase-managed realtime.messages; only alter if currently disabled
    if not exists (
      select 1 from pg_tables
      where schemaname = 'realtime' and tablename = 'messages' and rowsecurity = true
    ) then
      alter table realtime.messages enable row level security;
    end if;
    drop policy if exists "pb_realtime_private_broadcast_select" on realtime.messages;
    create policy "pb_realtime_private_broadcast_select"
      on realtime.messages
      for select
      to authenticated
      using (
        extension = 'broadcast'
        and public.can_subscribe_realtime_topic(realtime.topic())
      );
  end if;
end $$;

-- 4. Internal helper to emit minimal private invalidation signals (zero row IDs or sensitive data)
create or replace function public.pb_emit_sync_signal(
  p_topic text,
  p_table text,
  p_op text
)
returns void
language plpgsql
security definer
set search_path = public, realtime
as $$
begin
  if p_topic is null or p_topic = '' then
    return;
  end if;

  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    perform realtime.send(
      jsonb_build_object('table', p_table, 'op', p_op),
      'pb_sync',
      p_topic,
      true
    );
  end if;
end;
$$;

revoke execute on function public.pb_emit_sync_signal(text, text, text) from public, anon, authenticated;
grant execute on function public.pb_emit_sync_signal(text, text, text) to service_role;

-- 5. Trigger functions (strictly owner-scoped, plus authorized shared family topics only)
create or replace function public.tg_pb_sync_profile()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_old_id uuid;
  v_new_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_id := old.id;
    if v_old_id is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_id::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_id := new.id;
    if v_new_id is not null and (tg_op = 'INSERT' or v_new_id is distinct from v_old_id) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_id::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_owner()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_old_uid uuid;
  v_new_uid uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_uid := old.user_id;
    if v_old_uid is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_uid::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_uid := new.user_id;
    if v_new_uid is not null and (tg_op = 'INSERT' or v_new_uid is distinct from v_old_uid) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_uid::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_expenses()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_old_uid uuid := null;
  v_new_uid uuid := null;
  v_old_fam uuid := null;
  v_new_fam uuid := null;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_uid := old.user_id;
    if old.visibility = 'family' then
      v_old_fam := old.family_id;
    end if;
    if v_old_uid is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_uid::text), tg_table_name, tg_op);
    end if;
    if v_old_fam is not null then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_old_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_uid := new.user_id;
    if new.visibility = 'family' then
      v_new_fam := new.family_id;
    end if;
    if v_new_uid is not null and (tg_op = 'INSERT' or v_new_uid is distinct from v_old_uid) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_uid::text), tg_table_name, tg_op);
    end if;
    if v_new_fam is not null and (tg_op = 'INSERT' or v_new_fam is distinct from v_old_fam) then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_new_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_shopping_lists()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_old_uid uuid := null;
  v_new_uid uuid := null;
  v_old_fam uuid := null;
  v_new_fam uuid := null;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_uid := old.user_id;
    if old.is_shared = true then
      v_old_fam := old.family_id;
    end if;
    if v_old_uid is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_uid::text), tg_table_name, tg_op);
    end if;
    if v_old_fam is not null then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_old_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_uid := new.user_id;
    if new.is_shared = true then
      v_new_fam := new.family_id;
    end if;
    if v_new_uid is not null and (tg_op = 'INSERT' or v_new_uid is distinct from v_old_uid) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_uid::text), tg_table_name, tg_op);
    end if;
    if v_new_fam is not null and (tg_op = 'INSERT' or v_new_fam is distinct from v_old_fam) then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_new_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_shopping_items()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_old_uid uuid := null;
  v_new_uid uuid := null;
  v_old_fam uuid := null;
  v_new_fam uuid := null;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_uid := old.user_id;
    if v_old_uid is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_uid::text), tg_table_name, tg_op);
    end if;
    select sl.family_id into v_old_fam
    from public.shopping_lists sl
    where sl.id = old.list_id and sl.is_shared = true and sl.family_id is not null;
    if v_old_fam is not null then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_old_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_uid := new.user_id;
    if v_new_uid is not null and (tg_op = 'INSERT' or v_new_uid is distinct from v_old_uid) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_uid::text), tg_table_name, tg_op);
    end if;
    select sl.family_id into v_new_fam
    from public.shopping_lists sl
    where sl.id = new.list_id and sl.is_shared = true and sl.family_id is not null;
    if v_new_fam is not null and (tg_op = 'INSERT' or v_new_fam is distinct from v_old_fam) then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_new_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_family_groups()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    if old.owner_id is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(old.owner_id::text), tg_table_name, tg_op);
    end if;
    perform public.pb_emit_sync_signal('pb-family:' || lower(old.id::text), tg_table_name, tg_op);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(new.owner_id::text), tg_table_name, tg_op);
    end if;
    if tg_op = 'INSERT' then
      perform public.pb_emit_sync_signal('pb-family:' || lower(new.id::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_family_members()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_old_uid uuid := null;
  v_new_uid uuid := null;
  v_old_fam uuid := null;
  v_new_fam uuid := null;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_uid := old.user_id;
    v_old_fam := old.family_id;
    if v_old_uid is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_uid::text), tg_table_name, tg_op);
    end if;
    if v_old_fam is not null then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_old_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_uid := new.user_id;
    v_new_fam := new.family_id;
    if v_new_uid is not null and (tg_op = 'INSERT' or v_new_uid is distinct from v_old_uid) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_uid::text), tg_table_name, tg_op);
    end if;
    if v_new_fam is not null and (tg_op = 'INSERT' or v_new_fam is distinct from v_old_fam) then
      perform public.pb_emit_sync_signal('pb-family:' || lower(v_new_fam::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.tg_pb_sync_family_invites()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_owner uuid := null;
  v_old_creator uuid := null;
  v_new_creator uuid := null;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_creator := old.created_by;
    if v_old_creator is not null then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_old_creator::text), tg_table_name, tg_op);
    end if;
    select fg.owner_id into v_owner from public.family_groups fg where fg.id = old.family_id;
    if v_owner is not null and v_owner is distinct from v_old_creator then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_owner::text), tg_table_name, tg_op);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_creator := new.created_by;
    if v_new_creator is not null and (tg_op = 'INSERT' or v_new_creator is distinct from v_old_creator) then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_new_creator::text), tg_table_name, tg_op);
    end if;
    select fg.owner_id into v_owner from public.family_groups fg where fg.id = new.family_id;
    if v_owner is not null and v_owner is distinct from v_new_creator and v_owner is distinct from v_old_creator then
      perform public.pb_emit_sync_signal('pb-user:' || lower(v_owner::text), tg_table_name, tg_op);
    end if;
  end if;
  return null;
end;
$$;

-- Revoke direct execution of all trigger functions from PUBLIC, anon, authenticated
revoke execute on function public.tg_pb_sync_profile() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_owner() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_expenses() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_shopping_lists() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_shopping_items() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_family_groups() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_family_members() from public, anon, authenticated;
revoke execute on function public.tg_pb_sync_family_invites() from public, anon, authenticated;

-- 6. Attach idempotent AFTER INSERT OR UPDATE OR DELETE triggers on all 24 synced tables
drop trigger if exists trg_pb_sync_profiles on public.profiles;
create trigger trg_pb_sync_profiles
  after insert or update or delete on public.profiles
  for each row execute function public.tg_pb_sync_profile();

drop trigger if exists trg_pb_sync_expenses on public.expenses;
create trigger trg_pb_sync_expenses
  after insert or update or delete on public.expenses
  for each row execute function public.tg_pb_sync_expenses();

drop trigger if exists trg_pb_sync_shopping_lists on public.shopping_lists;
create trigger trg_pb_sync_shopping_lists
  after insert or update or delete on public.shopping_lists
  for each row execute function public.tg_pb_sync_shopping_lists();

drop trigger if exists trg_pb_sync_shopping_items on public.shopping_items;
create trigger trg_pb_sync_shopping_items
  after insert or update or delete on public.shopping_items
  for each row execute function public.tg_pb_sync_shopping_items();

drop trigger if exists trg_pb_sync_family_groups on public.family_groups;
create trigger trg_pb_sync_family_groups
  after insert or update or delete on public.family_groups
  for each row execute function public.tg_pb_sync_family_groups();

drop trigger if exists trg_pb_sync_family_members on public.family_members;
create trigger trg_pb_sync_family_members
  after insert or update or delete on public.family_members
  for each row execute function public.tg_pb_sync_family_members();

drop trigger if exists trg_pb_sync_family_invites on public.family_invites;
create trigger trg_pb_sync_family_invites
  after insert or update or delete on public.family_invites
  for each row execute function public.tg_pb_sync_family_invites();

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'incomes',
    'expense_categories',
    'savings_goals',
    'finance_accounts',
    'udhar_entries',
    'recurring_rules',
    'bill_reminders',
    'store_configs',
    'price_quotes',
    'wishlist_items',
    'offers',
    'recharge_plans',
    'saved_basket_comparisons',
    'bill_records',
    'product_price_history',
    'backup_connections',
    'backup_logs'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I', 'trg_pb_sync_' || tbl, tbl);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.tg_pb_sync_owner()',
      'trg_pb_sync_' || tbl,
      tbl
    );
  end loop;
end $$;
