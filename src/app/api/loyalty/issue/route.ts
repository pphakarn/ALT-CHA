import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

interface IssuePayload {
  amount_thb: number;
  discount_thb?: number;
  coupon_code?: string;
  mode?: "screen" | "receipt";
  note?: string;
  external_ref?: string;
  items?: Array<{ name: string; qty: number; price: number }>;
}

export async function POST(request: Request) {
  // 1. Verify authenticated Alt Cha user
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "กรุณาเข้าสู่ระบบก่อนออก QR สะสมแต้ม" },
      { status: 401 }
    );
  }

  const loyaltyUrl = (
    process.env.LOYALTY_API_URL || "https://alt-cha-loyalty.pages.dev"
  ).replace(/\/+$/, "");
  const apiKey = (process.env.LOYALTY_API_KEY || "").trim();

  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        error: "ยังไม่ได้ตั้งค่า LOYALTY_API_KEY ใน .env.local ของระบบ Alt Cha",
      },
      { status: 500 }
    );
  }

  let body: IssuePayload;
  try {
    body = (await request.json()) as IssuePayload;
  } catch {
    return NextResponse.json(
      { ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const amountThb = Math.max(0, Math.floor(Number(body.amount_thb || 0)));
  const discountThb = Math.max(0, Math.floor(Number(body.discount_thb || 0)));
  const couponCode = (body.coupon_code || "").trim().toUpperCase() || undefined;

  if (!couponCode && discountThb === 0 && (!Number.isFinite(amountThb) || amountThb < 20)) {
    return NextResponse.json(
      { ok: false, error: "ยอดซื้อขั้นต่ำต้องตั้งแต่ 20 บาทขึ้นไป" },
      { status: 400 }
    );
  }

  try {
    const [tokenRes, settingsRes] = await Promise.all([
      fetch(`${loyaltyUrl}/api/staff/tokens`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Api-Key": apiKey,
        },
        body: JSON.stringify({
          amount_thb: amountThb,
          discount_thb: discountThb,
          coupon_code: couponCode,
          mode: body.mode || "screen",
          note: body.note,
          external_ref: body.external_ref,
          items: body.items,
        }),
      }),
      fetch(`${loyaltyUrl}/api/staff/settings`, {
        headers: { "X-Api-Key": apiKey },
      }).catch(() => null),
    ]);

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            tokenData.error ||
            `ไม่สามารถออก QR จากระบบสะสมแต้มได้ (${tokenRes.status})`,
        },
        { status: tokenRes.status }
      );
    }

    let settings = {
      shop_name: "Alt Cha",
      shop_subtitle: "Specialty Tea & Matcha",
      line_oa_id: "@683mlluf",
      receipt_footer: "ขอบคุณที่อุดหนุน Alt Cha ครับ",
    };

    if (settingsRes && settingsRes.ok) {
      try {
        const sData = await settingsRes.json();
        if (sData.ok && sData.settings) {
          settings = { ...settings, ...sData.settings };
        }
      } catch {
        // fallback to defaults
      }
    }

    return NextResponse.json({
      ok: true,
      token: tokenData.token,
      claim_url: tokenData.claim_url,
      settings,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? `เชื่อมต่อระบบสะสมแต้มไม่สำเร็จ: ${err.message}`
            : "เชื่อมต่อระบบสะสมแต้มไม่สำเร็จ",
      },
      { status: 502 }
    );
  }
}
