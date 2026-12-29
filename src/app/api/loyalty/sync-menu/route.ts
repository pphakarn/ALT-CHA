import { NextResponse } from "next/server";
import { requireOwnerShop } from "@/lib/shop";

function inferCategory(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("มัทฉะ") || lower.includes("matcha")) return "มัทฉะ";
  if (lower.includes("โฮจิฉะ") || lower.includes("hojicha") || lower.includes("ชา")) return "ชา";
  if (
    lower.includes("กาแฟ") ||
    lower.includes("ลาเต้") ||
    lower.includes("อเมริกาโน") ||
    lower.includes("เอสเปรสโซ") ||
    lower.includes("coffee")
  ) {
    return "กาแฟ";
  }
  if (lower.includes("โกโก้") || lower.includes("ช็อกโก") || lower.includes("cocoa")) return "โกโก้";
  if (lower.includes("ท็อปปิ้ง") || lower.includes("ไข่มุก") || lower.includes("เพิ่ม")) return "ท็อปปิ้ง";
  return "เครื่องดื่ม";
}

export async function POST() {
  const { supabase, shop, schemaError } = await requireOwnerShop();
  if (schemaError || !shop) {
    return NextResponse.json(
      { ok: false, error: "ไม่สามารถตรวจสอบข้อมูลร้านได้" },
      { status: 401 }
    );
  }

  const loyaltyUrl = (
    process.env.LOYALTY_API_URL || "https://alt-cha-loyalty.pages.dev"
  ).replace(/\/+$/, "");
  const apiKey = (process.env.LOYALTY_API_KEY || "").trim();

  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า LOYALTY_API_KEY ใน .env.local" },
      { status: 500 }
    );
  }

  const { data: menus, error } = await supabase
    .from("menus")
    .select("id, name, category, storefront_price, delivery_price")
    .eq("shop_id", shop.id)
    .eq("is_active", true)
    .eq("is_base_recipe", false)
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json(
      { ok: false, error: `ดึงเมนูจากฐานข้อมูลไม่สำเร็จ: ${error.message}` },
      { status: 500 }
    );
  }

  const items = (menus ?? []).map((m, idx) => ({
    external_id: m.id,
    name: m.name,
    category: m.category === "topping" ? "ท็อปปิ้ง" : inferCategory(m.name),
    price_thb: Math.round(Number(m.storefront_price ?? m.delivery_price ?? 0)),
    sort_order: idx + 1,
  }));

  if (items.length === 0) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่มีเมนูที่เปิดขายในระบบ Alt Cha" },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(`${loyaltyUrl}/api/staff/menu/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": apiKey,
      },
      body: JSON.stringify({ items }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: data.error || `ซิงก์เมนูไม่สำเร็จ (${res.status})`,
        },
        { status: res.status }
      );
    }

    return NextResponse.json({
      ok: true,
      synced_count: data.synced_count ?? items.length,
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
