import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "กรุณาเข้าสู่ระบบก่อนตรวจสอบคูปอง" },
      { status: 401 }
    );
  }

  const loyaltyUrl = (
    process.env.LOYALTY_API_URL || "https://alt-cha-loyalty.pages.dev"
  ).replace(/\/+$/, "");
  const apiKey = (process.env.LOYALTY_API_KEY || "").trim();

  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า LOYALTY_API_KEY" },
      { status: 500 }
    );
  }

  let body: { code?: string };
  try {
    body = (await request.json()) as { code?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const code = (body.code || "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json(
      { ok: false, error: "กรุณากรอกรหัสคูปอง" },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(
      `${loyaltyUrl}/api/staff/redemptions/${encodeURIComponent(code)}`,
      { headers: { "X-Api-Key": apiKey } }
    );
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return NextResponse.json(
        { ok: false, error: data.error || "ไม่พบคูปองหรือคูปองใช้งานไม่ได้" },
        { status: res.status }
      );
    }
    return NextResponse.json({ ok: true, redemption: data.redemption });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? `เชื่อมต่อระบบคูปองไม่สำเร็จ: ${err.message}`
            : "เชื่อมต่อระบบคูปองไม่สำเร็จ",
      },
      { status: 502 }
    );
  }
}
