-- ============================================================================
-- Migration 012: Allow trusted server-side POS cancel (service_role) to call
-- cancel_sale_atomic while keeping browser/authenticated owner checks intact.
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
  v_is_service boolean :=
    coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or coalesce(current_setting('role', true), '') = 'service_role'
    or coalesce(auth.role(), '') = 'service_role';
  v_sale public.sales%rowtype;
  v_mv record;
  v_pay record;
begin
  if not v_is_service and (v_user_id is null or not public.is_shop_owner(p_shop_id)) then
    raise exception 'Unauthorized';
  end if;

  if v_user_id is null then
    select owner_id into v_user_id from public.shops where id = p_shop_id limit 1;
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

NOTIFY pgrst, 'reload schema';
