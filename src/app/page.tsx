import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Calculator,
  FileSpreadsheet,
  Receipt,
  ShoppingCart,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import {
  formatBaht,
  formatThaiDate,
  getBangkokFirstOfMonthStr,
} from "@/lib/format";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type {
  Expense,
  Ingredient,
  InventoryLot,
  PackagingItem,
  Sale,
  SaleFee,
  SaleItem,
} from "@/types/database";

export default async function HomePage() {
  const { isConfigured } = getSupabaseEnv();

  let userEmail: string | null = null;
  let shopName = "Alt Cha";
  let schemaError: string | null = null;
  let needsJoinShop = false;

  let monthRevenue = 0;
  let monthEstimatedProfit = 0;
  let monthBottles = 0;
  let inventoryValuation = 0;
  let lowStockAlerts: { name: string; remaining: number; min: number }[] = [];
  let expiringAlerts: { lotCode: string; expiryDate: string }[] = [];

  if (isConfigured) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      userEmail = user?.email ?? null;

      if (user) {
        let shopId: string | null = null;
        let shopLookupErr: string | null = null;

        const { data: profileRow } = await supabase
          .from("profiles")
          .select("shop_id")
          .eq("id", user.id)
          .maybeSingle();

        if (profileRow?.shop_id) {
          const { data: activeShop } = await supabase
            .from("shops")
            .select("id")
            .eq("id", profileRow.shop_id)
            .maybeSingle();
          if (activeShop?.id) {
            shopId = activeShop.id as string;
          }
        }

        if (!shopId) {
          const { data: firstShop, error: firstShopErr } = await supabase
            .from("shops")
            .select("id")
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle();
          if (firstShopErr) {
            shopLookupErr = firstShopErr.message;
          } else if (firstShop?.id) {
            shopId = firstShop.id as string;
          }
        }

        if (shopLookupErr) {
          schemaError = shopLookupErr;
        } else if (!shopId) {
          needsJoinShop = true;
        } else {
          const monthStartDate = getBangkokFirstOfMonthStr();
          const monthStart = `${monthStartDate}T00:00:00+07:00`;

          const [
            shopRes,
            salesRes,
            saleItemsRes,
            saleFeesRes,
            expensesRes,
            lotsRes,
            ingRes,
            pkgRes,
          ] = await Promise.all([
            supabase.from("shops").select("name").eq("id", shopId).maybeSingle(),
            supabase
              .from("sales")
              .select("*")
              .eq("shop_id", shopId)
              .eq("status", "completed")
              .gte("sold_at", monthStart),
            supabase.from("sale_items").select("*").eq("shop_id", shopId),
            supabase.from("sale_fees").select("*").eq("shop_id", shopId),
            supabase
              .from("expenses")
              .select("*")
              .eq("shop_id", shopId)
              .gte("expense_date", monthStartDate),
            supabase
              .from("inventory_lots")
              .select("*")
              .eq("shop_id", shopId)
              .gt("remaining_quantity", 0),
            supabase
              .from("ingredients")
              .select("*")
              .eq("shop_id", shopId)
              .eq("is_active", true),
            supabase
              .from("packaging_items")
              .select("*")
              .eq("shop_id", shopId)
              .eq("is_active", true),
          ]);

          if (shopRes.error) {
            schemaError = shopRes.error.message;
          } else {
            shopName = shopRes.data?.name ?? "Alt Cha";
            const monthSales = (salesRes.data ?? []) as Sale[];
            const monthSaleIds = new Set(monthSales.map((s) => s.id));
            const monthItems = ((saleItemsRes.data ?? []) as SaleItem[]).filter(
              (it) => monthSaleIds.has(it.sale_id)
            );
            const monthFees = ((saleFeesRes.data ?? []) as SaleFee[]).filter(
              (f) => monthSaleIds.has(f.sale_id)
            );
            const monthExpenses = (expensesRes.data ?? []) as Expense[];
            const activeLots = (lotsRes.data ?? []) as InventoryLot[];
            const ingredients = (ingRes.data ?? []) as Ingredient[];
            const packaging = (pkgRes.data ?? []) as PackagingItem[];

            monthRevenue = monthSales.reduce(
              (s, x) => s + Number(x.net_sales),
              0
            );
            monthBottles = monthItems.reduce(
              (s, x) => s + Number(x.quantity),
              0
            );
            const monthCogs = monthItems.reduce(
              (s, x) => s + Number(x.total_cost),
              0
            );
            const monthGp = monthFees.reduce((s, x) => s + Number(x.amount), 0);
            const monthExp = monthExpenses.reduce(
              (s, x) => s + Number(x.amount),
              0
            );
            monthEstimatedProfit = monthRevenue - monthCogs - monthGp - monthExp;

            inventoryValuation = activeLots.reduce(
              (s, l) => s + Number(l.remaining_quantity) * Number(l.unit_cost),
              0
            );

            // Low stock alerts
            const qtyByKey = new Map<string, number>();
            for (const l of activeLots) {
              const key =
                l.item_type === "ingredient"
                  ? `ing:${l.ingredient_id}`
                  : `pkg:${l.packaging_item_id}`;
              qtyByKey.set(
                key,
                (qtyByKey.get(key) ?? 0) + Number(l.remaining_quantity)
              );
            }

            lowStockAlerts = [
              ...ingredients
                .filter(
                  (i) =>
                    Number(i.minimum_stock) > 0 &&
                    (qtyByKey.get(`ing:${i.id}`) ?? 0) < Number(i.minimum_stock)
                )
                .map((i) => ({
                  name: i.name,
                  remaining: qtyByKey.get(`ing:${i.id}`) ?? 0,
                  min: Number(i.minimum_stock),
                })),
              ...packaging
                .filter(
                  (p) =>
                    Number(p.minimum_stock) > 0 &&
                    (qtyByKey.get(`pkg:${p.id}`) ?? 0) < Number(p.minimum_stock)
                )
                .map((p) => ({
                  name: p.name,
                  remaining: qtyByKey.get(`pkg:${p.id}`) ?? 0,
                  min: Number(p.minimum_stock),
                })),
            ].slice(0, 6);

            // Expiring soon alerts (<= 3 days)
            const threshold = Date.now() + 3 * 24 * 60 * 60 * 1000;
            expiringAlerts = activeLots
              .filter(
                (l) =>
                  l.expiry_date &&
                  new Date(l.expiry_date).getTime() <= threshold
              )
              .slice(0, 6)
              .map((l) => ({
                lotCode: l.lot_code,
                expiryDate: l.expiry_date!,
              }));
          }
        }
      }
    } catch (err) {
      schemaError =
        err instanceof Error ? err.message : "Unknown Supabase error";
    }
  }

  if (needsJoinShop) {
    redirect("/join-shop");
  }

  const totalAlerts = lowStockAlerts.length + expiringAlerts.length;

  return (
    <AppShell userEmail={userEmail}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            {shopName} — ภาพรวมเดือนนี้
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            สรุปยอดขาย กำไร มูลค่าสต็อก และรายการที่ต้องดำเนินการ
          </p>
        </div>

        {isConfigured && schemaError && (
          <SchemaRequiredNotice errorMessage={schemaError} />
        )}

        {/* 4 Focused Executive KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <p className="text-xs font-medium text-stone-500">ยอดขายเดือนนี้</p>
            <p className="mt-1 text-2xl font-bold text-stone-900">
              {formatBaht(monthRevenue)}
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              {monthBottles} ขวดที่ขายได้
            </p>
          </div>

          <div
            className={`rounded-xl border p-5 ${
              monthEstimatedProfit >= 0
                ? "border-emerald-200 bg-emerald-50/70"
                : "border-red-200 bg-red-50/70"
            }`}
          >
            <p className="text-xs font-semibold text-stone-700">
              กำไรสุทธิเบื้องต้นเดือนนี้
            </p>
            <p
              className={`mt-1 text-2xl font-bold ${
                monthEstimatedProfit >= 0 ? "text-emerald-900" : "text-red-700"
              }`}
            >
              {monthEstimatedProfit >= 0 ? "+" : ""}
              {formatBaht(monthEstimatedProfit)}
            </p>
            <p className="mt-0.5 text-xs text-stone-600">
              หลังหัก COGS, GP และค่าใช้จ่าย
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <p className="text-xs font-medium text-stone-500">
              มูลค่าสต็อกคงเหลือ
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-900">
              {formatBaht(inventoryValuation)}
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              วัตถุดิบ + บรรจุภัณฑ์ (FIFO)
            </p>
          </div>

          <div
            className={`rounded-xl border p-5 ${
              totalAlerts > 0
                ? "border-amber-200 bg-amber-50/70"
                : "border-stone-200 bg-white"
            }`}
          >
            <p className="text-xs font-medium text-stone-600">
              รายการที่ต้องดำเนินการ
            </p>
            <p className="mt-1 text-2xl font-bold text-stone-900">
              {totalAlerts} รายการ
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              สต็อกต่ำ {lowStockAlerts.length} • ใกล้หมดอายุ{" "}
              {expiringAlerts.length}
            </p>
          </div>
        </div>

        {/* Actionable Alerts */}
        {totalAlerts > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
            <div className="flex items-center gap-2 font-semibold text-amber-950">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              แจ้งเตือนสต็อกและวันหมดอายุ
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {lowStockAlerts.length > 0 && (
                <div className="rounded-lg bg-white p-3.5 text-xs">
                  <p className="font-semibold text-stone-800">
                    สต็อกต่ำกว่าขั้นต่ำ (ควรสั่งซื้อเพิ่ม)
                  </p>
                  <ul className="mt-2 space-y-1 text-stone-600">
                    {lowStockAlerts.map((a, i) => (
                      <li key={i} className="flex justify-between">
                        <span>{a.name}</span>
                        <span className="font-semibold text-amber-700">
                          เหลือ {a.remaining} / ขั้นต่ำ {a.min}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {expiringAlerts.length > 0 && (
                <div className="rounded-lg bg-white p-3.5 text-xs">
                  <p className="font-semibold text-stone-800">
                    ล็อตใกล้หมดอายุ (≤ 3 วัน)
                  </p>
                  <ul className="mt-2 space-y-1 text-stone-600">
                    {expiringAlerts.map((e, i) => (
                      <li key={i} className="flex justify-between">
                        <span className="font-mono">{e.lotCode}</span>
                        <span className="font-semibold text-red-600">
                          หมดอายุ {formatThaiDate(e.expiryDate)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Quick Actions */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: "/sales",
              title: "บันทึกขายสินค้า",
              desc: "ลงบิลหน้าร้าน/Delivery + ตัดสต็อก FIFO",
              icon: Receipt,
            },
            {
              href: "/purchases",
              title: "รับซื้อสินค้าเข้าสต็อก",
              desc: "บันทึกซื้อผลไม้ ใบชา และบรรจุภัณฑ์",
              icon: ShoppingCart,
            },
            {
              href: "/pricing",
              title: "คำนวณต้นทุน & ราคาขาย",
              desc: "ดูราคาแนะนำหน้าร้าน/GP และกำไร/ขวด",
              icon: Calculator,
            },
            {
              href: "/reports",
              title: "งบกำไรขาดทุน (P&L)",
              desc: "ดูจุดคุ้มทุน Export CSV และ Backup",
              icon: FileSpreadsheet,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className="group rounded-xl border border-stone-200 bg-white p-5 transition hover:border-emerald-400 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                    <Icon className="h-4 w-4" />
                  </div>
                  <ArrowRight className="h-4 w-4 text-stone-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                </div>
                <h2 className="mt-3 text-sm font-semibold text-stone-900">
                  {card.title}
                </h2>
                <p className="mt-1 text-xs text-stone-500">{card.desc}</p>
              </Link>
            );
          })}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-5 py-3 text-xs text-stone-600">
          <span className="flex items-center gap-2">
            <Boxes className="h-4 w-4 text-emerald-600" />
            ระบบพร้อมใช้งานครบทั้ง 7 Sprints (Master Data • FIFO Inventory • Base Tea Recipes • Auto-Yield • Pricing • Atomic Sales • P&amp;L)
          </span>
          <Link
            href="/inventory"
            className="font-semibold text-emerald-700 hover:underline"
          >
            ดูสต็อกทั้งหมด →
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
