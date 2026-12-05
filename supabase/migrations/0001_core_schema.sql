-- PaisaBachao V2.0 - Core Schema (Profiles, Family Groups, Budgets, Incomes, Expenses, Goals)

create extension if not exists "pgcrypto";

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default 'PaisaBachao User',
  avatar_url text,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'hi', 'hg')),
  city text,
  pin_code text check (pin_code is null or pin_code ~ '^[0-9]{6}$'),
  monthly_budget numeric(12, 2) not null default 25000 check (monthly_budget >= 0),
  monthly_income numeric(12, 2) check (monthly_income is null or monthly_income >= 0),
  approx_grocery_expense numeric(12, 2) check (approx_grocery_expense is null or approx_grocery_expense >= 0),
  family_size integer not null default 1 check (family_size >= 1 and family_size <= 50),
  preferred_platforms text[] not null default array['Amazon', 'Flipkart', 'Blinkit', 'BigBasket', 'Local shop'],
  currency text not null default 'INR' check (currency in ('INR', 'USD')),
  notifications jsonb not null default '{"budgetAlerts":true,"billReminders":true,"priceDrops":false,"emailDigest":false}'::jsonb,
  onboarding_completed boolean not null default false,
  onboarding_skipped boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Family Groups & Invites
create table if not exists public.family_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  shared_monthly_budget numeric(12, 2) not null default 25000 check (shared_monthly_budget >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.family_members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.family_groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  display_name text not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  unique (family_id, user_id)
);

create table if not exists public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.family_groups(id) on delete cascade,
  invited_email text,
  invite_code text not null unique,
  role text not null default 'member' check (role in ('member')),
  created_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

-- 3. Custom & Default Expense Categories
create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  monthly_limit numeric(12, 2) check (monthly_limit is null or monthly_limit >= 0),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- 4. Income Entries
create table if not exists public.incomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null,
  amount numeric(12, 2) not null check (amount >= 0),
  frequency text not null default 'monthly' check (frequency in ('monthly', 'weekly', 'one-time')),
  received_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

-- 5. Expenses (Personal Private + Optional Shared Family Visibility)
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  family_id uuid references public.family_groups(id) on delete set null,
  visibility text not null default 'private' check (visibility in ('private', 'family')),
  description text not null,
  amount numeric(12, 2) not null check (amount >= 0),
  category text not null,
  member_label text not null default 'Me',
  expense_date date not null default current_date,
  is_recurring boolean not null default false,
  recurrence_interval text check (recurrence_interval in ('daily', 'weekly', 'monthly', 'yearly')),
  next_due_date date,
  bill_storage_path text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_expenses_user_date on public.expenses (user_id, expense_date desc);
create index if not exists idx_expenses_family on public.expenses (family_id, visibility, expense_date desc);

-- 6. Savings Goals
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  target_amount numeric(12, 2) not null check (target_amount > 0),
  saved_amount numeric(12, 2) not null default 0 check (saved_amount >= 0),
  target_date date,
  status text not null default 'active' check (status in ('active', 'completed', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
