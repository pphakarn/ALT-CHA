-- ============================================================================
-- Migration 010: Atomic Undo / Cancel RPCs for Inventory
-- Supports reverting:
--   1. Manual lot edits / stock adjustments (quantity, unit_cost, expiry_date)
--   2. Preparation batches (restores raw lot, deletes unused prepared lot)
--   3. Waste records (restores deducted lot quantity)
-- ============================================================================

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS previous_state jsonb;

-- 1. Cancel a preparation batch and restore the raw source lot
CREATE OR REPLACE FUNCTION public.cancel_preparation_batch_atomic(
  p_shop_id uuid,
  p_batch_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_batch public.preparation_batches%rowtype;
  v_output_lot public.inventory_lots%rowtype;
  v_has_other_usage boolean := false;
BEGIN
  IF v_user_id IS NULL OR NOT public.is_shop_owner(p_shop_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_batch
  FROM public.preparation_batches
  WHERE id = p_batch_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบประวัติรอบเตรียมผลไม้ที่ต้องการยกเลิก';
  END IF;

  -- Verify output lot has not been consumed or modified after preparation
  IF v_batch.output_lot_id IS NOT NULL THEN
    SELECT * INTO v_output_lot
    FROM public.inventory_lots
    WHERE id = v_batch.output_lot_id AND shop_id = p_shop_id
    FOR UPDATE;

    IF FOUND THEN
      IF round(v_output_lot.remaining_quantity, 3) < round(v_output_lot.received_quantity, 3) THEN
        RAISE EXCEPTION 'ไม่สามารถยกเลิกได้ เนื่องจากล็อตเนื้อพร้อมใช้ (%) ถูกนำไปขายหรือตัดสต็อกไปแล้ว', v_output_lot.lot_code;
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM public.stock_movements
        WHERE shop_id = p_shop_id
          AND lot_id = v_output_lot.id
          AND NOT (reference_type = 'preparation_batch' AND reference_id = v_batch.id)
      ) INTO v_has_other_usage;

      IF v_has_other_usage THEN
        RAISE EXCEPTION 'ไม่สามารถยกเลิกได้ เนื่องจากล็อตเนื้อพร้อมใช้ (%) มีรายการเคลื่อนไหวอื่นแล้ว', v_output_lot.lot_code;
      END IF;
    END IF;
  END IF;

  -- Restore raw source lot quantity
  UPDATE public.inventory_lots
  SET remaining_quantity = round(remaining_quantity + v_batch.input_quantity, 3)
  WHERE id = v_batch.source_lot_id AND shop_id = p_shop_id;

  -- Remove associated movements, batch record, and output lot
  DELETE FROM public.stock_movements
  WHERE shop_id = p_shop_id
    AND reference_type = 'preparation_batch'
    AND reference_id = v_batch.id;

  DELETE FROM public.preparation_batches
  WHERE id = v_batch.id AND shop_id = p_shop_id;

  IF v_batch.output_lot_id IS NOT NULL THEN
    DELETE FROM public.inventory_lots
    WHERE id = v_batch.output_lot_id AND shop_id = p_shop_id;
  END IF;

  INSERT INTO public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  VALUES (
    p_shop_id, v_user_id, 'cancel_preparation', 'preparation_batch', v_batch.id,
    jsonb_build_object(
      'source_lot_id', v_batch.source_lot_id,
      'output_lot_id', v_batch.output_lot_id,
      'restored_input_quantity', v_batch.input_quantity,
      'removed_output_quantity', v_batch.output_quantity
    )
  );
END;
$$;

-- 2. Cancel a waste record and restore the deducted lot quantity
CREATE OR REPLACE FUNCTION public.cancel_waste_record_atomic(
  p_shop_id uuid,
  p_waste_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_waste public.waste_records%rowtype;
BEGIN
  IF v_user_id IS NULL OR NOT public.is_shop_owner(p_shop_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_waste
  FROM public.waste_records
  WHERE id = p_waste_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการของเสียที่ต้องการยกเลิก';
  END IF;

  IF v_waste.lot_id IS NOT NULL THEN
    UPDATE public.inventory_lots
    SET remaining_quantity = round(remaining_quantity + v_waste.quantity, 3)
    WHERE id = v_waste.lot_id AND shop_id = p_shop_id;
  END IF;

  DELETE FROM public.stock_movements
  WHERE shop_id = p_shop_id
    AND reference_type = 'waste_record'
    AND reference_id = v_waste.id;

  DELETE FROM public.waste_records
  WHERE id = v_waste.id AND shop_id = p_shop_id;

  INSERT INTO public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  VALUES (
    p_shop_id, v_user_id, 'cancel_waste', 'waste_record', v_waste.id,
    jsonb_build_object(
      'lot_id', v_waste.lot_id,
      'restored_quantity', v_waste.quantity,
      'total_cost', v_waste.total_cost
    )
  );
END;
$$;

-- 3. Cancel a manual stock adjustment and restore previous quantity, unit_cost, and expiry_date
CREATE OR REPLACE FUNCTION public.cancel_stock_adjustment_atomic(
  p_shop_id uuid,
  p_movement_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_move public.stock_movements%rowtype;
  v_lot public.inventory_lots%rowtype;
  v_restored_qty numeric;
  v_prev_unit_cost numeric;
  v_has_prev_expiry boolean := false;
  v_prev_expiry date;
BEGIN
  IF v_user_id IS NULL OR NOT public.is_shop_owner(p_shop_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_move
  FROM public.stock_movements
  WHERE id = p_movement_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการปรับสต็อกที่ต้องการยกเลิก';
  END IF;

  IF v_move.movement_type <> 'adjustment' THEN
    RAISE EXCEPTION 'รายการนี้ไม่ใช่การปรับยอดสต็อกด้วยตนเอง';
  END IF;

  IF v_move.lot_id IS NULL THEN
    RAISE EXCEPTION 'ไม่พบล็อตสต็อกอ้างอิงของรายการนี้';
  END IF;

  SELECT * INTO v_lot
  FROM public.inventory_lots
  WHERE id = v_move.lot_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบล็อตสต็อกที่ต้องการคืนค่า';
  END IF;

  v_restored_qty := round(v_lot.remaining_quantity - v_move.quantity_delta, 3);
  IF v_restored_qty < 0 THEN
    RAISE EXCEPTION 'ไม่สามารถคืนค่าได้ เนื่องจากสต็อกที่ปรับเพิ่มเข้าไปถูกใช้งานไปแล้ว (คงเหลือ %)', v_lot.remaining_quantity;
  END IF;

  v_prev_unit_cost := v_lot.unit_cost;
  IF v_move.previous_state IS NOT NULL AND v_move.previous_state ? 'unit_cost' THEN
    v_prev_unit_cost := (v_move.previous_state->>'unit_cost')::numeric;
  END IF;

  IF v_move.previous_state IS NOT NULL AND v_move.previous_state ? 'expiry_date' THEN
    v_has_prev_expiry := true;
    v_prev_expiry := nullif(v_move.previous_state->>'expiry_date', '')::date;
  END IF;

  UPDATE public.inventory_lots
  SET
    remaining_quantity = v_restored_qty,
    unit_cost = v_prev_unit_cost,
    expiry_date = CASE WHEN v_has_prev_expiry THEN v_prev_expiry ELSE expiry_date END
  WHERE id = v_lot.id AND shop_id = p_shop_id;

  DELETE FROM public.stock_movements
  WHERE id = v_move.id AND shop_id = p_shop_id;

  INSERT INTO public.audit_logs (shop_id, actor_id, action, entity_type, entity_id, payload)
  VALUES (
    p_shop_id, v_user_id, 'cancel_stock_adjustment', 'inventory_lot', v_lot.id,
    jsonb_build_object(
      'movement_id', v_move.id,
      'reverted_delta', v_move.quantity_delta,
      'restored_quantity', v_restored_qty,
      'restored_unit_cost', v_prev_unit_cost
    )
  );
END;
$$;
