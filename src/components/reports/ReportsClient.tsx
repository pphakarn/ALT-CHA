"use client";

import { useMemo, useState } from "react";
import {
  Check,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  Loader2,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  formatBaht,
  formatNumber,
  getBangkokFirstOfMonthStr,
  getBangkokTodayStr,
  toBangkokDateStr,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type {
  AppSettings,
  Equipment,
  Expense,
  InventoryLot,
  Menu,
  Sale,
  SaleChannel,
  SaleFee,
  SaleItem,
  Shop,
  WasteRecord,
} from "@/types/database";

interface ReportsClientProps {
  shop: Shop;
  settings: AppSettings;
  sales: Sale[];
  saleItems: SaleItem[];
  saleFees: SaleFee[];
  expenses: Expense[];
  wasteRecords: WasteRecord[];
  equipment: Equipment[];
  activeLots: InventoryLot[];
  menus: Menu[];
}

const CHANNEL_LABELS: Record<SaleChannel, string> = {
  storefront: "หน้าร้าน",
  grab: "GrabFood",
  lineman: "LINE MAN",
  shopeefood: "ShopeeFood",
  robinhood: "Robinhood",
  other_delivery: "Delivery อื่นๆ",
};

function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsv(headers: string[], rows: (string | number)[][]): string {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? "");
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ];
  // UTF-8 BOM for Thai Excel compatibility
  return "\uFEFF" + lines.join("\n");
}

export function ReportsClient({
  shop,
  settings,
  sales,
  saleItems,
  saleFees,
  expenses,
  wasteRecords,
  equipment,
  activeLots,
  menus,
}: ReportsClientProps) {
  const firstOfMonth = getBangkokFirstOfMonthStr();
  const todayStr = getBangkokTodayStr();

  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(todayStr);
  const [backingUp, setBackingUp] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  const menusMap = useMemo(
    () => new Map(menus.map((m) => [m.id, m])),
    [menus]
  );

  // Filter by selected date range (Asia/Bangkok)
  const filteredSales = useMemo(
    () =>
      sales.filter((s) => {
        const d = toBangkokDateStr(s.sold_at);
        return (!startDate || d >= startDate) && (!endDate || d <= endDate);
      }),
    [sales, startDate, endDate]
  );

  const filteredSaleIds = useMemo(
    () => new Set(filteredSales.map((s) => s.id)),
    [filteredSales]
  );

  const filteredSaleItems = useMemo(
    () => saleItems.filter((it) => filteredSaleIds.has(it.sale_id)),
    [saleItems, filteredSaleIds]
  );

  const filteredFees = useMemo(
    () => saleFees.filter((f) => filteredSaleIds.has(f.sale_id)),
    [saleFees, filteredSaleIds]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        const d = toBangkokDateStr(e.expense_date);
        return (!startDate || d >= startDate) && (!endDate || d <= endDate);
      }),
    [expenses, startDate, endDate]
  );

  const filteredWaste = useMemo(
    () =>
      wasteRecords.filter((w) => {
        const d = toBangkokDateStr(w.recorded_at);
        return (!startDate || d >= startDate) && (!endDate || d <= endDate);
      }),
    [wasteRecords, startDate, endDate]
  );

  const monthlyDepreciation = useMemo(
    () =>
      equipment.reduce((sum, eq) => sum + Number(eq.monthly_depreciation), 0),
    [equipment]
  );

  const inventoryValuation = useMemo(
    () =>
      activeLots.reduce(
        (sum, l) => sum + Number(l.remaining_quantity) * Number(l.unit_cost),
        0
      ),
    [activeLots]
  );

  // P&L Computation
  const pnl = useMemo(() => {
    const grossSales = filteredSales.reduce(
      (sum, s) => sum + Number(s.subtotal),
      0
    );
    const totalDiscounts = filteredSales.reduce(
      (sum, s) => sum + Number(s.discount_amount),
      0
    );
    const netRevenue = filteredSales.reduce(
      (sum, s) => sum + Number(s.net_sales),
      0
    );
    const totalCogs = filteredSaleItems.reduce(
      (sum, it) => sum + Number(it.total_cost),
      0
    );
    const totalBottlesSold = filteredSaleItems.reduce(
      (sum, it) => sum + Number(it.quantity),
      0
    );
    const totalPlatformFees = filteredFees.reduce(
      (sum, f) => sum + Number(f.amount),
      0
    );
    const grossProfit = netRevenue - totalCogs - totalPlatformFees;

    const totalExpenses = filteredExpenses.reduce(
      (sum, e) => sum + Number(e.amount),
      0
    );
    const fixedExpenses = filteredExpenses
      .filter((e) => e.is_fixed_cost)
      .reduce((sum, e) => sum + Number(e.amount), 0);

    const totalWasteCost = filteredWaste.reduce(
      (sum, w) => sum + Number(w.total_cost),
      0
    );

    // Prorate depreciation by selected days (approx month = 30 days)
    const daySpan =
      startDate && endDate
        ? Math.max(
            1,
            Math.round(
              (new Date(endDate).getTime() - new Date(startDate).getTime()) /
                (1000 * 60 * 60 * 24)
            ) + 1
          )
        : 30;
    const periodDepreciation = (monthlyDepreciation / 30) * daySpan;

    const netProfit =
      grossProfit - totalExpenses - totalWasteCost - periodDepreciation;
    const netMarginPct = netRevenue > 0 ? (netProfit / netRevenue) * 100 : 0;

    // Break-even estimation
    const totalFixedForBreakEven = fixedExpenses + monthlyDepreciation;
    const avgContributionPerBottle =
      totalBottlesSold > 0 ? grossProfit / totalBottlesSold : 0;
    const breakEvenBottles =
      totalFixedForBreakEven > 0 && avgContributionPerBottle > 0
        ? Math.ceil(totalFixedForBreakEven / avgContributionPerBottle)
        : null;
    const breakEvenProgressPct =
      breakEvenBottles && breakEvenBottles > 0
        ? Math.min(100, (totalBottlesSold / breakEvenBottles) * 100)
        : 0;

    return {
      grossSales,
      totalDiscounts,
      netRevenue,
      totalCogs,
      totalBottlesSold,
      totalPlatformFees,
      grossProfit,
      totalExpenses,
      fixedExpenses,
      totalWasteCost,
      periodDepreciation,
      netProfit,
      netMarginPct,
      totalFixedForBreakEven,
      avgContributionPerBottle,
      breakEvenBottles,
      breakEvenProgressPct,
    };
  }, [
    filteredSales,
    filteredSaleItems,
    filteredFees,
    filteredExpenses,
    filteredWaste,
    monthlyDepreciation,
    startDate,
    endDate,
  ]);

  // Breakdown by channel
  const channelSummary = useMemo(() => {
    const map = new Map<
      SaleChannel,
      { orders: number; netSales: number; gp: number }
    >();
    const feeBySale = new Map<string, number>();
    for (const f of filteredFees) {
      feeBySale.set(f.sale_id, (feeBySale.get(f.sale_id) ?? 0) + Number(f.amount));
    }

    for (const s of filteredSales) {
      const curr = map.get(s.channel) ?? { orders: 0, netSales: 0, gp: 0 };
      curr.orders += 1;
      curr.netSales += Number(s.net_sales);
      curr.gp += feeBySale.get(s.id) ?? 0;
      map.set(s.channel, curr);
    }

    return Array.from(map.entries()).sort((a, b) => b[1].netSales - a[1].netSales);
  }, [filteredSales, filteredFees]);

  // Top menus
  const topMenus = useMemo(() => {
    const map = new Map<
      string,
      { name: string; qty: number; revenue: number; cogs: number }
    >();
    for (const it of filteredSaleItems) {
      const curr = map.get(it.menu_id) ?? {
        name: menusMap.get(it.menu_id)?.name ?? "เมนู",
        qty: 0,
        revenue: 0,
        cogs: 0,
      };
      curr.qty += Number(it.quantity);
      curr.revenue += Number(it.line_total);
      curr.cogs += Number(it.total_cost);
      map.set(it.menu_id, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [filteredSaleItems, menusMap]);

  function handleExportPnlCsv() {
    const csv = toCsv(
      ["รายการ", "จำนวนเงิน (บาท)"],
      [
        ["ช่วงวันที่", `${startDate || "เริ่มต้น"} ถึง ${endDate || "ปัจจุบัน"}`],
        ["รายได้จากการขายรวม (Gross Sales)", pnl.grossSales.toFixed(2)],
        ["หัก ส่วนลด", (-pnl.totalDiscounts).toFixed(2)],
        ["ยอดขายสุทธิ (Net Revenue)", pnl.netRevenue.toFixed(2)],
        ["หัก ต้นทุนขาย (COGS)", (-pnl.totalCogs).toFixed(2)],
        ["หัก ค่าธรรมเนียม/GP แพลตฟอร์ม", (-pnl.totalPlatformFees).toFixed(2)],
        ["กำไรขั้นต้นหลังหัก GP (Gross Profit)", pnl.grossProfit.toFixed(2)],
        ["หัก ค่าใช้จ่ายดำเนินงาน (Expenses)", (-pnl.totalExpenses).toFixed(2)],
        ["หัก มูลค่าของเสีย (Waste)", (-pnl.totalWasteCost).toFixed(2)],
        ["หัก ค่าเสื่อมอุปกรณ์เฉลี่ย", (-pnl.periodDepreciation).toFixed(2)],
        ["กำไร/ขาดทุนสุทธิ (Net Profit)", pnl.netProfit.toFixed(2)],
        ["มูลค่าสต็อกคงเหลือปัจจุบัน (Inventory Valuation)", inventoryValuation.toFixed(2)],
      ]
    );
    downloadFile(
      csv,
      `alt-cha-pnl-${startDate || "all"}-to-${endDate || "now"}.csv`,
      "text/csv;charset=utf-8;"
    );
  }

  function handleExportSalesCsv() {
    const csv = toCsv(
      ["วันที่", "เลขออเดอร์", "ช่องทาง", "ยอดรวม", "ส่วนลด", "ยอดขายสุทธิ", "หมายเหตุ"],
      filteredSales.map((s) => [
        s.sold_at.slice(0, 10),
        s.order_number,
        CHANNEL_LABELS[s.channel],
        Number(s.subtotal).toFixed(2),
        Number(s.discount_amount).toFixed(2),
        Number(s.net_sales).toFixed(2),
        s.note ?? "",
      ])
    );
    downloadFile(
      csv,
      `alt-cha-sales-${startDate || "all"}-to-${endDate || "now"}.csv`,
      "text/csv;charset=utf-8;"
    );
  }

  async function handleFullBackupJson() {
    setBackingUp(true);
    setBackupMsg(null);
    try {
      const supabase = createClient();
      const [
        ingRes,
        pkgRes,
        eqRes,
        supRes,
        purRes,
        lotsRes,
        menusRes,
        recRes,
        salesRes,
        expRes,
      ] = await Promise.all([
        supabase.from("ingredients").select("*").eq("shop_id", shop.id),
        supabase.from("packaging_items").select("*").eq("shop_id", shop.id),
        supabase.from("equipment").select("*").eq("shop_id", shop.id),
        supabase.from("suppliers").select("*").eq("shop_id", shop.id),
        supabase.from("purchases").select("*").eq("shop_id", shop.id),
        supabase.from("inventory_lots").select("*").eq("shop_id", shop.id),
        supabase.from("menus").select("*").eq("shop_id", shop.id),
        supabase.from("recipes").select("*").eq("shop_id", shop.id),
        supabase.from("sales").select("*").eq("shop_id", shop.id),
        supabase.from("expenses").select("*").eq("shop_id", shop.id),
      ]);

      const backupPayload = {
        exported_at: new Date().toISOString(),
        shop,
        settings,
        ingredients: ingRes.data ?? [],
        packaging_items: pkgRes.data ?? [],
        equipment: eqRes.data ?? [],
        suppliers: supRes.data ?? [],
        purchases: purRes.data ?? [],
        inventory_lots: lotsRes.data ?? [],
        menus: menusRes.data ?? [],
        recipes: recRes.data ?? [],
        sales: salesRes.data ?? [],
        expenses: expRes.data ?? [],
      };

      downloadFile(
        JSON.stringify(backupPayload, null, 2),
        `alt-cha-backup-${todayStr}.json`,
        "application/json;charset=utf-8;"
      );

      await supabase.from("backup_logs").insert({
        shop_id: shop.id,
        backup_type: "manual_json_export",
        status: "completed",
        note: `Exported backup JSON (${todayStr})`,
      });

      setBackupMsg("ดาวน์โหลดไฟล์สำรองข้อมูล (.json) และบันทึกประวัติสำรองข้อมูลแล้ว");
    } finally {
      setBackingUp(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            รายงาน &amp; งบกำไร-ขาดทุน (P&amp;L &amp; Break-Even)
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            แยก Revenue, COGS, ค่าใช้จ่าย, ของเสีย และมูลค่าสต็อกออกจากกันชัดเจน พร้อม Export CSV และ Backup JSON
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
          />
          <span className="text-xs text-stone-500">ถึง</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
          />
          <button
            type="button"
            onClick={() => {
              setStartDate("");
              setEndDate("");
            }}
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
          >
            ทั้งหมด
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">
            ยอดขายสุทธิ (Revenue)
          </p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {formatBaht(pnl.netRevenue)}
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            {filteredSales.length} ออเดอร์ • {pnl.totalBottlesSold} ขวด
          </p>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">
            ต้นทุนขาย (COGS) + GP
          </p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {formatBaht(pnl.totalCogs + pnl.totalPlatformFees)}
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            COGS {formatBaht(pnl.totalCogs)} • GP {formatBaht(pnl.totalPlatformFees)}
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            pnl.netProfit >= 0
              ? "border-emerald-200 bg-emerald-50/70"
              : "border-red-200 bg-red-50/70"
          }`}
        >
          <p className="text-xs font-semibold text-stone-700">
            กำไร / ขาดทุนสุทธิ (Net Profit)
          </p>
          <p
            className={`mt-1 text-2xl font-bold ${
              pnl.netProfit >= 0 ? "text-emerald-900" : "text-red-700"
            }`}
          >
            {pnl.netProfit >= 0 ? "+" : ""}
            {formatBaht(pnl.netProfit)}
          </p>
          <p className="mt-0.5 text-xs text-stone-600">
            Net Margin: {formatNumber(pnl.netMarginPct, 1)}%
          </p>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">
            มูลค่าสต็อกคงเหลือ (แยกจาก COGS)
          </p>
          <p className="mt-1 text-2xl font-bold text-sky-900">
            {formatBaht(inventoryValuation)}
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            {activeLots.length} ล็อตคงเหลือ
          </p>
        </div>
      </div>

      {/* P&L Statement + Break-even */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-stone-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-semibold text-stone-900">
                งบกำไร-ขาดทุน (Profit &amp; Loss Statement)
              </h2>
            </div>
            <button
              type="button"
              onClick={handleExportPnlCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
            >
              <Download className="h-3.5 w-3.5" />
              Export P&amp;L (CSV)
            </button>
          </div>

          <div className="mt-4 divide-y divide-stone-100 text-sm">
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">รายได้จากการขายรวม (Gross Sales)</span>
              <span className="font-medium text-stone-900">
                {formatBaht(pnl.grossSales)}
              </span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">หัก ส่วนลดการขาย</span>
              <span className="text-red-600">
                -{formatBaht(pnl.totalDiscounts)}
              </span>
            </div>
            <div className="flex justify-between bg-stone-50 px-2 py-2.5 font-semibold">
              <span className="text-stone-900">ยอดขายสุทธิ (Net Revenue)</span>
              <span className="text-stone-900">{formatBaht(pnl.netRevenue)}</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">
                หัก ต้นทุนขาย (COGS จาก Cost Snapshot)
              </span>
              <span className="text-red-600">-{formatBaht(pnl.totalCogs)}</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">
                หัก ค่าธรรมเนียม / GP แพลตฟอร์ม Delivery
              </span>
              <span className="text-red-600">
                -{formatBaht(pnl.totalPlatformFees)}
              </span>
            </div>
            <div className="flex justify-between bg-stone-50 px-2 py-2.5 font-semibold">
              <span className="text-stone-900">
                กำไรขั้นต้นหลังหัก GP (Gross Profit)
              </span>
              <span className="text-emerald-800">
                {formatBaht(pnl.grossProfit)}
              </span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">
                หัก ค่าใช้จ่ายดำเนินงาน (Operating Expenses)
              </span>
              <span className="text-red-600">
                -{formatBaht(pnl.totalExpenses)}
              </span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">
                หัก มูลค่าของเสีย / หมดอายุ (Waste)
              </span>
              <span className="text-red-600">
                -{formatBaht(pnl.totalWasteCost)}
              </span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-stone-600">
                หัก ค่าเสื่อมราคาอุปกรณ์เฉลี่ยตามช่วงเวลา
              </span>
              <span className="text-red-600">
                -{formatBaht(pnl.periodDepreciation)}
              </span>
            </div>
            <div className="flex justify-between bg-emerald-50/70 px-2 py-3 text-base font-bold">
              <span className="text-stone-900">กำไร / ขาดทุนสุทธิ (Net Profit)</span>
              <span
                className={
                  pnl.netProfit >= 0 ? "text-emerald-800" : "text-red-700"
                }
              >
                {pnl.netProfit >= 0 ? "+" : ""}
                {formatBaht(pnl.netProfit)}
              </span>
            </div>
          </div>
        </div>

        {/* Break-even + Export / Backup */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <div className="flex items-center gap-2">
              <Target className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-semibold text-stone-900">
                จุดคุ้มทุน (Break-Even Point)
              </h2>
            </div>

            <div className="mt-4 space-y-2 text-xs text-stone-600">
              <div className="flex justify-between">
                <span>ค่าใช้จ่ายคงที่ + ค่าเสื่อมอุปกรณ์/เดือน</span>
                <span className="font-semibold text-stone-900">
                  {formatBaht(pnl.totalFixedForBreakEven)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>กำไรขั้นต้นเฉลี่ยต่อขวด (หลังหัก GP)</span>
                <span className="font-semibold text-emerald-800">
                  {formatBaht(pnl.avgContributionPerBottle)} / ขวด
                </span>
              </div>
            </div>

            {pnl.breakEvenBottles !== null ? (
              <div className="mt-4 rounded-lg bg-stone-50 p-4">
                <p className="text-xs text-stone-500">ต้องขายให้ได้เพื่อคุ้มทุน</p>
                <p className="mt-1 text-2xl font-bold text-stone-900">
                  {formatNumber(pnl.breakEvenBottles, 0)} ขวด{" "}
                  <span className="text-sm font-normal text-stone-500">
                    (~{Math.ceil(pnl.breakEvenBottles / 30)} ขวด/วัน)
                  </span>
                </p>

                <div className="mt-3">
                  <div className="flex justify-between text-xs text-stone-600">
                    <span>ขายได้แล้ว {pnl.totalBottlesSold} ขวด</span>
                    <span>{formatNumber(pnl.breakEvenProgressPct, 0)}%</span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-stone-200">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${pnl.breakEvenProgressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-lg bg-stone-50 p-4 text-xs text-stone-500">
                บันทึกยอดขายและค่าใช้จ่ายคงที่ (หรืออุปกรณ์) เพื่อให้ระบบคำนวณจำนวนขวดจุดคุ้มทุนอัตโนมัติ
              </p>
            )}
          </div>

          {/* Export & Backup Box */}
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              ส่งออกข้อมูล &amp; สำรองข้อมูล (Export &amp; Backup)
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              ไฟล์ CSV รองรับภาษาไทยใน Excel ส่วนไฟล์ JSON ใช้สำรองข้อมูลทั้งร้านเก็บไว้ในเครื่อง
            </p>

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleExportSalesCsv}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                <Download className="h-4 w-4" />
                Export รายการขายตามช่วงวันที่ (CSV)
              </button>

              <button
                type="button"
                onClick={handleFullBackupJson}
                disabled={backingUp}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
              >
                {backingUp ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <DatabaseBackup className="h-4 w-4" />
                )}
                สำรองข้อมูลร้านทั้งหมด (Backup JSON)
              </button>
            </div>

            {backupMsg && (
              <p className="mt-2.5 flex items-center gap-1 text-xs text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                {backupMsg}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Sales by Channel & Top Menus */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <h2 className="text-base font-semibold text-stone-900">
              ยอดขายแยกตามช่องทาง
            </h2>
          </div>
          <div className="mt-4 overflow-x-auto">
            {channelSummary.length === 0 ? (
              <p className="py-6 text-center text-xs text-stone-500">
                ยังไม่มียอดขายในช่วงวันที่เลือก
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs text-stone-500">
                    <th className="pb-2 pr-3">ช่องทาง</th>
                    <th className="pb-2 pr-3 text-right">ออเดอร์</th>
                    <th className="pb-2 pr-3 text-right">ยอดขาย</th>
                    <th className="pb-2 text-right">ค่า GP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {channelSummary.map(([ch, stats]) => (
                    <tr key={ch}>
                      <td className="py-2.5 pr-3 font-medium text-stone-900">
                        {CHANNEL_LABELS[ch]}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-xs text-stone-600">
                        {stats.orders}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-stone-900">
                        {formatBaht(stats.netSales)}
                      </td>
                      <td className="py-2.5 text-right text-xs text-red-600">
                        {stats.gp > 0 ? `-${formatBaht(stats.gp)}` : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-semibold text-stone-900">
            เมนูขายดี &amp; กำไรขั้นต้นแยกเมนู
          </h2>
          <div className="mt-4 overflow-x-auto">
            {topMenus.length === 0 ? (
              <p className="py-6 text-center text-xs text-stone-500">
                ยังไม่มียอดขายในช่วงวันที่เลือก
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs text-stone-500">
                    <th className="pb-2 pr-3">เมนู</th>
                    <th className="pb-2 pr-3 text-right">จำนวน</th>
                    <th className="pb-2 pr-3 text-right">ยอดขาย</th>
                    <th className="pb-2 text-right">กำไรขั้นต้น</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {topMenus.map((m, idx) => {
                    const gp = m.revenue - m.cogs;
                    return (
                      <tr key={idx}>
                        <td className="py-2.5 pr-3 font-medium text-stone-900">
                          {m.name}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-xs text-stone-600">
                          {m.qty} ขวด
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-stone-900">
                          {formatBaht(m.revenue)}
                        </td>
                        <td
                          className={`py-2.5 text-right font-semibold ${
                            gp >= 0 ? "text-emerald-700" : "text-red-600"
                          }`}
                        >
                          {formatBaht(gp)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
