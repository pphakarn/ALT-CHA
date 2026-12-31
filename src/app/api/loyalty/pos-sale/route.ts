import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

interface PosSaleItemInput {
  external_id?: string | null;
  name: string;
  qty: number;
  price: number;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const expectedKey = (process.env.LOYALTY_API_KEY || "").trim();
  const providedKey = (request.headers.get("x-api-key") || "").trim();

  if (!expectedKey || !providedKey || providedKey !== expectedKey) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized POS sync request" },
      { status: 401 }
    );
  }

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY ใน Vercel Environment Variables",
      },
      { status: 500 }
    );
  }

  let body: {
    receipt_no?: string;
    token_code?: string;
    sold_at?: string;
    payment_method?: string;
    discount_thb?: number;
    coupon_code?: string | null;
    note?: string | null;
    items?: PosSaleItemInput[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return NextResponse.json(
      { ok: false, error: "ไม่มีรายการสินค้าสำหรับบันทึกขาย" },
      { status: 400 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Resolve shop_id and map each POS item -> Alt Cha menu_id
  const { data: shops, error: shopErr } = await supabase
    .from("shops")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1);

  if (shopErr) {
    return NextResponse.json(
      {
        ok: false,
        error: `เชื่อมต่อ Supabase (shops) ไม่สำเร็จ: ${shopErr.message}`,
      },
      { status: 500 }
    );
  }

  if (!shops || shops.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "ไม่พบข้อมูลร้านในระบบหลังบ้าน (ตรวจสอบว่า SUPABASE_SERVICE_ROLE_KEY บน Vercel เป็นคีย์ service_role ไม่ใช่ anon)",
      },
      { status: 500 }
    );
  }

  let shopId = shops[0].id as string;

  // Fetch active sellable menus for matching by UUID or name
  const { data: menus, error: menuErr } = await supabase
    .from("menus")
    .select("id, shop_id, name")
    .eq("is_base_recipe", false);

  if (menuErr || !menus) {
    return NextResponse.json(
      { ok: false, error: `ดึงรายการเมนูไม่สำเร็จ: ${menuErr?.message}` },
      { status: 500 }
    );
  }

  const byId = new Map(menus.map((m) => [m.id as string, m]));
  const byName = new Map(
    menus.map((m) => [(m.name as string).trim().toLowerCase(), m])
  );

  const saleItems: Array<{
    menu_id: string;
    quantity: number;
    unit_price: number;
    discount_amount: number;
  }> = [];
  const unmatchedNames: string[] = [];

  for (const item of rawItems) {
    const qty = Math.floor(Number(item.qty || 0));
    const price = Math.max(0, Number(item.price || 0));
    if (qty <= 0) continue;

    let matched =
      item.external_id && UUID_RE.test(item.external_id)
        ? byId.get(item.external_id)
        : undefined;

    if (!matched && item.name) {
      matched = byName.get(item.name.trim().toLowerCase());
    }

    if (!matched) {
      unmatchedNames.push(item.name || "ไม่ทราบชื่อ");
      continue;
    }

    shopId = matched.shop_id as string;
    saleItems.push({
      menu_id: matched.id as string,
      quantity: qty,
      unit_price: price,
      discount_amount: 0,
    });
  }

  if (unmatchedNames.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `ไม่พบเมนูในหลังบ้าน: ${unmatchedNames.join(", ")} (กรุณากดซิงก์เมนูจาก Alt Cha)`,
      },
      { status: 422 }
    );
  }

  if (saleItems.length === 0) {
    return NextResponse.json(
      { ok: false, error: "ไม่มีรายการเมนูที่ตรงกับระบบหลังบ้าน" },
      { status: 400 }
    );
  }

  const receiptNo = (body.receipt_no || body.token_code || "").trim();
  const idempotencyKey = `POS-${receiptNo || crypto.randomUUID()}`;
  const paymentMethod =
    body.payment_method === "cash" ? "cash" : "qr_transfer";
  const discountAmount = Math.max(0, Number(body.discount_thb || 0));
  const noteParts = [
    receiptNo ? `POS ${receiptNo}` : "POS",
    body.coupon_code ? `คูปอง ${body.coupon_code}` : "",
    body.note ? body.note.trim() : "",
  ].filter(Boolean);

  const { data: saleId, error: rpcErr } = await supabase.rpc(
    "create_sale_atomic",
    {
      p_shop_id: shopId,
      p_channel: "storefront",
      p_sold_at: body.sold_at || new Date().toISOString(),
      p_discount_amount: discountAmount,
      p_gp_rate_pct: 0,
      p_payment_method: paymentMethod,
      p_idempotency_key: idempotencyKey,
      p_note: noteParts.join(" • ").slice(0, 200),
      p_items: saleItems,
    }
  );

  if (rpcErr || !saleId) {
    return NextResponse.json(
      {
        ok: false,
        error: rpcErr?.message || "บันทึกยอดขายเข้าหลังบ้านไม่สำเร็จ",
      },
      { status: 400 }
    );
  }

  const { data: saleRow } = await supabase
    .from("sales")
    .select("order_number")
    .eq("id", saleId)
    .maybeSingle();

  return NextResponse.json({
    ok: true,
    sale_id: saleId,
    order_number: (saleRow?.order_number as string) || receiptNo,
  });
}
