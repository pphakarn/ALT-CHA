-- ============================================================================
-- Sprint 4: Versioned Recipe Builder & FIFO / Weighted Average Costing RPCs
-- Run this script in Supabase Dashboard -> SQL Editor (after 002_sprint3_inventory_rpcs.sql)
-- ============================================================================

-- Helper: resolve current unit cost for an ingredient or packaging item
-- Honors shop costing_method ('fifo' or 'weighted_average').
-- For ingredients, prioritizes 'prepared' lots over 'raw' lots when in stock.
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
begin
  if p_item_type = 'ingredient' then
    if p_costing_method = 'weighted_average' then
      -- Prepared lots weighted average first
      select sum(remaining_quantity * unit_cost) / nullif(sum(remaining_quantity), 0)
      into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
        and lot_stage = 'prepared'
        and remaining_quantity > 0;

      if v_cost is null then
        select sum(remaining_quantity * unit_cost) / nullif(sum(remaining_quantity), 0)
        into v_cost
        from public.inventory_lots
        where shop_id = p_shop_id
          and item_type = 'ingredient'
          and ingredient_id = p_ingredient_id
          and remaining_quantity > 0;
      end if;
    else
      -- FIFO: oldest active prepared lot first, then oldest active raw lot
      select unit_cost into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
        and remaining_quantity > 0
      order by
        case when lot_stage = 'prepared' then 0 else 1 end asc,
        received_at asc
      limit 1;
    end if;

    -- Fallback: latest known lot cost if currently out of stock
    if v_cost is null then
      select unit_cost into v_cost
      from public.inventory_lots
      where shop_id = p_shop_id
        and item_type = 'ingredient'
        and ingredient_id = p_ingredient_id
      order by
        case when lot_stage = 'prepared' then 0 else 1 end asc,
        received_at desc
      limit 1;
    end if;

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

-- ============================================================================
-- 1. capture_recipe_cost_snapshot
--    Calculates ingredient + packaging + direct labor + overhead for a recipe
--    and stores an immutable cost_snapshots row with JSON breakdown.
-- ============================================================================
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

  select coalesce(costing_method, 'fifo') into v_costing_method
  from public.app_settings
  where shop_id = p_shop_id;

  -- Sum ingredients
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

  -- Sum packaging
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

-- ============================================================================
-- 2. save_recipe_version_atomic
--    Creates a new menu (if p_menu_id is null) or updates menu metadata,
--    archives previous active recipe version, inserts version N+1 with items
--    and packaging, captures an initial cost_snapshot, and logs audit_logs.
-- ============================================================================
create or replace function public.save_recipe_version_atomic(
  p_shop_id uuid,
  p_menu_id uuid,
  p_menu_name text,
  p_bottle_size_ml integer,
  p_direct_labor_cost numeric,
  p_overhead_cost numeric,
  p_note text,
  p_items jsonb,
  p_packaging jsonb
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
    raise exception 'กรุณากรอกชื่อเมนู';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ต้องมีวัตถุดิบในสูตรอย่างน้อย 1 รายการ';
  end if;

  if v_menu_id is null then
    insert into public.menus (shop_id, name, bottle_size_ml)
    values (p_shop_id, trim(p_menu_name), coalesce(p_bottle_size_ml, 380))
    returning id into v_menu_id;
  else
    update public.menus
    set
      name = trim(p_menu_name),
      bottle_size_ml = coalesce(p_bottle_size_ml, bottle_size_ml)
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

  -- Insert recipe_items
  for v_row in select * from jsonb_array_elements(p_items) loop
    insert into public.recipe_items (shop_id, recipe_id, ingredient_id, quantity, unit_id)
    values (
      p_shop_id,
      v_recipe_id,
      (v_row->>'ingredient_id')::uuid,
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

  -- Capture cost snapshot immediately
  perform public.capture_recipe_cost_snapshot(p_shop_id, v_recipe_id);

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'save_recipe_version', 'recipe', v_recipe_id,
    jsonb_build_object('menu_id', v_menu_id, 'menu_name', trim(p_menu_name), 'version', v_next_version)
  );

  return v_recipe_id;
end;
$$;
