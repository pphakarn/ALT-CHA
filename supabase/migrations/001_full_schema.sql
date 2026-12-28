-- ============================================================================
-- Fruit Tea Shop Manager (Alt Cha) — Full Database Schema (Sprint 1-7)
-- Policy: FIFO Inventory & Costing | Supabase Hosted | Single-owner MVP
-- Run this script in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- Clean up old Phase 0 draft tables if present so this migration runs cleanly
drop table if exists public.recipe_items cascade;
drop table if exists public.recipes cascade;
drop table if exists public.ingredients cascade;
drop table if exists public.fixed_costs cascade;
drop table if exists public.shop_settings cascade;
drop table if exists public.transactions cascade;

-- ============================================================================
-- Shared Trigger Function: set_updated_at
-- ============================================================================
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
-- 5.1 CORE TABLES: shops, profiles, units, unit_conversions
-- ============================================================================
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Alt Cha',
  currency text not null default 'THB',
  timezone text not null default 'Asia/Bangkok',
  default_bottle_ml integer not null default 380 check (default_bottle_ml > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shops_owner_id on public.shops(owner_id);

drop trigger if exists trg_shops_updated_at on public.shops;
create trigger trg_shops_updated_at
  before update on public.shops
  for each row execute function public.set_updated_at();

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  full_name text,
  role text not null default 'owner' check (role in ('owner')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_shop_id on public.profiles(shop_id);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Helper function for RLS: check if current authenticated user belongs to shop
create or replace function public.is_shop_owner(target_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.shops s
    where s.id = target_shop_id
      and s.owner_id = auth.uid()
  );
$$;

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  code text not null,
  name text not null,
  unit_type text not null default 'weight'
    check (unit_type in ('weight', 'volume', 'count')),
  is_base boolean not null default false,
  created_at timestamptz not null default now(),
  unique (shop_id, code)
);

create index if not exists idx_units_shop_id on public.units(shop_id);

create table if not exists public.unit_conversions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  from_unit_id uuid not null references public.units(id) on delete cascade,
  to_unit_id uuid not null references public.units(id) on delete cascade,
  multiplier numeric(16,6) not null check (multiplier > 0),
  created_at timestamptz not null default now(),
  unique (shop_id, from_unit_id, to_unit_id),
  check (from_unit_id <> to_unit_id)
);

create index if not exists idx_unit_conversions_shop_id on public.unit_conversions(shop_id);

-- ============================================================================
-- 5.2 MASTER DATA: categories, ingredients, packaging, equipment, suppliers
-- ============================================================================
create table if not exists public.ingredient_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (shop_id, name)
);

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  category_id uuid references public.ingredient_categories(id) on delete set null,
  purchase_unit_id uuid not null references public.units(id) on delete restrict,
  usage_unit_id uuid not null references public.units(id) on delete restrict,
  minimum_stock numeric(14,3) not null default 0 check (minimum_stock >= 0),
  default_yield_pct numeric(5,2) not null default 100.00 check (default_yield_pct > 0 and default_yield_pct <= 100),
  is_perishable boolean not null default true,
  is_active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ingredients_shop_id on public.ingredients(shop_id);

drop trigger if exists trg_ingredients_updated_at on public.ingredients;
create trigger trg_ingredients_updated_at
  before update on public.ingredients
  for each row execute function public.set_updated_at();

create table if not exists public.packaging_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (shop_id, name)
);

create table if not exists public.packaging_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  category_id uuid references public.packaging_categories(id) on delete set null,
  unit_id uuid not null references public.units(id) on delete restrict,
  size_ml integer check (size_ml is null or size_ml > 0),
  minimum_stock numeric(14,3) not null default 0 check (minimum_stock >= 0),
  is_active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_packaging_items_shop_id on public.packaging_items(shop_id);

drop trigger if exists trg_packaging_items_updated_at on public.packaging_items;
create trigger trg_packaging_items_updated_at
  before update on public.packaging_items
  for each row execute function public.set_updated_at();

create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  purchase_price numeric(12,2) not null check (purchase_price >= 0),
  purchased_at date not null default current_date,
  useful_life_months integer not null default 24 check (useful_life_months > 0),
  salvage_value numeric(12,2) not null default 0 check (salvage_value >= 0),
  monthly_depreciation numeric(12,2) generated always as (
    round(greatest(purchase_price - salvage_value, 0) / useful_life_months, 2)
  ) stored,
  is_active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_equipment_shop_id on public.equipment(shop_id);

drop trigger if exists trg_equipment_updated_at on public.equipment;
create trigger trg_equipment_updated_at
  before update on public.equipment
  for each row execute function public.set_updated_at();

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  contact_name text,
  phone text,
  address text,
  note text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_suppliers_shop_id on public.suppliers(shop_id);

drop trigger if exists trg_suppliers_updated_at on public.suppliers;
create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 5.3 PURCHASING: purchases, purchase_items, purchase_cost_allocations
-- ============================================================================
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  purchase_number text not null,
  purchased_at timestamptz not null default now(),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  other_cost numeric(12,2) not null default 0 check (other_cost >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  allocation_method text not null default 'value'
    check (allocation_method in ('value', 'weight', 'quantity')),
  payment_status text not null default 'paid'
    check (payment_status in ('paid', 'unpaid', 'partial')),
  status text not null default 'completed'
    check (status in ('draft', 'completed', 'cancelled')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, purchase_number)
);

create index if not exists idx_purchases_shop_date on public.purchases(shop_id, purchased_at desc);

drop trigger if exists trg_purchases_updated_at on public.purchases;
create trigger trg_purchases_updated_at
  before update on public.purchases
  for each row execute function public.set_updated_at();

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  item_type text not null check (item_type in ('ingredient', 'packaging')),
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  packaging_item_id uuid references public.packaging_items(id) on delete restrict,
  quantity numeric(14,3) not null check (quantity > 0),
  purchase_unit_id uuid not null references public.units(id) on delete restrict,
  unit_price numeric(14,4) not null check (unit_price >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  received_quantity numeric(14,3) not null check (received_quantity >= 0),
  expiry_date date,
  created_at timestamptz not null default now(),
  check (
    (item_type = 'ingredient' and ingredient_id is not null and packaging_item_id is null)
    or (item_type = 'packaging' and packaging_item_id is not null and ingredient_id is null)
  )
);

create index if not exists idx_purchase_items_purchase_id on public.purchase_items(purchase_id);

create table if not exists public.purchase_cost_allocations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  purchase_item_id uuid not null references public.purchase_items(id) on delete cascade,
  allocated_discount numeric(12,2) not null default 0,
  allocated_delivery_fee numeric(12,2) not null default 0,
  allocated_other_cost numeric(12,2) not null default 0,
  final_line_cost numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 5.4 INVENTORY & PREPARATION: lots, movements, batches, waste, counts
-- ============================================================================
create table if not exists public.inventory_lots (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  item_type text not null check (item_type in ('ingredient', 'packaging')),
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  packaging_item_id uuid references public.packaging_items(id) on delete restrict,
  purchase_item_id uuid references public.purchase_items(id) on delete set null,
  lot_stage text not null default 'raw' check (lot_stage in ('raw', 'prepared')),
  lot_code text not null,
  received_quantity numeric(14,3) not null check (received_quantity >= 0),
  remaining_quantity numeric(14,3) not null check (remaining_quantity >= 0),
  unit_id uuid not null references public.units(id) on delete restrict,
  unit_cost numeric(14,6) not null check (unit_cost >= 0),
  received_at timestamptz not null default now(),
  expiry_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (item_type = 'ingredient' and ingredient_id is not null and packaging_item_id is null)
    or (item_type = 'packaging' and packaging_item_id is not null and ingredient_id is null)
  )
);

create index if not exists idx_inventory_lots_fifo on public.inventory_lots(shop_id, item_type, ingredient_id, packaging_item_id, received_at asc);

drop trigger if exists trg_inventory_lots_updated_at on public.inventory_lots;
create trigger trg_inventory_lots_updated_at
  before update on public.inventory_lots
  for each row execute function public.set_updated_at();

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  lot_id uuid references public.inventory_lots(id) on delete set null,
  item_type text not null check (item_type in ('ingredient', 'packaging')),
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  packaging_item_id uuid references public.packaging_items(id) on delete restrict,
  movement_type text not null check (movement_type in (
    'purchase_in', 'prep_out', 'prep_in', 'sale_out', 'sale_return', 'waste_out', 'adjustment'
  )),
  quantity_delta numeric(14,3) not null,
  unit_id uuid not null references public.units(id) on delete restrict,
  unit_cost numeric(14,6) not null default 0,
  total_cost numeric(12,2) not null default 0,
  reference_type text,
  reference_id uuid,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_movements_shop_created on public.stock_movements(shop_id, created_at desc);

create table if not exists public.preparation_batches (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  source_lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  output_lot_id uuid references public.inventory_lots(id) on delete set null,
  input_quantity numeric(14,3) not null check (input_quantity > 0),
  output_quantity numeric(14,3) not null check (output_quantity > 0),
  waste_quantity numeric(14,3) generated always as (greatest(input_quantity - output_quantity, 0)) stored,
  yield_percent numeric(6,2) generated always as (round((output_quantity / input_quantity) * 100.0, 2)) stored,
  total_cost numeric(12,2) not null check (total_cost >= 0),
  usable_unit_cost numeric(14,6) generated always as (total_cost / output_quantity) stored,
  prepared_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_prep_batches_shop_date on public.preparation_batches(shop_id, prepared_at desc);

create table if not exists public.waste_records (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  lot_id uuid references public.inventory_lots(id) on delete set null,
  item_type text not null check (item_type in ('ingredient', 'packaging')),
  ingredient_id uuid references public.ingredients(id) on delete restrict,
  packaging_item_id uuid references public.packaging_items(id) on delete restrict,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_id uuid not null references public.units(id) on delete restrict,
  unit_cost numeric(14,6) not null default 0,
  total_cost numeric(12,2) not null default 0,
  reason text not null default 'expired'
    check (reason in ('expired', 'spoiled', 'damaged', 'prep_loss', 'spilled', 'other')),
  recorded_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_waste_records_shop_date on public.waste_records(shop_id, recorded_at desc);

create table if not exists public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  counted_at timestamptz not null default now(),
  status text not null default 'completed' check (status in ('draft', 'completed')),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_count_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  inventory_count_id uuid not null references public.inventory_counts(id) on delete cascade,
  lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  system_quantity numeric(14,3) not null,
  counted_quantity numeric(14,3) not null check (counted_quantity >= 0),
  variance_quantity numeric(14,3) generated always as (counted_quantity - system_quantity) stored,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 5.5 RECIPE & COSTING: menus, recipes (versioned), recipe_items, recipe_packaging, cost_snapshots
-- ============================================================================
create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  bottle_size_ml integer not null default 380 check (bottle_size_ml > 0),
  storefront_price numeric(12,2) check (storefront_price is null or storefront_price >= 0),
  delivery_price numeric(12,2) check (delivery_price is null or delivery_price >= 0),
  is_active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_menus_shop_id on public.menus(shop_id);

drop trigger if exists trg_menus_updated_at on public.menus;
create trigger trg_menus_updated_at
  before update on public.menus
  for each row execute function public.set_updated_at();

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  menu_id uuid not null references public.menus(id) on delete cascade,
  version integer not null default 1 check (version > 0),
  status text not null default 'active' check (status in ('draft', 'active', 'archived')),
  effective_from timestamptz not null default now(),
  total_volume_ml integer not null default 380 check (total_volume_ml > 0),
  direct_labor_cost numeric(12,2) not null default 0 check (direct_labor_cost >= 0),
  overhead_cost numeric(12,2) not null default 0 check (overhead_cost >= 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (menu_id, version)
);

create index if not exists idx_recipes_menu_id on public.recipes(menu_id);

drop trigger if exists trg_recipes_updated_at on public.recipes;
create trigger trg_recipes_updated_at
  before update on public.recipes
  for each row execute function public.set_updated_at();

create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_id uuid not null references public.units(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists idx_recipe_items_recipe_id on public.recipe_items(recipe_id);

create table if not exists public.recipe_packaging (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  packaging_item_id uuid not null references public.packaging_items(id) on delete restrict,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_recipe_packaging_recipe_id on public.recipe_packaging(recipe_id);

create table if not exists public.cost_snapshots (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  menu_id uuid not null references public.menus(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  recipe_version integer not null,
  ingredient_cost numeric(12,4) not null default 0,
  packaging_cost numeric(12,4) not null default 0,
  direct_labor_cost numeric(12,4) not null default 0,
  overhead_cost numeric(12,4) not null default 0,
  total_unit_cost numeric(12,4) generated always as (
    ingredient_cost + packaging_cost + direct_labor_cost + overhead_cost
  ) stored,
  costing_method text not null default 'fifo' check (costing_method in ('fifo', 'weighted_average')),
  captured_at timestamptz not null default now(),
  breakdown jsonb not null default '{}'::jsonb
);

create index if not exists idx_cost_snapshots_menu_date on public.cost_snapshots(shop_id, menu_id, captured_at desc);

-- ============================================================================
-- 5.6 SALES & FINANCE: sales, sale_items, sale_fees, payments, expenses, cash_transactions, platform_settlements
-- ============================================================================
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  order_number text not null,
  channel text not null default 'storefront'
    check (channel in ('storefront', 'grab', 'lineman', 'shopeefood', 'robinhood', 'other_delivery')),
  sold_at timestamptz not null default now(),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  net_sales numeric(12,2) not null default 0 check (net_sales >= 0),
  payment_status text not null default 'paid' check (payment_status in ('paid', 'unpaid', 'refunded')),
  status text not null default 'completed' check (status in ('draft', 'completed', 'cancelled')),
  idempotency_key text not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, order_number),
  unique (shop_id, idempotency_key)
);

create index if not exists idx_sales_shop_date on public.sales(shop_id, sold_at desc);

drop trigger if exists trg_sales_updated_at on public.sales;
create trigger trg_sales_updated_at
  before update on public.sales
  for each row execute function public.set_updated_at();

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  menu_id uuid not null references public.menus(id) on delete restrict,
  recipe_id uuid not null references public.recipes(id) on delete restrict,
  recipe_version integer not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost_snapshot numeric(12,4) not null default 0 check (unit_cost_snapshot >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  total_cost numeric(12,2) not null default 0 check (total_cost >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_sale_items_sale_id on public.sale_items(sale_id);

create table if not exists public.sale_fees (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  fee_type text not null check (fee_type in ('gp', 'payment_fee', 'promo_subsidy', 'delivery_subsidy', 'other')),
  rate_percent numeric(5,2),
  amount numeric(12,2) not null check (amount >= 0),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  method text not null check (method in ('cash', 'qr_transfer', 'platform_wallet', 'card', 'other')),
  amount numeric(12,2) not null check (amount >= 0),
  paid_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  expense_date date not null default current_date,
  category text not null check (category in (
    'rent', 'utilities', 'labor', 'marketing', 'transport', 'maintenance', 'supplies', 'other'
  )),
  title text not null,
  amount numeric(12,2) not null check (amount >= 0),
  payment_method text not null default 'qr_transfer'
    check (payment_method in ('cash', 'qr_transfer', 'card', 'other')),
  is_fixed_cost boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_expenses_shop_date on public.expenses(shop_id, expense_date desc);

drop trigger if exists trg_expenses_updated_at on public.expenses;
create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

create table if not exists public.cash_transactions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  direction text not null check (direction in ('in', 'out')),
  channel text not null check (channel in ('cash', 'qr_transfer', 'platform_wallet', 'card', 'other')),
  amount numeric(12,2) not null check (amount >= 0),
  reference_type text,
  reference_id uuid,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_cash_tx_shop_date on public.cash_transactions(shop_id, occurred_at desc);

create table if not exists public.platform_settlements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  platform text not null check (platform in ('grab', 'lineman', 'shopeefood', 'robinhood', 'other_delivery')),
  period_start date not null,
  period_end date not null,
  gross_amount numeric(12,2) not null check (gross_amount >= 0),
  total_fees numeric(12,2) not null default 0 check (total_fees >= 0),
  net_payout numeric(12,2) not null check (net_payout >= 0),
  settled_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'settled')),
  note text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 5.7 SYSTEM & AUDIT: app_settings, audit_logs, backup_logs
-- ============================================================================
create table if not exists public.app_settings (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  costing_method text not null default 'fifo' check (costing_method in ('fifo', 'weighted_average')),
  target_monthly_bottles integer not null default 1500 check (target_monthly_bottles > 0),
  target_profit_margin_pct numeric(5,2) not null default 40.00 check (target_profit_margin_pct > 0 and target_profit_margin_pct < 100),
  target_food_cost_pct numeric(5,2) not null default 35.00 check (target_food_cost_pct > 0 and target_food_cost_pct < 100),
  default_waste_buffer_pct numeric(5,2) not null default 5.00 check (default_waste_buffer_pct >= 0 and default_waste_buffer_pct < 100),
  default_delivery_gp_pct numeric(5,2) not null default 32.10 check (default_delivery_gp_pct >= 0 and default_delivery_gp_pct < 100),
  default_payment_fee_pct numeric(5,2) not null default 0.00 check (default_payment_fee_pct >= 0 and default_payment_fee_pct < 100),
  default_direct_labor_per_bottle numeric(10,2) not null default 0.00 check (default_direct_labor_per_bottle >= 0),
  default_overhead_per_bottle numeric(10,2) not null default 0.00 check (default_overhead_per_bottle >= 0),
  initial_capital numeric(14,2) not null default 0.00 check (initial_capital >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_shop_created on public.audit_logs(shop_id, created_at desc);

create table if not exists public.backup_logs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  backup_type text not null default 'manual_export',
  status text not null default 'completed' check (status in ('completed', 'failed')),
  note text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) ON EVERY TABLE
-- ============================================================================
alter table public.shops enable row level security;
alter table public.profiles enable row level security;
alter table public.units enable row level security;
alter table public.unit_conversions enable row level security;
alter table public.ingredient_categories enable row level security;
alter table public.ingredients enable row level security;
alter table public.packaging_categories enable row level security;
alter table public.packaging_items enable row level security;
alter table public.equipment enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.purchase_cost_allocations enable row level security;
alter table public.inventory_lots enable row level security;
alter table public.stock_movements enable row level security;
alter table public.preparation_batches enable row level security;
alter table public.waste_records enable row level security;
alter table public.inventory_counts enable row level security;
alter table public.inventory_count_items enable row level security;
alter table public.menus enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.recipe_packaging enable row level security;
alter table public.cost_snapshots enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_fees enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.cash_transactions enable row level security;
alter table public.platform_settlements enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_logs enable row level security;
alter table public.backup_logs enable row level security;

-- Core policies
drop policy if exists "shops_owner_all" on public.shops;
create policy "shops_owner_all" on public.shops
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "profiles_self_all" on public.profiles;
create policy "profiles_self_all" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

-- Shop-scoped policies for all business tables
do $$
declare
  tbl text;
  shop_tables text[] := array[
    'units',
    'unit_conversions',
    'ingredient_categories',
    'ingredients',
    'packaging_categories',
    'packaging_items',
    'equipment',
    'suppliers',
    'purchases',
    'purchase_items',
    'purchase_cost_allocations',
    'inventory_lots',
    'stock_movements',
    'preparation_batches',
    'waste_records',
    'inventory_counts',
    'inventory_count_items',
    'menus',
    'recipes',
    'recipe_items',
    'recipe_packaging',
    'cost_snapshots',
    'sales',
    'sale_items',
    'sale_fees',
    'payments',
    'expenses',
    'cash_transactions',
    'platform_settlements',
    'app_settings',
    'audit_logs',
    'backup_logs'
  ];
begin
  foreach tbl in array shop_tables loop
    execute format('drop policy if exists "%s_shop_owner_all" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_shop_owner_all" on public.%I for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));',
      tbl,
      tbl
    );
  end loop;
end $$;

-- ============================================================================
-- BOOTSTRAP RPC: Creates owner shop, profile, default units & Thai categories
-- Safe to call repeatedly (idempotent)
-- ============================================================================
create or replace function public.bootstrap_owner_shop()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_shop_id uuid;
  v_g_id uuid;
  v_kg_id uuid;
  v_ml_id uuid;
  v_l_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select id into v_shop_id
  from public.shops
  where owner_id = v_user_id
  order by created_at asc
  limit 1;

  if v_shop_id is not null then
    return v_shop_id;
  end if;

  insert into public.shops (owner_id, name, currency, timezone, default_bottle_ml)
  values (v_user_id, 'Alt Cha', 'THB', 'Asia/Bangkok', 380)
  returning id into v_shop_id;

  insert into public.profiles (id, shop_id, role)
  values (v_user_id, v_shop_id, 'owner')
  on conflict (id) do nothing;

  insert into public.app_settings (shop_id)
  values (v_shop_id)
  on conflict (shop_id) do nothing;

  -- Default units
  insert into public.units (shop_id, code, name, unit_type, is_base)
  values (v_shop_id, 'g', 'กรัม (g)', 'weight', true)
  returning id into v_g_id;

  insert into public.units (shop_id, code, name, unit_type, is_base)
  values (v_shop_id, 'kg', 'กิโลกรัม (kg)', 'weight', false)
  returning id into v_kg_id;

  insert into public.units (shop_id, code, name, unit_type, is_base)
  values (v_shop_id, 'ml', 'มิลลิลิตร (ml)', 'volume', true)
  returning id into v_ml_id;

  insert into public.units (shop_id, code, name, unit_type, is_base)
  values (v_shop_id, 'L', 'ลิตร (L)', 'volume', false)
  returning id into v_l_id;

  insert into public.units (shop_id, code, name, unit_type, is_base)
  values
    (v_shop_id, 'piece', 'ชิ้น/ใบ', 'count', true),
    (v_shop_id, 'bottle', 'ขวด', 'count', true),
    (v_shop_id, 'pack', 'แพ็ก', 'count', false);

  -- Default unit conversions
  insert into public.unit_conversions (shop_id, from_unit_id, to_unit_id, multiplier)
  values
    (v_shop_id, v_kg_id, v_g_id, 1000),
    (v_shop_id, v_l_id, v_ml_id, 1000);

  -- Default Thai ingredient categories
  insert into public.ingredient_categories (shop_id, name, sort_order)
  values
    (v_shop_id, 'ผลไม้สด', 1),
    (v_shop_id, 'ใบชา / เบสชา', 2),
    (v_shop_id, 'ไซรัป / น้ำผึ้ง / น้ำตาล', 3),
    (v_shop_id, 'ท็อปปิ้ง', 4),
    (v_shop_id, 'น้ำแข็ง / น้ำดื่ม', 5),
    (v_shop_id, 'อื่นๆ', 6);

  -- Default Thai packaging categories
  insert into public.packaging_categories (shop_id, name, sort_order)
  values
    (v_shop_id, 'ขวด 380 ml', 1),
    (v_shop_id, 'ฝา / ซีลฝา', 2),
    (v_shop_id, 'ฉลาก / สติกเกอร์', 3),
    (v_shop_id, 'ถุงหิ้ว / หลอด / ทิชชู', 4),
    (v_shop_id, 'บรรจุภัณฑ์ Delivery', 5);

  return v_shop_id;
end;
$$;

-- ============================================================================
-- GRANTS FOR AUTHENTICATED ROLE (RLS policies still enforce row-level ownership)
-- ============================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
