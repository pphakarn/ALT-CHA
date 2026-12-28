-- ============================================================================
-- Alt Cha — Fresh Fruit Tea Costing, Pricing & Accounting Schema (Supabase)
-- Paste and run this entire script in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- Helper trigger function for updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 1. shop_settings (1 row per shop owner)
-- ============================================================================
create table if not exists public.shop_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  shop_name text not null default 'Alt Cha',
  target_monthly_units integer not null default 1500 check (target_monthly_units > 0),
  target_food_cost_pct numeric(5,2) not null default 35.00 check (target_food_cost_pct > 0 and target_food_cost_pct < 100),
  waste_buffer_pct numeric(5,2) not null default 8.00 check (waste_buffer_pct >= 0 and waste_buffer_pct < 100),
  delivery_gp_pct numeric(5,2) not null default 32.10 check (delivery_gp_pct >= 0 and delivery_gp_pct < 100),
  vat_pct numeric(5,2) not null default 0.00 check (vat_pct >= 0 and vat_pct < 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_shop_settings_updated_at on public.shop_settings;
create trigger trg_shop_settings_updated_at
  before update on public.shop_settings
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 2. fixed_costs (ค่าใช้จ่ายคงที่รายเดือน เช่น ค่าเช่า ค่าน้ำไฟ ค่าแรง)
-- ============================================================================
create table if not exists public.fixed_costs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  category text not null default 'other'
    check (category in ('rent', 'utilities', 'labor', 'marketing', 'depreciation', 'other')),
  monthly_amount numeric(12,2) not null check (monthly_amount >= 0),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fixed_costs_user_id on public.fixed_costs(user_id);

drop trigger if exists trg_fixed_costs_updated_at on public.fixed_costs;
create trigger trg_fixed_costs_updated_at
  before update on public.fixed_costs
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. ingredients (คลังวัตถุดิบ & แพ็กเกจจิ้ง พร้อม % Yield หลังปอก/คั้น)
-- ============================================================================
create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  category text not null default 'fruit'
    check (category in ('fruit', 'tea', 'sweetener', 'topping', 'packaging', 'ice_water', 'other')),
  purchase_price numeric(12,2) not null check (purchase_price >= 0),
  purchase_quantity numeric(12,3) not null check (purchase_quantity > 0),
  unit text not null default 'g',
  yield_pct numeric(5,2) not null default 100.00 check (yield_pct > 0 and yield_pct <= 100),
  effective_unit_cost numeric(14,6) generated always as (
    purchase_price / (purchase_quantity * (yield_pct / 100.0))
  ) stored,
  supplier text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ingredients_user_id on public.ingredients(user_id);

drop trigger if exists trg_ingredients_updated_at on public.ingredients;
create trigger trg_ingredients_updated_at
  before update on public.ingredients
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 4. recipes (เมนูขายจริง & สูตรเบส เช่น น้ำชาต้ม 1 หม้อ)
-- ============================================================================
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  is_sub_recipe boolean not null default false,
  container_type text not null default 'cup'
    check (container_type in ('cup', 'bottle', 'batch')),
  size_label text,
  yield_quantity numeric(12,3) not null default 1 check (yield_quantity > 0),
  yield_unit text not null default 'unit',
  selling_price numeric(12,2) check (selling_price is null or selling_price >= 0),
  delivery_price numeric(12,2) check (delivery_price is null or delivery_price >= 0),
  custom_waste_pct numeric(5,2) check (custom_waste_pct is null or (custom_waste_pct >= 0 and custom_waste_pct < 100)),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_recipes_user_id on public.recipes(user_id);

drop trigger if exists trg_recipes_updated_at on public.recipes;
create trigger trg_recipes_updated_at
  before update on public.recipes
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. recipe_items (ส่วนผสมในแต่ละสูตร: อ้างอิงวัตถุดิบ หรือ สูตรเบส)
-- ============================================================================
create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  sub_recipe_id uuid references public.recipes(id) on delete restrict,
  quantity numeric(12,3) not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_recipe_item_source check (
    (ingredient_id is not null and sub_recipe_id is null)
    or (ingredient_id is null and sub_recipe_id is not null)
  ),
  constraint chk_recipe_item_no_self_ref check (
    sub_recipe_id is null or sub_recipe_id <> recipe_id
  )
);

create index if not exists idx_recipe_items_recipe_id on public.recipe_items(recipe_id);
create index if not exists idx_recipe_items_user_id on public.recipe_items(user_id);

drop trigger if exists trg_recipe_items_updated_at on public.recipe_items;
create trigger trg_recipe_items_updated_at
  before update on public.recipe_items
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 6. transactions (สมุดบัญชีรายรับ–รายจ่ายประจำวัน)
-- ============================================================================
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  transaction_date date not null default current_date,
  type text not null check (type in ('income', 'expense')),
  category text not null check (category in (
    'sales_store',
    'sales_delivery',
    'sales_other',
    'ingredient_purchase',
    'packaging_purchase',
    'fixed_cost',
    'waste_spoilage',
    'marketing',
    'equipment',
    'other_expense'
  )),
  payment_method text not null default 'transfer'
    check (payment_method in ('cash', 'transfer', 'grab', 'lineman', 'shopeefood', 'robinhood', 'other')),
  gross_amount numeric(12,2) not null check (gross_amount >= 0),
  gp_fee numeric(12,2) not null default 0 check (gp_fee >= 0),
  net_amount numeric(12,2) generated always as (gross_amount - gp_fee) stored,
  units_sold integer check (units_sold is null or units_sold >= 0),
  description text,
  receipt_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date on public.transactions(user_id, transaction_date desc);

drop trigger if exists trg_transactions_updated_at on public.transactions;
create trigger trg_transactions_updated_at
  before update on public.transactions
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Row Level Security (RLS) — เฉพาะเจ้าของบัญชีเท่านั้นที่ดูและแก้ไขข้อมูลตัวเองได้
-- ============================================================================
alter table public.shop_settings enable row level security;
alter table public.fixed_costs enable row level security;
alter table public.ingredients enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.transactions enable row level security;

-- shop_settings policies
drop policy if exists "shop_settings_own_all" on public.shop_settings;
create policy "shop_settings_own_all" on public.shop_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- fixed_costs policies
drop policy if exists "fixed_costs_own_all" on public.fixed_costs;
create policy "fixed_costs_own_all" on public.fixed_costs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ingredients policies
drop policy if exists "ingredients_own_all" on public.ingredients;
create policy "ingredients_own_all" on public.ingredients
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- recipes policies
drop policy if exists "recipes_own_all" on public.recipes;
create policy "recipes_own_all" on public.recipes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- recipe_items policies
drop policy if exists "recipe_items_own_all" on public.recipe_items;
create policy "recipe_items_own_all" on public.recipe_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- transactions policies
drop policy if exists "transactions_own_all" on public.transactions;
create policy "transactions_own_all" on public.transactions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
