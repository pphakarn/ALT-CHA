import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function POST(request: Request) {
  const expectedKey = (process.env.LOYALTY_API_KEY || "").trim();
  const providedKey = (request.headers.get("x-api-key") || "").trim();

  if (!expectedKey || !providedKey || providedKey !== expectedKey) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized POS cancel request" },
      { status: 401 }
    );
  }

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY" },
      { status: 500 }
    );
  }

  let body: {
    order_number?: string | null;
    receipt_no?: string | null;
    reason?: string | null;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const orderNumber = (body.order_number || "").trim();
  const receiptNo = (body.receipt_no || "").trim();

  if (!orderNumber && !receiptNo) {
    return NextResponse.json(
      { ok: false, error: "ต้องระบุ order_number หรือ receipt_no" },
      { status: 400 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Match sale by order_number first, then by idempotency_key ('POS-<receipt_no>')
  type SaleMatch = {
    id: string;
    shop_id: string;
    order_number: string;
    status: string;
  };
  let sale: SaleMatch | null = null;

  if (orderNumber) {
    const { data } = await supabase
      .from("sales")
      .select("id, shop_id, order_number, status")
      .eq("order_number", orderNumber)
      .limit(1)
      .maybeSingle();
    if (data) sale = data as SaleMatch;
  }

  if (!sale && receiptNo) {
    const { data } = await supabase
      .from("sales")
      .select("id, shop_id, order_number, status")
      .eq("idempotency_key", `POS-${receiptNo}`)
      .limit(1)
      .maybeSingle();
    if (data) sale = data as SaleMatch;
  }

  if (!sale) {
    return NextResponse.json({
      ok: true,
      not_found: true,
      message: "ไม่พบบิลนี้ในระบบหลังบ้าน (อาจยังไม่ได้ซิงก์)",
    });
  }

  if (sale.status === "cancelled") {
    return NextResponse.json({
      ok: true,
      already_cancelled: true,
      order_number: sale.order_number,
    });
  }

  const reason =
    (body.reason || "").trim() ||
    `ยกเลิกบิลจาก POS${receiptNo ? ` (${receiptNo})` : ""}`;

  const { error: rpcErr } = await supabase.rpc("cancel_sale_atomic", {
    p_shop_id: sale.shop_id,
    p_sale_id: sale.id,
    p_reason: reason,
  });

  if (rpcErr) {
    return NextResponse.json(
      { ok: false, error: rpcErr.message },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    cancelled: true,
    sale_id: sale.id,
    order_number: sale.order_number,
  });
}
