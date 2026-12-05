-- PaisaBachao V2.0 - Row Level Security, Storage Bucket, Triggers & RPCs

-- Helper: non-recursive family membership check
create or replace function public.is_family_member(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.family_members fm
    where fm.family_id = target_family_id
      and fm.user_id = auth.uid()
  );
$$;

create or replace function public.is_family_owner(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.family_groups fg
    where fg.id = target_family_id
      and fg.owner_id = auth.uid()
  );
$$;

-- Trigger: auto-create profile and default categories on user signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  display_name text;
begin
  display_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    split_part(coalesce(new.email, 'User'), '@', 1)
  );

  insert into public.profiles (id, email, name, avatar_url)
  values (
    new.id,
    coalesce(new.email, ''),
    display_name,
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  insert into public.expense_categories (user_id, name, is_default)
  values
    (new.id, 'Grocery', true),
    (new.id, 'Rent', true),
    (new.id, 'Electricity', true),
    (new.id, 'Travel', true),
    (new.id, 'EMI', true),
    (new.id, 'Shopping', true),
    (new.id, 'Health', true),
    (new.id, 'Other', true)
  on conflict (user_id, name) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Trigger: auto-add family owner as 'owner' in family_members on family creation
create or replace function public.handle_new_family_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_name text;
begin
  select name into owner_name from public.profiles where id = new.owner_id;
  insert into public.family_members (family_id, user_id, display_name, role)
  values (new.id, new.owner_id, coalesce(owner_name, 'Owner'), 'owner')
  on conflict (family_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_family_group_created on public.family_groups;
create trigger on_family_group_created
  after insert on public.family_groups
  for each row execute function public.handle_new_family_group();

-- RPC: accept a pending family invite code securely
create or replace function public.accept_family_invite(invite_code_input text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.family_invites;
  joiner_name text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into inv
  from public.family_invites
  where invite_code = upper(trim(invite_code_input))
    and status = 'pending'
    and expires_at > now()
  limit 1;

  if inv.id is null then
    raise exception 'Invite code is invalid or expired';
  end if;

  if inv.invited_email is not null and lower(inv.invited_email) <> lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'This invite was issued for a different email address';
  end if;

  select name into joiner_name from public.profiles where id = auth.uid();

  insert into public.family_members (family_id, user_id, display_name, role)
  values (inv.family_id, auth.uid(), coalesce(joiner_name, 'Member'), 'member')
  on conflict (family_id, user_id) do nothing;

  update public.family_invites
  set status = 'accepted'
  where id = inv.id;

  return inv.family_id;
end;
$$;

-- Enable RLS across all tables
alter table public.profiles enable row level security;
alter table public.family_groups enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;
alter table public.expense_categories enable row level security;
alter table public.incomes enable row level security;
alter table public.expenses enable row level security;
alter table public.savings_goals enable row level security;
alter table public.shopping_lists enable row level security;
alter table public.shopping_items enable row level security;
alter table public.store_configs enable row level security;
alter table public.price_quotes enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.recharge_plans enable row level security;
alter table public.offers enable row level security;
alter table public.bill_records enable row level security;
alter table public.contact_messages enable row level security;

-- Profiles policies
create policy "profiles_select_own" on public.profiles
  for select using (id = auth.uid());
create policy "profiles_insert_own" on public.profiles
  for insert with check (id = auth.uid());
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Family groups & members policies
create policy "family_groups_select" on public.family_groups
  for select using (owner_id = auth.uid() or public.is_family_member(id));
create policy "family_groups_insert" on public.family_groups
  for insert with check (owner_id = auth.uid());
create policy "family_groups_update" on public.family_groups
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "family_groups_delete" on public.family_groups
  for delete using (owner_id = auth.uid());

create policy "family_members_select" on public.family_members
  for select using (public.is_family_member(family_id) or public.is_family_owner(family_id));
create policy "family_members_insert_owner" on public.family_members
  for insert with check (public.is_family_owner(family_id));
create policy "family_members_delete_owner_or_self" on public.family_members
  for delete using (public.is_family_owner(family_id) or (user_id = auth.uid() and role <> 'owner'));

create policy "family_invites_select" on public.family_invites
  for select using (public.is_family_owner(family_id) or created_by = auth.uid());
create policy "family_invites_insert" on public.family_invites
  for insert with check (public.is_family_owner(family_id) and created_by = auth.uid());
create policy "family_invites_update" on public.family_invites
  for update using (public.is_family_owner(family_id));
create policy "family_invites_delete" on public.family_invites
  for delete using (public.is_family_owner(family_id));

-- Categories, Incomes, Goals, Store Configs, Wishlist, Bills
create policy "categories_own_all" on public.expense_categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "incomes_own_all" on public.incomes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "goals_own_all" on public.savings_goals
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "store_configs_own_all" on public.store_configs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "wishlist_own_all" on public.wishlist_items
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "bills_own_all" on public.bill_records
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Expenses: personal private stays strict; 'family' visibility shared read with family members
create policy "expenses_select_own_or_family" on public.expenses
  for select using (
    user_id = auth.uid()
    or (visibility = 'family' and family_id is not null and public.is_family_member(family_id))
  );
create policy "expenses_insert_own" on public.expenses
  for insert with check (
    user_id = auth.uid()
    and (family_id is null or public.is_family_member(family_id))
  );
create policy "expenses_update_own" on public.expenses
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "expenses_delete_own" on public.expenses
  for delete using (user_id = auth.uid());

-- Shopping lists & items (shared with family if is_shared = true)
create policy "shopping_lists_select" on public.shopping_lists
  for select using (
    user_id = auth.uid()
    or (is_shared = true and family_id is not null and public.is_family_member(family_id))
  );
create policy "shopping_lists_insert" on public.shopping_lists
  for insert with check (user_id = auth.uid());
create policy "shopping_lists_update" on public.shopping_lists
  for update using (
    user_id = auth.uid()
    or (is_shared = true and family_id is not null and public.is_family_member(family_id))
  );
create policy "shopping_lists_delete" on public.shopping_lists
  for delete using (user_id = auth.uid());

create policy "shopping_items_select" on public.shopping_items
  for select using (
    user_id = auth.uid()
    or exists (
      select 1 from public.shopping_lists sl
      where sl.id = shopping_items.list_id
        and sl.is_shared = true
        and sl.family_id is not null
        and public.is_family_member(sl.family_id)
    )
  );
create policy "shopping_items_write" on public.shopping_items
  for all using (
    user_id = auth.uid()
    or exists (
      select 1 from public.shopping_lists sl
      where sl.id = shopping_items.list_id
        and sl.is_shared = true
        and sl.family_id is not null
        and public.is_family_member(sl.family_id)
    )
  )
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.shopping_lists sl
      where sl.id = shopping_items.list_id
        and sl.is_shared = true
        and sl.family_id is not null
        and public.is_family_member(sl.family_id)
    )
  );

create policy "price_quotes_own_all" on public.price_quotes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Recharge plans & offers: public readable rows + own user rows
create policy "recharge_plans_select" on public.recharge_plans
  for select using (is_public = true or user_id = auth.uid());
create policy "recharge_plans_write" on public.recharge_plans
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "offers_select" on public.offers
  for select using (is_public = true or user_id = auth.uid());
create policy "offers_write" on public.offers
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Contact messages: insert allowed (anon or auth), select only own
create policy "contact_insert_any" on public.contact_messages
  for insert with check (true);
create policy "contact_select_own" on public.contact_messages
  for select using (user_id = auth.uid());

-- Private storage bucket for opt-in saved bill images
insert into storage.buckets (id, name, public)
values ('bill-uploads', 'bill-uploads', false)
on conflict (id) do nothing;

create policy "bill_uploads_own_select" on storage.objects
  for select using (
    bucket_id = 'bill-uploads'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
create policy "bill_uploads_own_insert" on storage.objects
  for insert with check (
    bucket_id = 'bill-uploads'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
create policy "bill_uploads_own_delete" on storage.objects
  for delete using (
    bucket_id = 'bill-uploads'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
