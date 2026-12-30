-- ============================================================================
-- Migration 011: Allow trusted server-side POS sync (service_role) to call
-- create_sale_atomic while keeping browser/authenticated owner checks intact.
-- ============================================================================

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
  v_is_service boolean := coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role';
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
  if not v_is_service and (v_user_id is null or not public.is_shop_owner(p_shop_id)) then
    raise exception 'Unauthorized';
  end if;

  if v_user_id is null then
    select owner_id into v_user_id from public.shops where id = p_shop_id limit 1;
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

NOTIFY pgrst, 'reload schema';
