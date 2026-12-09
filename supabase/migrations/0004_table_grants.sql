-- PaisaBachao V2.0 - Explicit Schema & Table Privileges for Supabase Data API
-- Safe alongside RLS in 0003_rls_and_functions.sql: RLS policies enforce per-user & family access.

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.profiles,
  public.family_groups,
  public.family_members,
  public.family_invites,
  public.expense_categories,
  public.incomes,
  public.expenses,
  public.savings_goals,
  public.shopping_lists,
  public.shopping_items,
  public.store_configs,
  public.price_quotes,
  public.wishlist_items,
  public.recharge_plans,
  public.offers,
  public.bill_records,
  public.contact_messages
to authenticated, service_role;

grant select on table
  public.offers,
  public.recharge_plans
to anon;

grant insert on table
  public.contact_messages
to anon;

grant usage, select on all sequences in schema public to anon, authenticated, service_role;

grant execute on function
  public.is_family_member(uuid),
  public.is_family_owner(uuid),
  public.accept_family_invite(text)
to authenticated, service_role;
