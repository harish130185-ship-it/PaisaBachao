-- PaisaBachao V2.0 - Shopping Lists, Price Quotes, Store Fees, Wishlist, Recharge Plans, Offers, Bills, Contact

-- 1. Shopping Lists & Items
create table if not exists public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  family_id uuid references public.family_groups(id) on delete set null,
  is_shared boolean not null default false,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  unit text not null default 'pack',
  preferred_brand text,
  is_custom boolean not null default false,
  purchased boolean not null default false,
  local_shop_price numeric(10, 2) check (local_shop_price is null or local_shop_price >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_shopping_items_list on public.shopping_items (list_id);

-- 2. Store Fee & Min-Order Configs
create table if not exists public.store_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  store_name text not null,
  delivery_fee numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  platform_fee numeric(10, 2) not null default 0 check (platform_fee >= 0),
  min_order_amount numeric(10, 2) not null default 0 check (min_order_amount >= 0),
  free_delivery_above numeric(10, 2) check (free_delivery_above is null or free_delivery_above >= 0),
  discount_amount numeric(10, 2) not null default 0 check (discount_amount >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, store_name)
);

-- 3. Price Quotes (User-Verified / Manual / Authorized Adapter)
create table if not exists public.price_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id uuid not null references public.shopping_items(id) on delete cascade,
  store_name text not null,
  price numeric(10, 2) not null check (price >= 0),
  pack_quantity numeric(10, 3) not null default 1 check (pack_quantity > 0),
  pack_unit text not null default 'pack',
  discount_amount numeric(10, 2) not null default 0 check (discount_amount >= 0),
  in_stock boolean not null default true,
  pin_code text check (pin_code is null or pin_code ~ '^[0-9]{6}$'),
  data_source text not null default 'Manual entry',
  is_verified_live boolean not null default false,
  checked_at timestamptz not null default now()
);

create index if not exists idx_price_quotes_item on public.price_quotes (item_id, store_name);

-- 4. Wishlist & Price Drop Tracking
create table if not exists public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  store_name text,
  product_url text,
  target_price numeric(10, 2) not null check (target_price >= 0),
  current_price numeric(10, 2) not null check (current_price >= 0),
  price_history jsonb not null default '[]'::jsonb,
  notify_channel text not null default 'in_app' check (notify_channel in ('in_app', 'email', 'both')),
  is_paused boolean not null default false,
  data_source text not null default 'Manual price check',
  last_checked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 5. Mobile Recharge Plans
create table if not exists public.recharge_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  operator text not null check (operator in ('Jio', 'Airtel', 'Vi', 'BSNL')),
  price numeric(10, 2) not null check (price > 0),
  validity_days integer not null check (validity_days > 0),
  daily_data text,
  total_data text,
  calling_benefits text,
  sms_benefits text,
  official_url text,
  data_source text not null default 'User-entered',
  last_verified date not null default current_date,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

-- 6. Offers & Coupons
create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  title text not null,
  category text not null check (category in ('Shopping', 'Grocery', 'Recharge', 'Bank', 'Coupon', 'Gift Card')),
  merchant text not null,
  coupon_code text,
  description text,
  terms text,
  source_url text,
  expiry_date date,
  last_verified_date date not null default current_date,
  is_sponsored boolean not null default false,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

-- 7. Bill OCR Records
create table if not exists public.bill_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expense_id uuid references public.expenses(id) on delete set null,
  store_name text,
  bill_date date,
  total_amount numeric(12, 2),
  ocr_confidence numeric(5, 2),
  extracted_items jsonb not null default '[]'::jsonb,
  storage_path text,
  created_at timestamptz not null default now()
);

-- 8. Public Contact Inquiries
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  name text not null,
  email text not null,
  subject text not null,
  message text not null,
  created_at timestamptz not null default now()
);
