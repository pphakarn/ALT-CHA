-- ============================================================================
-- Migration 005: Base Recipes (Sub-recipes like Brewed Tea) + Auto-Yield for Raw Lots
-- Run this script in Supabase Dashboard -> SQL Editor (after 004_sprint6_sales_finance_rpcs.sql)
-- ============================================================================

-- 1. Extend menus to support Base Recipes (e.g. Brewed Tea 1 batch = 1900 ml)
alter table public.menus
  add column if not exists is_base_recipe boolean not null default false,
  add column if not exists yield_quantity numeric(14,3) not null default 1 check (yield_quantity > 0),
  add column if not exists yield_unit_id uuid references public.units(id) on delete set null;

-- 2. Extend recipe_items to reference either an ingredient OR a base recipe (sub_menu_id)
alter table public.recipe_items
  alter column ingredient_id drop not null;

alter table public.recipe_items
  add column if not exists sub_menu_id uuid references public.menus(id) on delete restrict;

alter table public.recipe_items
  drop constraint if exists chk_recipe_item_source;

alter table public.recipe_items
  add constraint chk_recipe_item_source check (
    (ingredient_id is not null and sub_menu_id is null)
    or (ingredient_id is null and sub_menu_id is not null)
  );

-- 3. Upgrade get_item_current_unit_cost with Auto-Yield for Raw Lots (Peel-to-Order)
--    If prepared lots exist -> use prepared lot cost directly.
--    If only raw lots exist -> divide raw unit_cost by (default_yield_pct / 100.0).
create or replace function public.get_item_current_unit_cost(
  p_shop_id uuid,
  p_item_type text,
  p_ingredient_id uuid,
  p_packaging_item_id uuid,
  p_costing_method text default 'fifo'
)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cost numeric;
  v_yield_pct numeric := 100.0;
begin
  if p_item_type = 'ingredient' then
    select coalesce(default_yield_pct, 100.0) into v_yield_pct
    from public.ingredients
    where id = p_ingredient_id and shop_id = p_shop_id;

    if v_yield_pct <= 0 then
      v_yield_pct := 100.0;
    end if;

    -- Priority 1: Active PREPARED lots (already yield-adjusted)
    if p_costing_method = 'weighted_average' then
      select sum(remaining_quantity * unit_cost) / nullif(sum(remaining_quantity), 0)
      into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
        and lot_stage = 'prepared'
        and remaining_quantity > 0;
    else
      select unit_cost into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
        and lot_stage = 'prepared'
        and remaining_quantity > 0
      order by received_at asc
      limit 1;
    end if;

    if v_cost is not null then
      return v_cost;
    end if;

    -- Priority 2: Active RAW lots -> apply Auto-Yield (peel-to-order)
    if p_costing_method = 'weighted_average' then
      select sum(remaining_quantity * unit_cost) / nullif(sum(remaining_quantity), 0)
      into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
        and lot_stage = 'raw'
        and remaining_quantity > 0;
    else
      select unit_cost into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
        and lot_stage = 'raw'
        and remaining_quantity > 0
      order by received_at asc
      limit 1;
    end if;

    if v_cost is not null then
      return v_cost / (v_yield_pct / 100.0);
    end if;

    -- Fallback: Latest historical lot
    select
      case when lot_stage = 'prepared' then unit_cost else unit_cost / (v_yield_pct / 100.0) end
    into v_cost
    from public.inventory_lots
    where shop_id = p_shop_id
      and item_type = 'ingredient'
      and ingredient_id = p_ingredient_id
    order by
      case when lot_stage = 'prepared' then 0 else 1 end asc,
      received_at desc
    limit 1;

    return coalesce(v_cost, 0);
  else
    -- Packaging
    if p_costing_method = 'weighted_average' then
      select sum(remaining_quantity * unit_cost) / nullif(sum(remaining_quantity), 0)
      into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'packaging'
        and packaging_item_id = p_packaging_item_id
        and remaining_quantity > 0;
    else
      select unit_cost into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'packaging'
        and packaging_item_id = p_packaging_item_id
        and remaining_quantity > 0
      order by received_at asc
      limit 1;
    end if;

    if v_cost is null then
      select unit_cost into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'packaging'
        and packaging_item_id = p_packaging_item_id
      order by received_at desc
      limit 1;
    end if;

    return coalesce(v_cost, 0);
  end if;
end;
$$;

-- 4. Helper: compute current unit cost of a Base Recipe (per yield_unit, e.g. per ml of brewed tea)
create or replace function public.get_base_recipe_unit_cost(
  p_shop_id uuid,
  p_sub_menu_id uuid,
  p_costing_method text default 'fifo'
)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_menu public.menus%rowtype;
  v_recipe_id uuid;
  v_total_batch_cost numeric := 0;
  v_row record;
  v_mult numeric;
  v_unit_cost numeric;
begin
  select * into v_menu
  from public.menus
  where id = p_sub_menu_id and shop_id = p_shop_id;

  if not found or v_menu.yield_quantity <= 0 then
    return 0;
  end if;

  select id into v_recipe_id
  from public.recipes
  where menu_id = p_sub_menu_id and shop_id = p_shop_id and status = 'active'
  order by version desc
  limit 1;

  if v_recipe_id is null then
    return 0;
  end if;

  for v_row in
    select
      ri.ingredient_id,
      ri.quantity,
      ri.unit_id,
      i.usage_unit_id
    from public.recipe_items ri
    join public.ingredients i on i.id = ri.ingredient_id
    where ri.recipe_id = v_recipe_id
      and ri.ingredient_id is not null
  loop
    v_mult := public.resolve_unit_multiplier(p_shop_id, v_row.unit_id, v_row.usage_unit_id);
    v_unit_cost := public.get_item_current_unit_cost(
      p_shop_id, 'ingredient', v_row.ingredient_id, null, p_costing_method
    );
    v_total_batch_cost := v_total_batch_cost + (v_row.quantity * v_mult * v_unit_cost);
  end loop;

  return v_total_batch_cost / v_menu.yield_quantity;
end;
$$;

-- 5. Upgrade capture_recipe_cost_snapshot to support both Ingredients and Base Recipes
create or replace function public.capture_recipe_cost_snapshot(
  p_shop_id uuid,
  p_recipe_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_recipe public.recipes%rowtype;
  v_menu public.menus%rowtype;
  v_costing_method text := 'fifo';
  v_ingredient_cost numeric := 0;
  v_packaging_cost numeric := 0;
  v_ing_breakdown jsonb := '[]'::jsonb;
  v_pkg_breakdown jsonb := '[]'::jsonb;
  v_row record;
  v_mult numeric;
  v_usage_qty numeric;
  v_unit_cost numeric;
  v_line_cost numeric;
  v_snapshot_id uuid;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  select * into v_recipe
  from public.recipes
  where id = p_recipe_id and shop_id = p_shop_id;

  if not found then
    raise exception 'ไม่พบสูตรที่ต้องการคำนวณต้นทุน';
  end if;

  select * into v_menu
  from public.menus
  where id = v_recipe.menu_id and shop_id = p_shop_id;

  select coalesce(costing_method, 'fifo') into v_costing_method
  from public.app_settings
  where shop_id = p_shop_id;

  -- Direct ingredients
  for v_row in
    select
      ri.ingredient_id,
      ri.quantity,
      ri.unit_id,
      i.name as ingredient_name,
      i.usage_unit_id,
      u.code as recipe_unit_code
    from public.recipe_items ri
    join public.ingredients i on i.id = ri.ingredient_id
    join public.units u on u.id = ri.unit_id
    where ri.recipe_id = v_recipe.id
      and ri.ingredient_id is not null
  loop
    v_mult := public.resolve_unit_multiplier(p_shop_id, v_row.unit_id, v_row.usage_unit_id);
    v_usage_qty := v_row.quantity * v_mult;
    v_unit_cost := public.get_item_current_unit_cost(
      p_shop_id, 'ingredient', v_row.ingredient_id, null, v_costing_method
    );
    v_line_cost := round(v_usage_qty * v_unit_cost, 4);
    v_ingredient_cost := v_ingredient_cost + v_line_cost;

    v_ing_breakdown := v_ing_breakdown || jsonb_build_object(
      'ingredient_id', v_row.ingredient_id,
      'name', v_row.ingredient_name,
      'quantity', v_row.quantity,
      'unit_code', v_row.recipe_unit_code,
      'unit_cost', v_unit_cost,
      'line_cost', v_line_cost
    );
  end loop;

  -- Base recipes (e.g. brewed tea in ml)
  for v_row in
    select
      ri.sub_menu_id,
      ri.quantity,
      ri.unit_id,
      sm.name as sub_menu_name,
      sm.yield_unit_id,
      u.code as recipe_unit_code
    from public.recipe_items ri
    join public.menus sm on sm.id = ri.sub_menu_id
    join public.units u on u.id = ri.unit_id
    where ri.recipe_id = v_recipe.id
      and ri.sub_menu_id is not null
  loop
    v_mult := case
      when v_row.yield_unit_id is not null then public.resolve_unit_multiplier(p_shop_id, v_row.unit_id, v_row.yield_unit_id)
      else 1
    end;
    v_usage_qty := v_row.quantity * v_mult;
    v_unit_cost := public.get_base_recipe_unit_cost(p_shop_id, v_row.sub_menu_id, v_costing_method);
    v_line_cost := round(v_usage_qty * v_unit_cost, 4);
    v_ingredient_cost := v_ingredient_cost + v_line_cost;

    v_ing_breakdown := v_ing_breakdown || jsonb_build_object(
      'sub_menu_id', v_row.sub_menu_id,
      'name', '[เบส] ' || v_row.sub_menu_name,
      'quantity', v_row.quantity,
      'unit_code', v_row.recipe_unit_code,
      'unit_cost', v_unit_cost,
      'line_cost', v_line_cost
    );
  end loop;

  -- Packaging
  for v_row in
    select
      rp.packaging_item_id,
      rp.quantity,
      p.name as packaging_name,
      u.code as unit_code
    from public.recipe_packaging rp
    join public.packaging_items p on p.id = rp.packaging_item_id
    join public.units u on u.id = p.unit_id
    where rp.recipe_id = v_recipe.id
  loop
    v_unit_cost := public.get_item_current_unit_cost(
      p_shop_id, 'packaging', null, v_row.packaging_item_id, v_costing_method
    );
    v_line_cost := round(v_row.quantity * v_unit_cost, 4);
    v_packaging_cost := v_packaging_cost + v_line_cost;

    v_pkg_breakdown := v_pkg_breakdown || jsonb_build_object(
      'packaging_item_id', v_row.packaging_item_id,
      'name', v_row.packaging_name,
      'quantity', v_row.quantity,
      'unit_code', v_row.unit_code,
      'unit_cost', v_unit_cost,
      'line_cost', v_line_cost
    );
  end loop;

  insert into public.cost_snapshots (
    shop_id, menu_id, recipe_id, recipe_version,
    ingredient_cost, packaging_cost, direct_labor_cost, overhead_cost,
    costing_method, breakdown
  )
  values (
    p_shop_id, v_recipe.menu_id, v_recipe.id, v_recipe.version,
    round(v_ingredient_cost, 4),
    round(v_packaging_cost, 4),
    coalesce(v_recipe.direct_labor_cost, 0),
    coalesce(v_recipe.overhead_cost, 0),
    v_costing_method,
    jsonb_build_object('ingredients', v_ing_breakdown, 'packaging', v_pkg_breakdown)
  )
  returning id into v_snapshot_id;

  return v_snapshot_id;
end;
$$;

-- 6. Upgrade save_recipe_version_atomic to support Base Recipes & sub_menu_id items
create or replace function public.save_recipe_version_atomic(
  p_shop_id uuid,
  p_menu_id uuid,
  p_menu_name text,
  p_bottle_size_ml integer,
  p_direct_labor_cost numeric,
  p_overhead_cost numeric,
  p_note text,
  p_items jsonb,
  p_packaging jsonb,
  p_is_base_recipe boolean default false,
  p_yield_quantity numeric default 1,
  p_yield_unit_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_menu_id uuid := p_menu_id;
  v_next_version integer := 1;
  v_recipe_id uuid;
  v_row jsonb;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  if p_menu_name is null or trim(p_menu_name) = '' then
    raise exception 'กรุณากรอกชื่อเมนูหรือสูตรเบส';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ต้องมีวัตถุดิบในสูตรอย่างน้อย 1 รายการ';
  end if;

  if v_menu_id is null then
    insert into public.menus (
      shop_id, name, bottle_size_ml, is_base_recipe, yield_quantity, yield_unit_id
    )
    values (
      p_shop_id, trim(p_menu_name), coalesce(p_bottle_size_ml, 380),
      coalesce(p_is_base_recipe, false),
      greatest(0.001, coalesce(p_yield_quantity, 1)),
      p_yield_unit_id
    )
    returning id into v_menu_id;
  else
    update public.menus
    set
      name = trim(p_menu_name),
      bottle_size_ml = coalesce(p_bottle_size_ml, bottle_size_ml),
      is_base_recipe = coalesce(p_is_base_recipe, is_base_recipe),
      yield_quantity = greatest(0.001, coalesce(p_yield_quantity, yield_quantity)),
      yield_unit_id = coalesce(p_yield_unit_id, yield_unit_id)
    where id = v_menu_id and shop_id = p_shop_id;

    if not found then
      raise exception 'ไม่พบเมนูที่ต้องการแก้ไข';
    end if;

    select coalesce(max(version), 0) + 1 into v_next_version
    from public.recipes
    where menu_id = v_menu_id;

    update public.recipes
    set status = 'archived'
    where menu_id = v_menu_id and status = 'active';
  end if;

  insert into public.recipes (
    shop_id, menu_id, version, status, effective_from,
    total_volume_ml, direct_labor_cost, overhead_cost, note
  )
  values (
    p_shop_id, v_menu_id, v_next_version, 'active', now(),
    coalesce(p_bottle_size_ml, 380),
    coalesce(p_direct_labor_cost, 0),
    coalesce(p_overhead_cost, 0),
    p_note
  )
  returning id into v_recipe_id;

  -- Insert recipe_items (ingredient or sub_menu)
  for v_row in select * from jsonb_array_elements(p_items) loop
    insert into public.recipe_items (
      shop_id, recipe_id, ingredient_id, sub_menu_id, quantity, unit_id
    )
    values (
      p_shop_id,
      v_recipe_id,
      nullif(v_row->>'ingredient_id', '')::uuid,
      nullif(v_row->>'sub_menu_id', '')::uuid,
      (v_row->>'quantity')::numeric,
      (v_row->>'unit_id')::uuid
    );
  end loop;

  -- Insert recipe_packaging (optional array)
  if p_packaging is not null and jsonb_typeof(p_packaging) = 'array' then
    for v_row in select * from jsonb_array_elements(p_packaging) loop
      insert into public.recipe_packaging (shop_id, recipe_id, packaging_item_id, quantity)
      values (
        p_shop_id,
        v_recipe_id,
        (v_row->>'packaging_item_id')::uuid,
        (v_row->>'quantity')::numeric
      );
    end loop;
  end if;

  perform public.capture_recipe_cost_snapshot(p_shop_id, v_recipe_id);

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'save_recipe_version', 'recipe', v_recipe_id,
    jsonb_build_object(
      'menu_id', v_menu_id,
      'menu_name', trim(p_menu_name),
      'version', v_next_version,
      'is_base_recipe', coalesce(p_is_base_recipe, false)
    )
  );

  return v_recipe_id;
end;
$$;

-- 7. Helper for create_sale_atomic: deduct one ingredient using FIFO + Auto-Yield on raw lots
create or replace function public.deduct_ingredient_fifo_for_sale(
  p_shop_id uuid,
  p_sale_id uuid,
  p_order_number text,
  p_menu_name text,
  p_ingredient_id uuid,
  p_usable_qty_needed numeric
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ing record;
  v_need_usable numeric := p_usable_qty_needed;
  v_lot record;
  v_yield_ratio numeric;
  v_deduct_lot_qty numeric;
  v_covered_usable numeric;
  v_total_cost numeric := 0;
begin
  select name, coalesce(default_yield_pct, 100.0) as default_yield_pct
  into v_ing
  from public.ingredients
  where id = p_ingredient_id and shop_id = p_shop_id;

  v_yield_ratio := greatest(0.01, coalesce(v_ing.default_yield_pct, 100.0) / 100.0);

  for v_lot in
    select *
    from public.inventory_lots
    where shop_id = p_shop_id
      and item_type = 'ingredient'
      and ingredient_id = p_ingredient_id
      and remaining_quantity > 0
    order by
      case when lot_stage = 'prepared' then 0 else 1 end asc,
      received_at asc
    for update
  loop
    exit when v_need_usable <= 0;

    if v_lot.lot_stage = 'prepared' then
      v_deduct_lot_qty := least(v_lot.remaining_quantity, v_need_usable);
      v_covered_usable := v_deduct_lot_qty;
    else
      -- Raw lot (peel-to-order): deduct raw weight including peel = usable / yield_ratio
      v_deduct_lot_qty := least(
        v_lot.remaining_quantity,
        round(v_need_usable / v_yield_ratio, 3)
      );
      v_covered_usable := round(v_deduct_lot_qty * v_yield_ratio, 3);
    end if;

    update public.inventory_lots
    set remaining_quantity = round(remaining_quantity - v_deduct_lot_qty, 3)
    where id = v_lot.id;

    v_total_cost := v_total_cost + (v_deduct_lot_qty * v_lot.unit_cost);

    insert into public.stock_movements (
      shop_id, lot_id, item_type, ingredient_id, packaging_item_id,
      movement_type, quantity_delta, unit_id, unit_cost, total_cost,
      reference_type, reference_id, note
    )
    values (
      p_shop_id, v_lot.id, 'ingredient', p_ingredient_id, null,
      'sale_out', -v_deduct_lot_qty, v_lot.unit_id, v_lot.unit_cost,
      round(v_deduct_lot_qty * v_lot.unit_cost, 2),
      'sale', p_sale_id, p_order_number || ' • ' || p_menu_name
    );

    v_need_usable := round(v_need_usable - v_covered_usable, 3);
  end loop;

  if v_need_usable > 0.01 then
    raise exception 'สต็อกวัตถุดิบ "%" ไม่พอสำหรับขาย (ขาดอีก %)', v_ing.name, v_need_usable;
  end if;

  return v_total_cost;
end;
$$;

-- 8. Upgrade create_sale_atomic to expand Base Recipes & use Auto-Yield FIFO deduction
create or replace function public.create_sale_atomic(
  p_shop_id uuid,
  p_channel text,
  p_sold_at timestamptz,
  p_discount_amount numeric,
  p_gp_rate_pct numeric,
  p_payment_method text,
  p_idempotency_key text,
  p_note text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing_sale_id uuid;
  v_sale_id uuid;
  v_order_number text;
  v_subtotal numeric := 0;
  v_net_sales numeric := 0;
  v_gp_fee numeric := 0;
  v_cash_in numeric := 0;
  v_item jsonb;
  v_menu_id uuid;
  v_menu_name text;
  v_qty integer;
  v_unit_price numeric;
  v_item_disc numeric;
  v_line_total numeric;
  v_recipe public.recipes%rowtype;
  v_ri record;
  v_sub_ri record;
  v_sub_recipe_id uuid;
  v_sub_yield numeric;
  v_sub_ratio numeric;
  v_rp record;
  v_mult numeric;
  v_need_qty numeric;
  v_deduct_qty numeric;
  v_lot record;
  v_total_ing_cost numeric;
  v_total_pkg_cost numeric;
  v_unit_cost_snap numeric;
  v_total_cost numeric;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  if p_idempotency_key is null or trim(p_idempotency_key) = '' then
    raise exception 'idempotency_key is required';
  end if;

  select id into v_existing_sale_id
  from public.sales
  where shop_id = p_shop_id and idempotency_key = p_idempotency_key
  limit 1;

  if v_existing_sale_id is not null then
    return v_existing_sale_id;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ต้องมีรายการสินค้าอย่างน้อย 1 รายการ';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_item_disc := coalesce((v_item->>'discount_amount')::numeric, 0);
    if v_qty <= 0 or v_unit_price < 0 then
      raise exception 'จำนวนและราคาสินค้าไม่ถูกต้อง';
    end if;
    v_subtotal := v_subtotal + greatest(0, round(v_qty * v_unit_price - v_item_disc, 2));
  end loop;

  v_net_sales := greatest(0, round(v_subtotal - coalesce(p_discount_amount, 0), 2));
  v_order_number := 'SL-' || to_char(coalesce(p_sold_at, now()), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::text, 1, 4);

  insert into public.sales (
    shop_id, order_number, channel, sold_at,
    subtotal, discount_amount, net_sales,
    payment_status, status, idempotency_key, note
  )
  values (
    p_shop_id, v_order_number, coalesce(p_channel, 'storefront'), coalesce(p_sold_at, now()),
    v_subtotal, coalesce(p_discount_amount, 0), v_net_sales,
    'paid', 'completed', p_idempotency_key, p_note
  )
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_menu_id := (v_item->>'menu_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_item_disc := coalesce((v_item->>'discount_amount')::numeric, 0);
    v_line_total := greatest(0, round(v_qty * v_unit_price - v_item_disc, 2));

    select name into v_menu_name from public.menus where id = v_menu_id and shop_id = p_shop_id;
    if v_menu_name is null then
      raise exception 'ไม่พบเมนูที่เลือก';
    end if;

    select * into v_recipe
    from public.recipes
    where menu_id = v_menu_id and shop_id = p_shop_id and status = 'active'
    order by version desc
    limit 1;

    if not found then
      raise exception 'เมนู "%" ยังไม่มีสูตรที่ใช้งานอยู่', v_menu_name;
    end if;

    v_total_ing_cost := 0;
    v_total_pkg_cost := 0;

    -- 1. Direct ingredients
    for v_ri in
      select ri.ingredient_id, ri.quantity, ri.unit_id, i.usage_unit_id
      from public.recipe_items ri
      join public.ingredients i on i.id = ri.ingredient_id
      where ri.recipe_id = v_recipe.id and ri.ingredient_id is not null
    loop
      v_mult := public.resolve_unit_multiplier(p_shop_id, v_ri.unit_id, v_ri.usage_unit_id);
      v_need_qty := round(v_ri.quantity * v_mult * v_qty, 3);
      v_total_ing_cost := v_total_ing_cost + public.deduct_ingredient_fifo_for_sale(
        p_shop_id, v_sale_id, v_order_number, v_menu_name, v_ri.ingredient_id, v_need_qty
      );
    end loop;

    -- 2. Base recipes (expand to underlying ingredients by yield ratio)
    for v_ri in
      select ri.sub_menu_id, ri.quantity, ri.unit_id, sm.yield_quantity, sm.yield_unit_id
      from public.recipe_items ri
      join public.menus sm on sm.id = ri.sub_menu_id
      where ri.recipe_id = v_recipe.id and ri.sub_menu_id is not null
    loop
      v_mult := case
        when v_ri.yield_unit_id is not null then public.resolve_unit_multiplier(p_shop_id, v_ri.unit_id, v_ri.yield_unit_id)
        else 1
      end;
      v_sub_yield := greatest(0.001, coalesce(v_ri.yield_quantity, 1));
      v_sub_ratio := (v_ri.quantity * v_mult * v_qty) / v_sub_yield;

      select id into v_sub_recipe_id
      from public.recipes
      where menu_id = v_ri.sub_menu_id and shop_id = p_shop_id and status = 'active'
      order by version desc
      limit 1;

      if v_sub_recipe_id is not null then
        for v_sub_ri in
          select sri.ingredient_id, sri.quantity, sri.unit_id, i.usage_unit_id
          from public.recipe_items sri
          join public.ingredients i on i.id = sri.ingredient_id
          where sri.recipe_id = v_sub_recipe_id and sri.ingredient_id is not null
        loop
          v_mult := public.resolve_unit_multiplier(p_shop_id, v_sub_ri.unit_id, v_sub_ri.usage_unit_id);
          v_need_qty := round(v_sub_ri.quantity * v_mult * v_sub_ratio, 3);
          v_total_ing_cost := v_total_ing_cost + public.deduct_ingredient_fifo_for_sale(
            p_shop_id, v_sale_id, v_order_number, v_menu_name, v_sub_ri.ingredient_id, v_need_qty
          );
        end loop;
      end if;
    end loop;

    -- 3. Packaging (FIFO)
    for v_rp in
      select rp.packaging_item_id, rp.quantity, p.name as pkg_name
      from public.recipe_packaging rp
      join public.packaging_items p on p.id = rp.packaging_item_id
      where rp.recipe_id = v_recipe.id
    loop
      v_need_qty := round(v_rp.quantity * v_qty, 3);

      for v_lot in
        select *
        from public.inventory_lots
        where shop_id = p_shop_id
          and item_type = 'packaging'
          and packaging_item_id = v_rp.packaging_item_id
          and remaining_quantity > 0
        order by received_at asc
        for update
      loop
        exit when v_need_qty <= 0;
        v_deduct_qty := least(v_lot.remaining_quantity, v_need_qty);

        update public.inventory_lots
        set remaining_quantity = round(remaining_quantity - v_deduct_qty, 3)
        where id = v_lot.id;

        v_total_pkg_cost := v_total_pkg_cost + (v_deduct_qty * v_lot.unit_cost);

        insert into public.stock_movements (
          shop_id, lot_id, item_type, ingredient_id, packaging_item_id,
          movement_type, quantity_delta, unit_id, unit_cost, total_cost,
          reference_type, reference_id, note
        )
        values (
          p_shop_id, v_lot.id, 'packaging', null, v_rp.packaging_item_id,
          'sale_out', -v_deduct_qty, v_lot.unit_id, v_lot.unit_cost, round(v_deduct_qty * v_lot.unit_cost, 2),
          'sale', v_sale_id, v_order_number || ' • ' || v_menu_name
        );

        v_need_qty := round(v_need_qty - v_deduct_qty, 3);
      end loop;

      if v_need_qty > 0 then
        raise exception 'สต็อกบรรจุภัณฑ์ "%" ไม่พอสำหรับขาย (ขาดอีก %)', v_rp.pkg_name, v_need_qty;
      end if;
    end loop;

    v_unit_cost_snap := round(
      ((v_total_ing_cost + v_total_pkg_cost) / v_qty)
      + coalesce(v_recipe.direct_labor_cost, 0)
      + coalesce(v_recipe.overhead_cost, 0),
      4
    );
    v_total_cost := round(v_unit_cost_snap * v_qty, 2);

    insert into public.sale_items (
      shop_id, sale_id, menu_id, recipe_id, recipe_version,
      quantity, unit_price, unit_cost_snapshot, discount_amount, line_total, total_cost
    )
    values (
      p_shop_id, v_sale_id, v_menu_id, v_recipe.id, v_recipe.version,
      v_qty, v_unit_price, v_unit_cost_snap, v_item_disc, v_line_total, v_total_cost
    );
  end loop;

  if coalesce(p_gp_rate_pct, 0) > 0 and v_net_sales > 0 then
    v_gp_fee := round(v_net_sales * (p_gp_rate_pct / 100.0), 2);
    insert into public.sale_fees (shop_id, sale_id, fee_type, rate_percent, amount, note)
    values (p_shop_id, v_sale_id, 'gp', p_gp_rate_pct, v_gp_fee, 'ค่า GP ช่องทาง ' || p_channel);
  end if;

  v_cash_in := greatest(0, round(v_net_sales - v_gp_fee, 2));

  insert into public.payments (shop_id, sale_id, method, amount, paid_at)
  values (p_shop_id, v_sale_id, coalesce(p_payment_method, 'qr_transfer'), v_cash_in, coalesce(p_sold_at, now()));

  if v_cash_in > 0 then
    insert into public.cash_transactions (
      shop_id, occurred_at, direction, channel, amount, reference_type, reference_id, note
    )
    values (
      p_shop_id, coalesce(p_sold_at, now()), 'in', coalesce(p_payment_method, 'qr_transfer'),
      v_cash_in, 'sale', v_sale_id, 'ขายสินค้า ' || v_order_number
    );
  end if;

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'create_sale', 'sale', v_sale_id,
    jsonb_build_object('order_number', v_order_number, 'channel', p_channel, 'net_sales', v_net_sales, 'gp_fee', v_gp_fee)
  );

  return v_sale_id;
end;
$$;

grant execute on all functions in schema public to authenticated;
