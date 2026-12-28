-- ============================================================================
-- Sprint 6: Atomic Sales (FIFO Stock Deduction + Idempotency + Cancel/Return),
--           Expenses, Cash Flow & Platform Settlements RPCs
-- Run this script in Supabase Dashboard -> SQL Editor (after 003_sprint4_recipe_costing_rpcs.sql)
-- ============================================================================

-- ============================================================================
-- 1. create_sale_atomic
--    Validates idempotency_key, deducts FIFO stock strictly (rolls back on shortage),
--    locks Cost Snapshot on sale_items, records sale_fees, payments, cash_transactions & audit_logs.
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

  -- Idempotency check: prevent duplicate sale submission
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

  -- Calculate subtotal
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

  -- Process each sale item + strict FIFO stock deduction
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

    -- Deduct ingredients (FIFO: prepared lots first, then raw lots)
    for v_ri in
      select
        ri.ingredient_id,
        ri.quantity,
        ri.unit_id,
        i.name as ing_name,
        i.usage_unit_id
      from public.recipe_items ri
      join public.ingredients i on i.id = ri.ingredient_id
      where ri.recipe_id = v_recipe.id
    loop
      v_mult := public.resolve_unit_multiplier(p_shop_id, v_ri.unit_id, v_ri.usage_unit_id);
      v_need_qty := round(v_ri.quantity * v_mult * v_qty, 3);

      for v_lot in
        select *
        from public.inventory_lots
        where shop_id = p_shop_id
          and item_type = 'ingredient'
          and ingredient_id = v_ri.ingredient_id
          and remaining_quantity > 0
        order by
          case when lot_stage = 'prepared' then 0 else 1 end asc,
          received_at asc
        for update
      loop
        exit when v_need_qty <= 0;

        v_deduct_qty := least(v_lot.remaining_quantity, v_need_qty);

        update public.inventory_lots
        set remaining_quantity = round(remaining_quantity - v_deduct_qty, 3)
        where id = v_lot.id;

        v_total_ing_cost := v_total_ing_cost + (v_deduct_qty * v_lot.unit_cost);

        insert into public.stock_movements (
          shop_id, lot_id, item_type, ingredient_id, packaging_item_id,
          movement_type, quantity_delta, unit_id, unit_cost, total_cost,
          reference_type, reference_id, note
        )
        values (
          p_shop_id, v_lot.id, 'ingredient', v_ri.ingredient_id, null,
          'sale_out', -v_deduct_qty, v_lot.unit_id, v_lot.unit_cost, round(v_deduct_qty * v_lot.unit_cost, 2),
          'sale', v_sale_id, v_order_number || ' • ' || v_menu_name
        );

        v_need_qty := round(v_need_qty - v_deduct_qty, 3);
      end loop;

      if v_need_qty > 0 then
        raise exception 'สต็อกวัตถุดิบ "%" ไม่พอสำหรับขาย (ขาดอีก %)', v_ri.ing_name, v_need_qty;
      end if;
    end loop;

    -- Deduct packaging (FIFO)
    for v_rp in
      select
        rp.packaging_item_id,
        rp.quantity,
        p.name as pkg_name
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

  -- Record GP fee if applicable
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

-- ============================================================================
-- 2. cancel_sale_atomic
--    Cancels a completed sale, restores stock via 'sale_return' movements,
--    reverses cash inflow, and logs audit_logs. Never deletes original history.
-- ============================================================================
create or replace function public.cancel_sale_atomic(
  p_shop_id uuid,
  p_sale_id uuid,
  p_reason text default 'ยกเลิกบิล'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_sale public.sales%rowtype;
  v_mv record;
  v_pay record;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id and shop_id = p_shop_id
  for update;

  if not found then
    raise exception 'ไม่พบรายการขาย';
  end if;

  if v_sale.status = 'cancelled' then
    raise exception 'บิลนี้ถูกยกเลิกไปแล้ว';
  end if;

  update public.sales
  set status = 'cancelled', payment_status = 'refunded'
  where id = v_sale.id;

  -- Restore stock for every sale_out movement
  for v_mv in
    select *
    from public.stock_movements
    where shop_id = p_shop_id
      and reference_type = 'sale'
      and reference_id = v_sale.id
      and movement_type = 'sale_out'
  loop
    if v_mv.lot_id is not null then
      update public.inventory_lots
      set remaining_quantity = round(remaining_quantity + abs(v_mv.quantity_delta), 3)
      where id = v_mv.lot_id;
    end if;

    insert into public.stock_movements (
      shop_id, lot_id, item_type, ingredient_id, packaging_item_id,
      movement_type, quantity_delta, unit_id, unit_cost, total_cost,
      reference_type, reference_id, note
    )
    values (
      p_shop_id, v_mv.lot_id, v_mv.item_type, v_mv.ingredient_id, v_mv.packaging_item_id,
      'sale_return', abs(v_mv.quantity_delta), v_mv.unit_id, v_mv.unit_cost, v_mv.total_cost,
      'sale_cancel', v_sale.id, 'คืนสต็อกจากการยกเลิก ' || v_sale.order_number
    );
  end loop;

  -- Reverse cash flow
  for v_pay in
    select * from public.payments where sale_id = v_sale.id and shop_id = p_shop_id
  loop
    if v_pay.amount > 0 then
      insert into public.cash_transactions (
        shop_id, occurred_at, direction, channel, amount, reference_type, reference_id, note
      )
      values (
        p_shop_id, now(), 'out', v_pay.method, v_pay.amount,
        'sale_cancel', v_sale.id, 'คืนเงินยกเลิกบิล ' || v_sale.order_number
      );
    end if;
  end loop;

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'cancel_sale', 'sale', v_sale.id,
    jsonb_build_object('order_number', v_sale.order_number, 'reason', p_reason)
  );

  return true;
end;
$$;

-- ============================================================================
-- 3. record_expense_atomic
--    Inserts expense & cash outflow atomically.
-- ============================================================================
create or replace function public.record_expense_atomic(
  p_shop_id uuid,
  p_expense_date date,
  p_category text,
  p_title text,
  p_amount numeric,
  p_payment_method text,
  p_is_fixed_cost boolean,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_expense_id uuid;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  if p_title is null or trim(p_title) = '' or p_amount < 0 then
    raise exception 'กรุณากรอกชื่อรายการและยอดค่าใช้จ่ายให้ถูกต้อง';
  end if;

  insert into public.expenses (
    shop_id, expense_date, category, title, amount, payment_method, is_fixed_cost, note
  )
  values (
    p_shop_id, coalesce(p_expense_date, current_date), p_category, trim(p_title),
    p_amount, coalesce(p_payment_method, 'qr_transfer'), coalesce(p_is_fixed_cost, false), p_note
  )
  returning id into v_expense_id;

  if p_amount > 0 then
    insert into public.cash_transactions (
      shop_id, occurred_at, direction, channel, amount, reference_type, reference_id, note
    )
    values (
      p_shop_id, coalesce(p_expense_date::timestamptz, now()), 'out',
      coalesce(p_payment_method, 'qr_transfer'), p_amount,
      'expense', v_expense_id, 'ค่าใช้จ่าย: ' || trim(p_title)
    );
  end if;

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'record_expense', 'expense', v_expense_id,
    jsonb_build_object('title', trim(p_title), 'category', p_category, 'amount', p_amount)
  );

  return v_expense_id;
end;
$$;

grant execute on all functions in schema public to authenticated;
