-- ============================================================================
-- เพิ่มรายการที่ตกหล่น: หลอด (บรรจุภัณฑ์ + สต็อก 100 อัน 26 บาท),
-- ทิชชู่สัมผัสอาหาร (ค่าใช้จ่าย 49 บาท), และอุปกรณ์ใช้ซ้ำ 12 รายการ (480.30 บาท)
-- โดยไม่แก้ไขสูตรน้ำชาเดิม (น้ำชาเขียวมะลิ)
-- นำไปวางและกด Run ใน Supabase Dashboard -> SQL Editor ได้เลย
-- ============================================================================

do $$
declare
  v_shop_id uuid;
  v_piece_unit_id uuid;
  v_pkg_cat_id uuid;
  v_straw_id uuid;
  v_po_id uuid;
  v_po_item_id uuid;
  v_lot_id uuid;
  v_exp_id uuid;
  v_rec record;
begin
  -- 1. หาร้านของบัญชีที่ใช้งานอยู่ (pimphakarn.h@gmail.com) หรือร้านล่าสุด
  select s.id into v_shop_id
  from public.shops s
  join auth.users u on u.id = s.owner_id
  where u.email = 'pimphakarn.h@gmail.com'
  limit 1;

  if v_shop_id is null then
    select id into v_shop_id from public.shops order by created_at desc limit 1;
  end if;

  if v_shop_id is null then
    raise exception 'ไม่พบข้อมูลร้านในตาราง shops';
  end if;

  -- 2. หาหน่วย piece และหมวดหมู่ ถุงหิ้ว/หลอด
  select id into v_piece_unit_id
  from public.units
  where shop_id = v_shop_id and code = 'piece'
  limit 1;

  select id into v_pkg_cat_id
  from public.packaging_categories
  where shop_id = v_shop_id and name like '%หลอด%'
  limit 1;

  -- 3. เพิ่มบรรจุภัณฑ์ "หลอด" (ถ้ายังไม่มี) + รับเข้าสต็อก 100 อัน 26 บาท (0.26 ฿/อัน)
  select id into v_straw_id
  from public.packaging_items
  where shop_id = v_shop_id and name = 'หลอด'
  limit 1;

  if v_straw_id is null then
    insert into public.packaging_items (
      shop_id, name, category_id, unit_id, size_ml, minimum_stock, note
    )
    values (
      v_shop_id, 'หลอด', v_pkg_cat_id, v_piece_unit_id, null, 30, 'บรรจุแพ็ก: 100 อัน/แพ็ก (26 บาท)'
    )
    returning id into v_straw_id;

    insert into public.purchases (
      shop_id, purchase_number, purchased_at, subtotal, discount_amount,
      delivery_fee, other_cost, total_amount, allocation_method, payment_status, status, note
    )
    values (
      v_shop_id, 'PO-STRAW-' || to_char(now(), 'YYYYMMDD-HH24MISS'), now(),
      26.00, 0, 0, 0, 26.00, 'value', 'paid', 'completed', 'รับเข้าหลอด 100 อัน'
    )
    returning id into v_po_id;

    insert into public.purchase_items (
      shop_id, purchase_id, item_type, packaging_item_id, quantity,
      purchase_unit_id, unit_price, line_total, received_quantity
    )
    values (
      v_shop_id, v_po_id, 'packaging', v_straw_id, 100,
      v_piece_unit_id, 0.26, 26.00, 100
    )
    returning id into v_po_item_id;

    insert into public.inventory_lots (
      shop_id, item_type, packaging_item_id, purchase_item_id, lot_stage,
      lot_code, received_quantity, remaining_quantity, unit_id, unit_cost, received_at
    )
    values (
      v_shop_id, 'packaging', v_straw_id, v_po_item_id, 'raw',
      'LOT-STRAW-' || to_char(now(), 'YYMMDD'), 100, 100, v_piece_unit_id, 0.26, now()
    )
    returning id into v_lot_id;

    insert into public.stock_movements (
      shop_id, lot_id, item_type, packaging_item_id, movement_type,
      quantity_delta, unit_id, unit_cost, total_cost, reference_type, reference_id, note
    )
    values (
      v_shop_id, v_lot_id, 'packaging', v_straw_id, 'purchase_in',
      100, v_piece_unit_id, 0.26, 26.00, 'purchase', v_po_id, 'รับเข้าหลอด 100 อัน'
    );

    insert into public.cash_transactions (
      shop_id, occurred_at, direction, channel, amount, reference_type, reference_id, note
    )
    values (
      v_shop_id, now(), 'out', 'qr_transfer', 26.00, 'purchase', v_po_id, 'ซื้อหลอด 100 อัน'
    );
  end if;

  -- ผูก "หลอด" (1 อัน) เข้ากับเมนูขายจริงที่ใช้งานอยู่ (ไม่แตะสูตรเบสน้ำชา)
  for v_rec in
    select r.id as recipe_id
    from public.recipes r
    join public.menus m on m.id = r.menu_id
    where r.shop_id = v_shop_id
      and r.status = 'active'
      and coalesce(m.is_base_recipe, false) = false
  loop
    if not exists (
      select 1 from public.recipe_packaging
      where recipe_id = v_rec.recipe_id and packaging_item_id = v_straw_id
    ) then
      insert into public.recipe_packaging (shop_id, recipe_id, packaging_item_id, quantity)
      values (v_shop_id, v_rec.recipe_id, v_straw_id, 1);
    end if;
  end loop;

  -- 4. เพิ่มค่าใช้จ่าย "ทิชชู่สัมผัสอาหาร" 49 บาท (ถ้ายังไม่มี)
  if not exists (
    select 1 from public.expenses
    where shop_id = v_shop_id and title = 'ทิชชู่สัมผัสอาหาร'
  ) then
    insert into public.expenses (
      shop_id, expense_date, category, title, amount, payment_method, is_fixed_cost, note
    )
    values (
      v_shop_id, current_date, 'supplies', 'ทิชชู่สัมผัสอาหาร', 49.00, 'qr_transfer', false, 'วัสดุสิ้นเปลืองเตรียมผลไม้'
    )
    returning id into v_exp_id;

    insert into public.cash_transactions (
      shop_id, occurred_at, direction, channel, amount, reference_type, reference_id, note
    )
    values (
      v_shop_id, now(), 'out', 'qr_transfer', 49.00, 'expense', v_exp_id, 'ค่าใช้จ่าย: ทิชชู่สัมผัสอาหาร'
    );
  end if;

  -- 5. เพิ่มอุปกรณ์ใช้ซ้ำ 12 รายการ (รวม 480.30 บาท, อายุใช้งาน 12 เดือน)
  insert into public.equipment (shop_id, name, purchase_price, purchased_at, useful_life_months, salvage_value)
  select v_shop_id, v.name, v.price, current_date, 12, 0
  from (
    values
      ('กระปุกเก็บชา', 33.00),
      ('ขวดน้ำเชื่อม', 28.00),
      ('มีด 3 เล่ม', 49.00),
      ('เขียง', 28.00),
      ('ขวดเก็บชาหลังชง', 39.00),
      ('ถุงชงชา', 21.00),
      ('ที่คีบ 1 อัน', 9.00),
      ('แก้วตวง', 16.00),
      ('ตาชั่ง', 100.30),
      ('ช้อนคน', 12.00),
      ('กล่องเก็บผลไม้', 120.00),
      ('เหยือกชา', 25.00)
  ) as v(name, price)
  where not exists (
    select 1 from public.equipment e
    where e.shop_id = v_shop_id and e.name = v.name
  );
end $$;
