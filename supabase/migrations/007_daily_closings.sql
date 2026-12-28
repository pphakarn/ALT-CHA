-- ============================================================================
-- Migration 007: Daily Closing (ปิดยอดประจำวัน & กระทบยอดเงินสด)
-- Run this script in Supabase Dashboard -> SQL Editor
-- ============================================================================

create table if not exists public.daily_closings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  closing_date date not null,
  total_orders integer not null default 0,
  total_bottles integer not null default 0,
  storefront_sales numeric(12,2) not null default 0,
  delivery_sales numeric(12,2) not null default 0,
  total_gp_fees numeric(12,2) not null default 0,
  total_cogs numeric(12,2) not null default 0,
  total_expenses numeric(12,2) not null default 0,
  total_waste numeric(12,2) not null default 0,
  estimated_profit numeric(12,2) not null default 0,
  expected_cash numeric(12,2) not null default 0,
  actual_cash numeric(12,2) not null default 0,
  cash_difference numeric(12,2) generated always as (actual_cash - expected_cash) stored,
  note text,
  closed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, closing_date)
);

create index if not exists idx_daily_closings_shop_date
  on public.daily_closings(shop_id, closing_date desc);

drop trigger if exists trg_daily_closings_updated_at on public.daily_closings;
create trigger trg_daily_closings_updated_at
  before update on public.daily_closings
  for each row execute function public.set_updated_at();

alter table public.daily_closings enable row level security;

drop policy if exists "daily_closings_shop_owner_all" on public.daily_closings;
create policy "daily_closings_shop_owner_all" on public.daily_closings
  for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));

grant select, insert, update, delete on public.daily_closings to authenticated;
