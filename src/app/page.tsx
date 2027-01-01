import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Calculator,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  QrCode,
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
        {/* Header + Primary Action Bar */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#0C1A36]">
              {shopName} — ภาพรวมเดือนนี้
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              สรุปยอดขาย กำไร สต็อกคงเหลือ และรายการที่ต้องจัดการ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/sales"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#0044CC] active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              บันทึกขาย
            </Link>
            <Link
              href="/purchases"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#EAE2C8] bg-white px-4 py-2.5 text-xs font-bold text-[#0C1A36] transition hover:border-[#0055FF]/40 hover:bg-[#EEF4FF] active:scale-[0.98]"
            >
              <ShoppingCart className="h-4 w-4 text-[#0055FF]" />
              ซื้อของเข้า
            </Link>
            <a
              href="https://alt-cha-loyalty.pages.dev/staff"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#FED74F] px-4 py-2.5 text-xs font-extrabold text-[#003EC2] transition hover:bg-[#F7CB35] active:scale-[0.98]"
            >
              <QrCode className="h-4 w-4" />
              เปิด POS
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {isConfigured && schemaError && (
          <SchemaRequiredNotice errorMessage={schemaError} />
        )}

        {/* 4 Clickable Executive KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/sales"
            className="group rounded-2xl border border-[#EAE2C8] bg-white p-5 shadow-2xs transition hover:border-[#0055FF]/50 hover:shadow-sm"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-stone-500">ยอดขายเดือนนี้</p>
              <Receipt className="h-4 w-4 text-[#0055FF]" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-[#0C1A36] tabular-nums">
              {formatBaht(monthRevenue)}
            </p>
            <p className="mt-1 text-xs font-medium text-stone-500">
              {monthBottles} ขวดที่ขายได้ →
            </p>
          </Link>

          <Link
            href="/reports"
            className={`group rounded-2xl border p-5 shadow-2xs transition hover:shadow-sm ${
              monthEstimatedProfit >= 0
                ? "border-emerald-200 bg-emerald-50/75 hover:border-emerald-400"
                : "border-red-200 bg-red-50/75 hover:border-red-400"
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-stone-700">
                กำไรสุทธิเดือนนี้
              </p>
              <FileSpreadsheet
                className={`h-4 w-4 ${
                  monthEstimatedProfit >= 0 ? "text-emerald-700" : "text-red-600"
                }`}
              />
            </div>
            <p
              className={`mt-2 text-2xl font-extrabold tabular-nums ${
                monthEstimatedProfit >= 0 ? "text-emerald-900" : "text-red-700"
              }`}
            >
              {monthEstimatedProfit >= 0 ? "+" : ""}
              {formatBaht(monthEstimatedProfit)}
            </p>
            <p className="mt-1 text-xs text-stone-600">
              หลังหักต้นทุน, GP และค่าใช้จ่าย →
            </p>
          </Link>

          <Link
            href="/inventory"
            className="group rounded-2xl border border-[#EAE2C8] bg-white p-5 shadow-2xs transition hover:border-[#0055FF]/50 hover:shadow-sm"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-stone-500">
                มูลค่าสต็อกคงเหลือ
              </p>
              <Boxes className="h-4 w-4 text-[#0055FF]" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-[#0055FF] tabular-nums">
              {formatBaht(inventoryValuation)}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              วัตถุดิบ + บรรจุภัณฑ์ (FIFO) →
            </p>
          </Link>

          <Link
            href="/inventory"
            className={`group rounded-2xl border p-5 shadow-2xs transition hover:shadow-sm ${
              totalAlerts > 0
                ? "border-[#FED74F] bg-[#FFF8DB] hover:border-[#E5B820]"
                : "border-[#EAE2C8] bg-white hover:border-[#0055FF]/40"
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-stone-600">
                แจ้งเตือนสต็อก
              </p>
              <AlertTriangle
                className={`h-4 w-4 ${
                  totalAlerts > 0 ? "text-amber-600" : "text-stone-400"
                }`}
              />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-[#0C1A36] tabular-nums">
              {totalAlerts} รายการ
            </p>
            <p className="mt-1 text-xs text-stone-600">
              สต็อกต่ำ {lowStockAlerts.length} • ใกล้หมดอายุ{" "}
              {expiringAlerts.length}
            </p>
          </Link>
        </div>

        {/* Actionable Alerts */}
        {totalAlerts > 0 && (
          <div className="rounded-2xl border border-[#FED74F] bg-[#FFF8DB]/80 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#0C1A36]">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                รายการที่ควรตรวจสอบ
              </div>
              <Link
                href="/inventory"
                className="text-xs font-bold text-[#0055FF] hover:underline"
              >
                จัดการสต็อก →
              </Link>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {lowStockAlerts.length > 0 && (
                <div className="rounded-xl bg-white p-3.5 text-xs border border-[#EAE2C8]">
                  <p className="font-bold text-[#0C1A36]">
                    สต็อกต่ำกว่าขั้นต่ำ (ควรสั่งซื้อเพิ่ม)
                  </p>
                  <ul className="mt-2 space-y-1.5 text-stone-600">
                    {lowStockAlerts.map((a, i) => (
                      <li key={i} className="flex justify-between gap-2">
                        <span className="truncate">{a.name}</span>
                        <span className="shrink-0 font-bold text-amber-700 tabular-nums">
                          เหลือ {a.remaining} / ขั้นต่ำ {a.min}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {expiringAlerts.length > 0 && (
                <div className="rounded-xl bg-white p-3.5 text-xs border border-[#EAE2C8]">
                  <p className="font-bold text-[#0C1A36]">
                    ล็อตใกล้หมดอายุ (≤ 3 วัน)
                  </p>
                  <ul className="mt-2 space-y-1.5 text-stone-600">
                    {expiringAlerts.map((e, i) => (
                      <li key={i} className="flex justify-between gap-2">
                        <span className="font-mono truncate">{e.lotCode}</span>
                        <span className="shrink-0 font-bold text-red-600">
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

        {/* Quick Navigation Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: "/sales",
              title: "ขายสินค้า & กระแสเงินสด",
              desc: "บันทึกขาย ดูยอดเงินสด/โอน และปิดยอดวัน",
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
              desc: "ดูราคาแนะนำหน้าร้าน/GP และกำไรต่อขวด",
              icon: Calculator,
            },
            {
              href: "/reports",
              title: "งบกำไรขาดทุน (P&L)",
              desc: "ดูจุดคุ้มทุน รายได้-รายจ่าย และ Export CSV",
              icon: FileSpreadsheet,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className="group rounded-2xl border border-[#EAE2C8] bg-white p-5 shadow-2xs transition hover:border-[#0055FF]/50 hover:shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#0055FF] transition group-hover:bg-[#0055FF] group-hover:text-white">
                    <Icon className="h-5 w-5" />
                  </div>
                  <ArrowRight className="h-4 w-4 text-stone-400 transition group-hover:translate-x-0.5 group-hover:text-[#0055FF]" />
                </div>
                <h2 className="mt-3.5 text-sm font-bold text-[#0C1A36]">
                  {card.title}
                </h2>
                <p className="mt-1 text-xs text-stone-500 leading-relaxed">{card.desc}</p>
              </Link>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
