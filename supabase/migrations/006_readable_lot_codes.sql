-- ============================================================================
-- Migration 006: Human-Readable Sequential Lot Codes (LOT-YYMMDD-01 / PREP-YYMMDD-01)
-- Run this script in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- Helper: generate next sequential daily lot code for a shop & prefix ('LOT' or 'PREP')
create or replace function public.generate_readable_lot_code(
  p_shop_id uuid,
  p_prefix text,
  p_date timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date_part text := to_char(coalesce(p_date, now()) at time zone 'Asia/Bangkok', 'YYMMDD');
  v_pattern text := p_prefix || '-' || v_date_part || '-%';
  v_next_seq integer;
begin
  select coalesce(max(
    case
      when split_part(lot_code, '-', 3) ~ '^[0-9]+$'
      then split_part(lot_code, '-', 3)::integer
      else 0
    end
  ), 0) + 1
  into v_next_seq
  from public.inventory_lots
  where shop_id = p_shop_id
    and lot_code like v_pattern;

  return p_prefix || '-' || v_date_part || '-' || lpad(v_next_seq::text, 2, '0');
end;
$$;

-- Update create_purchase_atomic to use generate_readable_lot_code('LOT')
create or replace function public.create_purchase_atomic(
  p_shop_id uuid,
  p_supplier_id uuid,
  p_purchased_at timestamptz,
  p_discount_amount numeric,
  p_delivery_fee numeric,
  p_other_cost numeric,
  p_allocation_method text,
  p_payment_status text,
  p_payment_channel text,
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
  v_purchase_id uuid;
  v_purchase_number text;
  v_subtotal numeric := 0;
  v_total_qty_base numeric := 0;
  v_total_amount numeric := 0;
  v_item jsonb;
  v_idx integer := 0;
  v_item_count integer;
  v_item_type text;
  v_ingredient_id uuid;
  v_packaging_id uuid;
  v_purchase_unit_id uuid;
  v_target_unit_id uuid;
  v_qty numeric;
  v_unit_price numeric;
  v_line_total numeric;
  v_mult numeric;
  v_received_qty numeric;
  v_expiry_date date;
  v_weight_ratio numeric;
  v_alloc_discount numeric;
  v_alloc_delivery numeric;
  v_alloc_other numeric;
  v_sum_discount numeric := 0;
  v_sum_delivery numeric := 0;
  v_sum_other numeric := 0;
  v_final_line_cost numeric;
  v_unit_cost numeric;
  v_purchase_item_id uuid;
  v_lot_id uuid;
  v_lot_code text;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ต้องมีรายการสินค้าอย่างน้อย 1 รายการ';
  end if;

  v_item_count := jsonb_array_length(p_items);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::numeric;
    v_unit_price := (v_item->>'unit_price')::numeric;
    if v_qty <= 0 or v_unit_price < 0 then
      raise exception 'จำนวนและราคาต่อหน่วยต้องถูกต้อง';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
    v_total_qty_base := v_total_qty_base + v_qty;
  end loop;

  v_total_amount := greatest(0, round(v_subtotal - coalesce(p_discount_amount, 0) + coalesce(p_delivery_fee, 0) + coalesce(p_other_cost, 0), 2));
  v_purchase_number := 'PO-' || to_char(coalesce(p_purchased_at, now()) at time zone 'Asia/Bangkok', 'YYMMDD-HH24MI') || '-' || substr(gen_random_uuid()::text, 1, 3);

  insert into public.purchases (
    shop_id, supplier_id, purchase_number, purchased_at,
    subtotal, discount_amount, delivery_fee, other_cost, total_amount,
    allocation_method, payment_status, status, note
  )
  values (
    p_shop_id, p_supplier_id, v_purchase_number, coalesce(p_purchased_at, now()),
    v_subtotal, coalesce(p_discount_amount, 0), coalesce(p_delivery_fee, 0), coalesce(p_other_cost, 0), v_total_amount,
    coalesce(p_allocation_method, 'value'), coalesce(p_payment_status, 'paid'), 'completed', p_note
  )
  returning id into v_purchase_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    v_item_type := v_item->>'item_type';
    v_qty := (v_item->>'quantity')::numeric;
    v_unit_price := (v_item->>'unit_price')::numeric;
    v_line_total := round(v_qty * v_unit_price, 2);
    v_purchase_unit_id := (v_item->>'purchase_unit_id')::uuid;
    v_expiry_date := nullif(v_item->>'expiry_date', '')::date;

    if v_item_type = 'ingredient' then
      v_ingredient_id := (v_item->>'ingredient_id')::uuid;
      v_packaging_id := null;
      select usage_unit_id into v_target_unit_id
      from public.ingredients
      where id = v_ingredient_id and shop_id = p_shop_id;
      if v_target_unit_id is null then
        raise exception 'ไม่พบวัตถุดิบที่เลือก';
      end if;
    elsif v_item_type = 'packaging' then
      v_packaging_id := (v_item->>'packaging_item_id')::uuid;
      v_ingredient_id := null;
      select unit_id into v_target_unit_id
      from public.packaging_items
      where id = v_packaging_id and shop_id = p_shop_id;
      if v_target_unit_id is null then
        raise exception 'ไม่พบบรรจุภัณฑ์ที่เลือก';
      end if;
    else
      raise exception 'item_type ไม่ถูกต้อง';
    end if;

    v_mult := public.resolve_unit_multiplier(p_shop_id, v_purchase_unit_id, v_target_unit_id);
    v_received_qty := round(v_qty * v_mult, 3);

    if v_idx = v_item_count then
      v_alloc_discount := coalesce(p_discount_amount, 0) - v_sum_discount;
      v_alloc_delivery := coalesce(p_delivery_fee, 0) - v_sum_delivery;
      v_alloc_other := coalesce(p_other_cost, 0) - v_sum_other;
    else
      if coalesce(p_allocation_method, 'value') = 'quantity' and v_total_qty_base > 0 then
        v_weight_ratio := v_qty / v_total_qty_base;
      elsif v_subtotal > 0 then
        v_weight_ratio := v_line_total / v_subtotal;
      else
        v_weight_ratio := 1.0 / v_item_count;
      end if;

      v_alloc_discount := round(coalesce(p_discount_amount, 0) * v_weight_ratio, 2);
      v_alloc_delivery := round(coalesce(p_delivery_fee, 0) * v_weight_ratio, 2);
      v_alloc_other := round(coalesce(p_other_cost, 0) * v_weight_ratio, 2);

      v_sum_discount := v_sum_discount + v_alloc_discount;
      v_sum_delivery := v_sum_delivery + v_alloc_delivery;
      v_sum_other := v_sum_other + v_alloc_other;
    end if;

    v_final_line_cost := greatest(0, round(v_line_total - v_alloc_discount + v_alloc_delivery + v_alloc_other, 2));
    v_unit_cost := v_final_line_cost / v_received_qty;

    insert into public.purchase_items (
      shop_id, purchase_id, item_type, ingredient_id, packaging_item_id,
      quantity, purchase_unit_id, unit_price, line_total, received_quantity, expiry_date
    )
    values (
      p_shop_id, v_purchase_id, v_item_type, v_ingredient_id, v_packaging_id,
      v_qty, v_purchase_unit_id, v_unit_price, v_line_total, v_received_qty, v_expiry_date
    )
    returning id into v_purchase_item_id;

    insert into public.purchase_cost_allocations (
      shop_id, purchase_id, purchase_item_id,
      allocated_discount, allocated_delivery_fee, allocated_other_cost, final_line_cost
    )
    values (
      p_shop_id, v_purchase_id, v_purchase_item_id,
      v_alloc_discount, v_alloc_delivery, v_alloc_other, v_final_line_cost
    );

    v_lot_code := public.generate_readable_lot_code(p_shop_id, 'LOT', coalesce(p_purchased_at, now()));

    insert into public.inventory_lots (
      shop_id, item_type, ingredient_id, packaging_item_id, purchase_item_id,
      lot_stage, lot_code, received_quantity, remaining_quantity,
      unit_id, unit_cost, received_at, expiry_date
    )
    values (
      p_shop_id, v_item_type, v_ingredient_id, v_packaging_id, v_purchase_item_id,
      'raw', v_lot_code, v_received_qty, v_received_qty,
      v_target_unit_id, v_unit_cost, coalesce(p_purchased_at, now()), v_expiry_date
    )
    returning id into v_lot_id;

    insert into public.stock_movements (
      shop_id, lot_id, item_type, ingredient_id, packaging_item_id,
      movement_type, quantity_delta, unit_id, unit_cost, total_cost,
      reference_type, reference_id, note
    )
    values (
      p_shop_id, v_lot_id, v_item_type, v_ingredient_id, v_packaging_id,
      'purchase_in', v_received_qty, v_target_unit_id, v_unit_cost, v_final_line_cost,
      'purchase', v_purchase_id, v_purchase_number || ' • ' || v_lot_code
    );
  end loop;

  if coalesce(p_payment_status, 'paid') = 'paid' and v_total_amount > 0 then
    insert into public.cash_transactions (
      shop_id, occurred_at, direction, channel, amount,
      reference_type, reference_id, note
    )
    values (
      p_shop_id, coalesce(p_purchased_at, now()), 'out',
      coalesce(p_payment_channel, 'qr_transfer'), v_total_amount,
      'purchase', v_purchase_id, 'ซื้อสินค้า ' || v_purchase_number
    );
  end if;

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'create_purchase', 'purchase', v_purchase_id,
    jsonb_build_object('purchase_number', v_purchase_number, 'total_amount', v_total_amount, 'item_count', v_item_count)
  );

  return v_purchase_id;
end;
$$;

-- Update record_preparation_batch_atomic to use generate_readable_lot_code('PREP')
create or replace function public.record_preparation_batch_atomic(
  p_shop_id uuid,
  p_source_lot_id uuid,
  p_input_quantity numeric,
  p_output_quantity numeric,
  p_prepared_at timestamptz,
  p_expiry_date date,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_lot public.inventory_lots%rowtype;
  v_total_cost numeric;
  v_usable_unit_cost numeric;
  v_output_lot_id uuid;
  v_output_lot_code text;
  v_batch_id uuid;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  if p_input_quantity <= 0 or p_output_quantity <= 0 then
    raise exception 'น้ำหนักก่อนและหลังเตรียมต้องมากกว่า 0';
  end if;

  if p_output_quantity > p_input_quantity then
    raise exception 'น้ำหนักหลังเตรียมต้องไม่มากกว่าน้ำหนักก่อนเตรียม';
  end if;

  select * into v_lot
  from public.inventory_lots
  where id = p_source_lot_id and shop_id = p_shop_id
  for update;

  if not found or v_lot.item_type <> 'ingredient' then
    raise exception 'ไม่พบล็อตวัตถุดิบต้นทาง';
  end if;

  if v_lot.remaining_quantity < p_input_quantity then
    raise exception 'สต็อกในล็อตไม่พอ (คงเหลือ %)', v_lot.remaining_quantity;
  end if;

  v_total_cost := round(p_input_quantity * v_lot.unit_cost, 2);
  v_usable_unit_cost := v_total_cost / p_output_quantity;

  update public.inventory_lots
  set remaining_quantity = round(remaining_quantity - p_input_quantity, 3)
  where id = v_lot.id;

  v_output_lot_code := public.generate_readable_lot_code(p_shop_id, 'PREP', coalesce(p_prepared_at, now()));

  insert into public.inventory_lots (
    shop_id, item_type, ingredient_id, packaging_item_id, purchase_item_id,
    lot_stage, lot_code, received_quantity, remaining_quantity,
    unit_id, unit_cost, received_at, expiry_date
  )
  values (
    p_shop_id, 'ingredient', v_lot.ingredient_id, null, v_lot.purchase_item_id,
    'prepared', v_output_lot_code, p_output_quantity, p_output_quantity,
    v_lot.unit_id, v_usable_unit_cost, coalesce(p_prepared_at, now()),
    coalesce(p_expiry_date, v_lot.expiry_date)
  )
  returning id into v_output_lot_id;

  insert into public.preparation_batches (
    shop_id, ingredient_id, source_lot_id, output_lot_id,
    input_quantity, output_quantity, total_cost, prepared_at, note
  )
  values (
    p_shop_id, v_lot.ingredient_id, v_lot.id, v_output_lot_id,
    p_input_quantity, p_output_quantity, v_total_cost, coalesce(p_prepared_at, now()), p_note
  )
  returning id into v_batch_id;

  insert into public.stock_movements (
    shop_id, lot_id, item_type, ingredient_id, packaging_item_id,
    movement_type, quantity_delta, unit_id, unit_cost, total_cost,
    reference_type, reference_id, note
  )
  values
    (
      p_shop_id, v_lot.id, 'ingredient', v_lot.ingredient_id, null,
      'prep_out', -p_input_quantity, v_lot.unit_id, v_lot.unit_cost, v_total_cost,
      'preparation_batch', v_batch_id, coalesce(p_note, 'เบิกปอก/เตรียมผลไม้')
    ),
    (
      p_shop_id, v_output_lot_id, 'ingredient', v_lot.ingredient_id, null,
      'prep_in', p_output_quantity, v_lot.unit_id, v_usable_unit_cost, v_total_cost,
      'preparation_batch', v_batch_id, coalesce(p_note, 'รับเนื้อพร้อมใช้') || ' • ' || v_output_lot_code
    );

  insert into public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  values (
    p_shop_id, v_user_id, 'record_preparation', 'preparation_batch', v_batch_id,
    jsonb_build_object(
      'source_lot_id', v_lot.id,
      'output_lot_id', v_output_lot_id,
      'output_lot_code', v_output_lot_code,
      'input_quantity', p_input_quantity,
      'output_quantity', p_output_quantity,
      'total_cost', v_total_cost
    )
  );

  return v_batch_id;
end;
$$;

grant execute on all functions in schema public to authenticated;
