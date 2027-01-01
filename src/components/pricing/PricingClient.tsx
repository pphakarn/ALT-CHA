"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calculator,
  Check,
  Info,
  Loader2,
  Save,
  Sparkles,
} from "lucide-react";
import { formatBaht, formatNumber } from "@/lib/format";
import { calculateChannelPricing } from "@/lib/pricing-engine";
import { createClient } from "@/lib/supabase/client";
import type { AppSettings, CostSnapshot, Menu } from "@/types/database";

interface PricingClientProps {
  settings: AppSettings;
  initialMenus: Menu[];
  snapshots: CostSnapshot[];
}

const GP_PRESETS = [
  { label: "Grab / LINE MAN (32.1%)", value: "32.1" },
  { label: "ShopeeFood (30%)", value: "30" },
  { label: "Robinhood (25%)", value: "25" },
  { label: "ไม่เสีย GP (0%)", value: "0" },
];

export function PricingClient({
  settings,
  initialMenus,
  snapshots,
}: PricingClientProps) {
  const router = useRouter();
  const [menus, setMenus] = useState<Menu[]>(initialMenus);
  const [catFilter, setCatFilter] = useState<"all" | "drink" | "topping">("all");

  const filteredMenus = useMemo(() => {
    if (catFilter === "topping") return menus.filter((m) => m.category === "topping");
    if (catFilter === "drink") return menus.filter((m) => m.category !== "topping");
    return menus;
  }, [menus, catFilter]);

  const drinkCount = useMemo(
    () => menus.filter((m) => m.category !== "topping").length,
    [menus]
  );
  const toppingCount = useMemo(
    () => menus.filter((m) => m.category === "topping").length,
    [menus]
  );

  const latestSnapshotByMenu = useMemo(() => {
    const map = new Map<string, CostSnapshot>();
    for (const snap of snapshots) {
      if (!map.has(snap.menu_id)) {
        map.set(snap.menu_id, snap);
      }
    }
    return map;
  }, [snapshots]);

  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>(
    initialMenus[0] ? [initialMenus[0].id] : []
  );

  const selectedMenus = useMemo(
    () => menus.filter((m) => selectedMenuIds.includes(m.id)),
    [menus, selectedMenuIds]
  );

  const singleMenu = selectedMenus.length === 1 ? selectedMenus[0] : null;
  const singleSnap = singleMenu
    ? latestSnapshotByMenu.get(singleMenu.id) ?? null
    : null;

  const [storefrontPrice, setStorefrontPrice] = useState<string>(
    initialMenus[0]?.storefront_price !== null &&
      initialMenus[0]?.storefront_price !== undefined
      ? String(initialMenus[0].storefront_price)
      : ""
  );
  const [deliveryPrice, setDeliveryPrice] = useState<string>(
    initialMenus[0]?.delivery_price !== null &&
      initialMenus[0]?.delivery_price !== undefined
      ? String(initialMenus[0].delivery_price)
      : ""
  );
  const [gpPct, setGpPct] = useState<string>(
    String(settings.default_delivery_gp_pct)
  );
  const [paymentFeePct, setPaymentFeePct] = useState<string>(
    String(settings.default_payment_fee_pct)
  );
  const [extraDeliveryPkg, setExtraDeliveryPkg] = useState<string>("0");
  const [shopDiscountBaht, setShopDiscountBaht] = useState<string>("0");
  const [targetMarginPct, setTargetMarginPct] = useState<string>(
    String(settings.target_profit_margin_pct)
  );
  const [hiddenCostPct, setHiddenCostPct] = useState<string>(
    String(settings.default_waste_buffer_pct ?? 20)
  );

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  function toggleMenuSelection(id: string) {
    setSaveMsg(null);
    setSaveErr(null);
    setSelectedMenuIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 1) {
        const m = menus.find((x) => x.id === next[0]);
        setStorefrontPrice(
          m?.storefront_price !== null && m?.storefront_price !== undefined
            ? String(m.storefront_price)
            : ""
        );
        setDeliveryPrice(
          m?.delivery_price !== null && m?.delivery_price !== undefined
            ? String(m.delivery_price)
            : ""
        );
      }
      return next;
    });
  }

  function selectAllMenus() {
    setSaveMsg(null);
    setSaveErr(null);
    setSelectedMenuIds(menus.map((m) => m.id));
  }

  function selectSingleMenu(id: string) {
    setSaveMsg(null);
    setSaveErr(null);
    setSelectedMenuIds([id]);
    const m = menus.find((x) => x.id === id);
    setStorefrontPrice(
      m?.storefront_price !== null && m?.storefront_price !== undefined
        ? String(m.storefront_price)
        : ""
    );
    setDeliveryPrice(
      m?.delivery_price !== null && m?.delivery_price !== undefined
        ? String(m.delivery_price)
        : ""
    );
  }

  // Per-menu pricing calculations for all selected menus
  const selectedResults = useMemo(() => {
    return selectedMenus.map((m) => {
      const snap = latestSnapshotByMenu.get(m.id) ?? null;
      const unitCost = Number(snap?.total_unit_cost ?? 0);
      const ingAndPkgCost =
        Number(snap?.ingredient_cost ?? 0) +
        Number(snap?.packaging_cost ?? 0);

      const calc = calculateChannelPricing({
        unitCost,
        hiddenCostPct: Number(hiddenCostPct) || 0,
        extraPackagingCost: Number(extraDeliveryPkg) || 0,
        storefrontPrice: Number(storefrontPrice) || 0,
        deliveryPrice: Number(deliveryPrice) || 0,
        gpPct: Number(gpPct) || 0,
        paymentFeePct: Number(paymentFeePct) || 0,
        shopDiscountBaht: Number(shopDiscountBaht) || 0,
        targetProfitMarginPct: Number(targetMarginPct) || 40,
        targetFoodCostPct: Number(settings.target_food_cost_pct) || 35,
        ingredientAndPackagingCost: ingAndPkgCost,
      });

      return { menu: m, snap, unitCost, calc };
    });
  }, [
    selectedMenus,
    latestSnapshotByMenu,
    hiddenCostPct,
    extraDeliveryPkg,
    storefrontPrice,
    deliveryPrice,
    gpPct,
    paymentFeePct,
    shopDiscountBaht,
    targetMarginPct,
    settings.target_food_cost_pct,
  ]);

  // Aggregate summary across selected menus (safe recommended price = highest among selected)
  const aggregate = useMemo(() => {
    if (selectedResults.length === 0) {
      return {
        avgUnitCost: 0,
        minUnitCost: 0,
        maxUnitCost: 0,
        avgTotalCost: 0,
        safeRecStore: 0,
        safeRecDelivery: 0,
        avgStoreProfit: 0,
        avgDeliveryProfit: 0,
        anyDeliveryLoss: false,
      };
    }

    const costs = selectedResults.map((r) => r.unitCost);
    const totalCosts = selectedResults.map((r) => r.calc.storefrontTotalCost);
    const avgUnitCost = costs.reduce((a, b) => a + b, 0) / costs.length;
    const avgTotalCost =
      totalCosts.reduce((a, b) => a + b, 0) / totalCosts.length;
    const safeRecStore = Math.max(
      ...selectedResults.map((r) => r.calc.recommendedStorefrontPrice)
    );
    const safeRecDelivery = Math.max(
      ...selectedResults.map((r) => r.calc.recommendedDeliveryPrice)
    );
    const avgStoreProfit =
      selectedResults.reduce((s, r) => s + r.calc.storefrontProfit, 0) /
      selectedResults.length;
    const avgDeliveryProfit =
      selectedResults.reduce((s, r) => s + r.calc.deliveryProfit, 0) /
      selectedResults.length;
    const anyDeliveryLoss = selectedResults.some(
      (r) => r.calc.deliveryProfit < 0
    );

    return {
      avgUnitCost,
      minUnitCost: Math.min(...costs),
      maxUnitCost: Math.max(...costs),
      avgTotalCost,
      safeRecStore,
      safeRecDelivery,
      avgStoreProfit,
      avgDeliveryProfit,
      anyDeliveryLoss,
    };
  }, [selectedResults]);

  const primaryResult = selectedResults[0]?.calc ?? null;

  async function handleSavePrices() {
    if (selectedResults.length === 0) return;
    setSaving(true);
    setSaveMsg(null);
    setSaveErr(null);

    const hasCustomStore = storefrontPrice.trim() !== "";
    const hasCustomDelivery = deliveryPrice.trim() !== "";

    try {
      const supabase = createClient();

      if (hasCustomStore && hasCustomDelivery) {
        const nextStore = Number(storefrontPrice);
        const nextDelivery = Number(deliveryPrice);
        const ids = selectedResults.map((r) => r.menu.id);

        const { error } = await supabase
          .from("menus")
          .update({
            storefront_price: nextStore,
            delivery_price: nextDelivery,
          })
          .in("id", ids);

        if (error) {
          setSaveErr(error.message);
          return;
        }

        setMenus((prev) =>
          prev.map((m) =>
            ids.includes(m.id)
              ? {
                  ...m,
                  storefront_price: nextStore,
                  delivery_price: nextDelivery,
                }
              : m
          )
        );
        setSaveMsg(
          `บันทึกราคาขายให้ ${ids.length} เมนู (หน้าร้าน ${formatBaht(nextStore, 0)} / Delivery ${formatBaht(nextDelivery, 0)}) เรียบร้อยแล้ว`
        );
      } else {
        // Save per-menu (using custom input if provided, else each menu's recommended price)
        const updates = selectedResults.map((r) => ({
          id: r.menu.id,
          storefront_price: hasCustomStore
            ? Number(storefrontPrice)
            : r.calc.recommendedStorefrontPrice,
          delivery_price: hasCustomDelivery
            ? Number(deliveryPrice)
            : r.calc.recommendedDeliveryPrice,
        }));

        const responses = await Promise.all(
          updates.map((u) =>
            supabase
              .from("menus")
              .update({
                storefront_price: u.storefront_price,
                delivery_price: u.delivery_price,
              })
              .eq("id", u.id)
          )
        );

        const firstErr = responses.find((res) => res.error)?.error;
        if (firstErr) {
          setSaveErr(firstErr.message);
          return;
        }

        const updateMap = new Map(updates.map((u) => [u.id, u]));
        setMenus((prev) =>
          prev.map((m) => {
            const u = updateMap.get(m.id);
            return u
              ? {
                  ...m,
                  storefront_price: u.storefront_price,
                  delivery_price: u.delivery_price,
                }
              : m;
          })
        );
        setSaveMsg(
          `บันทึกราคาขายให้ครบทั้ง ${updates.length} เมนูที่เลือกเรียบร้อยแล้ว`
        );
      }

      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          ต้นทุนและราคาขาย (Pricing &amp; Margin Analyzer)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          เลือกวิเคราะห์ทีละเมนู หรือเลือกหลายเมนูพร้อมกันเพื่อเทียบกำไรและตั้งราคาขายหน้าร้าน / Delivery ในคลิกเดียว
        </p>
      </div>

      {menus.length === 0 ? (
        <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <span>
            ยังไม่มีเมนูในระบบ กรุณาสร้างเมนูและสูตรในหน้า เมนูและสูตร ก่อนวิเคราะห์ราคาขาย
          </span>
          <Link
            href="/recipes"
            className="shrink-0 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            ไปสร้างสูตรเมนู
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Controls */}
          <div className="space-y-5 rounded-xl border border-stone-200 bg-white p-6 lg:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calculator className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-semibold text-stone-900">
                  เลือกเมนูที่ต้องการวิเคราะห์ราคา ({selectedMenuIds.length}/
                  {menus.length})
                </h2>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={selectAllMenus}
                  className="rounded-md bg-emerald-50 px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  เลือกทั้งหมด
                </button>
                {selectedMenuIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedMenuIds([])}
                    className="rounded-md bg-stone-100 px-2 py-1 font-medium text-stone-600 hover:bg-stone-200"
                  >
                    ล้าง
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  { id: "all", label: `ทั้งหมด (${menus.length})` },
                  { id: "drink", label: `เครื่องดื่ม (${drinkCount})` },
                  { id: "topping", label: `ท็อปปิ้ง (${toppingCount})` },
                ] as const
              ).map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setCatFilter(tabItem.id)}
                  className={`rounded-full px-3 py-1 font-semibold transition ${
                    catFilter === tabItem.id
                      ? "bg-[#0055FF] text-white"
                      : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>

            {/* Multi-Select Menu Chips */}
            <div className="grid max-h-48 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredMenus.map((m) => {
                const snap = latestSnapshotByMenu.get(m.id);
                const checked = selectedMenuIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMenuSelection(m.id)}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                      checked
                        ? "border-emerald-600 bg-emerald-50/80 text-emerald-950 shadow-2xs"
                        : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-stone-300 bg-white"
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="truncate font-medium">{m.name}</span>
                      {m.category === "topping" && (
                        <span className="shrink-0 rounded bg-[#FED74F]/70 px-1.5 py-0.2 text-[10px] font-bold text-[#003EC2]">
                          ท็อปปิ้ง
                        </span>
                      )}
                    </span>
                    <span className="ml-2 shrink-0 font-semibold text-stone-600">
                      {formatBaht(Number(snap?.total_unit_cost ?? 0))}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Cost Summary Box */}
            {selectedResults.length === 1 && singleSnap && primaryResult && (
              <div className="rounded-lg bg-stone-50 p-3.5 text-xs">
                <div className="flex justify-between font-semibold text-stone-900">
                  <span>
                    ต้นทุนสูตรต่อขวด (สูตร v{singleSnap.recipe_version})
                  </span>
                  <span>{formatBaht(selectedResults[0].unitCost)}</span>
                </div>
                <p className="mt-1 text-stone-500">
                  วัตถุดิบ {formatBaht(Number(singleSnap.ingredient_cost))} +
                  บรรจุภัณฑ์ {formatBaht(Number(singleSnap.packaging_cost))} +
                  ค่าแรง {formatBaht(Number(singleSnap.direct_labor_cost))} +
                  Overhead {formatBaht(Number(singleSnap.overhead_cost))}
                </p>
                {Number(hiddenCostPct) > 0 && (
                  <div className="mt-2 flex justify-between border-t border-stone-200 pt-2 font-semibold text-emerald-800">
                    <span>
                      + ต้นทุนแฝง ({hiddenCostPct}% = +
                      {formatBaht(primaryResult.hiddenCostBaht)}) → ต้นทุนรวมสุทธิ
                    </span>
                    <span>{formatBaht(primaryResult.storefrontTotalCost)}</span>
                  </div>
                )}
              </div>
            )}

            {selectedResults.length > 1 && (
              <div className="rounded-lg bg-stone-50 p-3.5 text-xs">
                <div className="flex justify-between font-semibold text-stone-900">
                  <span>
                    สรุปต้นทุน {selectedResults.length} เมนูที่เลือก (เฉลี่ย)
                  </span>
                  <span>{formatBaht(aggregate.avgUnitCost)}</span>
                </div>
                <p className="mt-1 text-stone-500">
                  ช่วงต้นทุนสูตร: {formatBaht(aggregate.minUnitCost)} –{" "}
                  {formatBaht(aggregate.maxUnitCost)} / ขวด
                </p>
                {Number(hiddenCostPct) > 0 && (
                  <div className="mt-2 flex justify-between border-t border-stone-200 pt-2 font-semibold text-emerald-800">
                    <span>ต้นทุนรวมสุทธิเฉลี่ย (+ต้นทุนแฝง {hiddenCostPct}%)</span>
                    <span>{formatBaht(aggregate.avgTotalCost)}</span>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ต้นทุนแฝง / ค่าเผื่อ (% เช่น 20% หรือ 25%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={80}
                  step="1"
                  value={hiddenCostPct}
                  onChange={(e) => setHiddenCostPct(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
                <div className="mt-1.5 flex gap-1">
                  {["0", "15", "20", "25"].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setHiddenCostPct(pct)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        hiddenCostPct === pct
                          ? "bg-emerald-600 text-white"
                          : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  เป้ากำไรสุทธิ (Profit Margin %)
                </label>
                <input
                  type="number"
                  min={5}
                  max={90}
                  step="1"
                  value={targetMarginPct}
                  onChange={(e) => setTargetMarginPct(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ส่วนลดที่ร้านรับผิดชอบ (บาท/ขวด)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={shopDiscountBaht}
                  onChange={(e) => setShopDiscountBaht(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ค่า GP แพลตฟอร์ม Delivery (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step="0.1"
                  value={gpPct}
                  onChange={(e) => setGpPct(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  บรรจุภัณฑ์เสริมสำหรับ Delivery (บาท/ขวด)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={extraDeliveryPkg}
                  onChange={(e) => setExtraDeliveryPkg(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ค่าธรรมเนียมการชำระเงิน (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step="0.1"
                  value={paymentFeePct}
                  onChange={(e) => setPaymentFeePct(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {GP_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setGpPct(p.value)}
                  className={`rounded-full border px-2.5 py-1 text-xs transition ${
                    gpPct === p.value
                      ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-800"
                      : "border-stone-200 text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Price Inputs & Save */}
            <div className="grid gap-4 border-t border-stone-100 pt-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-800">
                  ราคาขายหน้าร้านที่จะตั้ง (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  placeholder={String(aggregate.safeRecStore)}
                  value={storefrontPrice}
                  onChange={(e) => setStorefrontPrice(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-base font-bold text-stone-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-800">
                  ราคาขาย Delivery ที่จะตั้ง (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  placeholder={String(aggregate.safeRecDelivery)}
                  value={deliveryPrice}
                  onChange={(e) => setDeliveryPrice(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-base font-bold text-stone-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSavePrices}
              disabled={saving || selectedResults.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {selectedResults.length > 1
                ? `บันทึกราคาขายให้ทุกเมนูที่เลือก (${selectedResults.length} เมนู)`
                : "บันทึกราคาขายลงเมนูนี้"}
            </button>

            {saveMsg && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                {saveMsg}
              </p>
            )}
            {saveErr && <p className="text-sm text-red-600">{saveErr}</p>}
          </div>

          {/* Right Results */}
          <div className="space-y-4 lg:col-span-6">
            {selectedResults.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 bg-white py-16 text-center text-sm text-stone-500">
                ติ๊กเลือกอย่างน้อย 1 เมนูทางด้านซ้าย เพื่อดูราคาแนะนำและผลกำไร
              </div>
            ) : (
              <>
                {/* Recommended Prices */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <Sparkles className="h-4 w-4" />
                    <h2 className="text-sm font-semibold">
                      {selectedResults.length > 1
                        ? `ราคาแนะนำที่คุ้มทุนทุกเมนูที่เลือก (${selectedResults.length} เมนู)`
                        : "ราคาแนะนำอัตโนมัติ (ปัดขึ้นทีละ 5 บาท)"}
                    </h2>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-white p-3.5 shadow-2xs">
                      <p className="text-[11px] font-medium text-stone-500">
                        แนะนำหน้าร้าน
                      </p>
                      <p className="mt-0.5 text-2xl font-bold text-emerald-800">
                        {formatBaht(aggregate.safeRecStore, 0)}
                      </p>
                      {selectedResults.length === 1 && primaryResult && (
                        <p className="mt-0.5 text-[11px] text-stone-500">
                          ตาม Margin:{" "}
                          {formatBaht(
                            primaryResult.recommendedStorefrontByMargin,
                            0
                          )}{" "}
                          • Food Cost:{" "}
                          {formatBaht(
                            primaryResult.recommendedStorefrontByFoodCost,
                            0
                          )}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setStorefrontPrice(String(aggregate.safeRecStore))
                        }
                        className="mt-2 w-full rounded bg-emerald-100 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-200"
                      >
                        ใช้ราคานี้
                      </button>
                    </div>

                    <div className="rounded-lg bg-white p-3.5 shadow-2xs">
                      <p className="text-[11px] font-medium text-stone-500">
                        แนะนำ Delivery (หลังบวก GP {gpPct}%)
                      </p>
                      <p className="mt-0.5 text-2xl font-bold text-amber-700">
                        {formatBaht(aggregate.safeRecDelivery, 0)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        รวมแพ็กเกจเสริม +
                        {formatBaht(Number(extraDeliveryPkg) || 0, 0)}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setDeliveryPrice(String(aggregate.safeRecDelivery))
                        }
                        className="mt-2 w-full rounded bg-amber-100 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-200"
                      >
                        ใช้ราคานี้
                      </button>
                    </div>
                  </div>
                </div>

                {/* Single Menu View vs Multi-Menu Comparison View */}
                {selectedResults.length === 1 && primaryResult ? (
                  <>
                    <div className="rounded-xl border border-stone-200 bg-white p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-stone-900">
                          ผลกำไรหน้าร้าน
                        </h3>
                        <span
                          className={`text-lg font-bold ${
                            primaryResult.storefrontProfit >= 0
                              ? "text-emerald-700"
                              : "text-red-600"
                          }`}
                        >
                          {primaryResult.storefrontProfit >= 0 ? "+" : ""}
                          {formatBaht(primaryResult.storefrontProfit)} / ขวด
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-3 text-center text-xs">
                        <div>
                          <p className="text-stone-500">Profit Margin</p>
                          <p className="mt-0.5 font-bold text-stone-900">
                            {formatNumber(
                              primaryResult.storefrontProfitMarginPct,
                              1
                            )}
                            %
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Markup</p>
                          <p className="mt-0.5 font-bold text-stone-900">
                            {formatNumber(primaryResult.storefrontMarkupPct, 1)}%
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Food Cost %</p>
                          <p className="mt-0.5 font-bold text-stone-900">
                            {formatNumber(
                              primaryResult.storefrontFoodCostPct,
                              1
                            )}
                            %
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-stone-200 bg-white p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-stone-900">
                          ผลกำไร Delivery (หลังหัก GP {gpPct}%)
                        </h3>
                        <span
                          className={`text-lg font-bold ${
                            primaryResult.deliveryProfit >= 0
                              ? "text-emerald-700"
                              : "text-red-600"
                          }`}
                        >
                          {primaryResult.deliveryProfit >= 0 ? "+" : ""}
                          {formatBaht(primaryResult.deliveryProfit)} / ขวด
                        </span>
                      </div>

                      <div className="mt-2 space-y-1 text-xs text-stone-600">
                        <div className="flex justify-between">
                          <span>โดนหักค่า GP ({gpPct}%)</span>
                          <span className="text-red-600">
                            -{formatBaht(primaryResult.deliveryGpFee)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>เงินโอนเข้ากระเป๋าจริง (Net Received)</span>
                          <span className="font-semibold text-stone-900">
                            {formatBaht(primaryResult.deliveryNetReceived)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>ต้นทุนรวม Delivery (รวมบรรจุภัณฑ์เสริม)</span>
                          <span>
                            {formatBaht(primaryResult.deliveryTotalCost)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-stone-50 p-3 text-center text-xs">
                        <div>
                          <p className="text-stone-500">
                            Delivery Profit Margin
                          </p>
                          <p className="mt-0.5 font-bold text-stone-900">
                            {formatNumber(
                              primaryResult.deliveryProfitMarginPct,
                              1
                            )}
                            %
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Delivery Markup</p>
                          <p className="mt-0.5 font-bold text-stone-900">
                            {formatNumber(primaryResult.deliveryMarkupPct, 1)}%
                          </p>
                        </div>
                      </div>

                      {primaryResult.deliveryProfit < 0 && (
                        <p className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-red-600">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          ราคานี้ขาดทุนหลังหัก GP ควรปรับขึ้นอย่างน้อย{" "}
                          {formatBaht(primaryResult.recommendedDeliveryPrice, 0)}
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  /* Multi-Menu Comparison Table */
                  <div className="rounded-xl border border-stone-200 bg-white p-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-stone-900">
                        เปรียบเทียบกำไร ({selectedResults.length} เมนูที่เลือก)
                      </h3>
                      <span className="text-xs text-stone-500">
                        เฉลี่ยหน้าร้าน{" "}
                        <strong className="text-emerald-700">
                          +{formatBaht(aggregate.avgStoreProfit)}
                        </strong>{" "}
                        • Delivery{" "}
                        <strong className="text-emerald-700">
                          +{formatBaht(aggregate.avgDeliveryProfit)}
                        </strong>
                      </span>
                    </div>

                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-stone-200 text-stone-500">
                            <th className="pb-2 pr-2">เมนู</th>
                            <th className="pb-2 pr-2 text-right">ต้นทุนรวม</th>
                            <th className="pb-2 pr-2 text-right">
                              กำไรหน้าร้าน
                            </th>
                            <th className="pb-2 text-right">
                              กำไร Delivery
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {selectedResults.map(({ menu, calc }) => (
                            <tr key={menu.id}>
                              <td className="py-2.5 pr-2 font-medium text-stone-900">
                                {menu.name}
                              </td>
                              <td className="py-2.5 pr-2 text-right text-stone-700">
                                {formatBaht(calc.storefrontTotalCost)}
                              </td>
                              <td className="py-2.5 pr-2 text-right">
                                <span
                                  className={`font-semibold ${
                                    calc.storefrontProfit >= 0
                                      ? "text-emerald-700"
                                      : "text-red-600"
                                  }`}
                                >
                                  {calc.storefrontProfit >= 0 ? "+" : ""}
                                  {formatBaht(calc.storefrontProfit)}
                                </span>
                                <span className="ml-1 text-[10px] text-stone-400">
                                  ({formatNumber(calc.storefrontProfitMarginPct, 0)}
                                  %)
                                </span>
                              </td>
                              <td className="py-2.5 text-right">
                                <span
                                  className={`font-semibold ${
                                    calc.deliveryProfit >= 0
                                      ? "text-emerald-700"
                                      : "text-red-600"
                                  }`}
                                >
                                  {calc.deliveryProfit >= 0 ? "+" : ""}
                                  {formatBaht(calc.deliveryProfit)}
                                </span>
                                <span className="ml-1 text-[10px] text-stone-400">
                                  ({formatNumber(calc.deliveryProfitMarginPct, 0)}
                                  %)
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {aggregate.anyDeliveryLoss && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-red-600">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        มีบางเมนูขาดทุนหลังหัก GP ควรตั้งราคา Delivery อย่างน้อย{" "}
                        {formatBaht(aggregate.safeRecDelivery, 0)}
                      </p>
                    )}
                  </div>
                )}

                {/* Glossary: Markup vs Profit Margin */}
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-xs text-sky-950">
                  <div className="flex items-center gap-1.5 font-semibold text-sky-900">
                    <Info className="h-4 w-4" />
                    ความต่างระหว่าง Profit Margin กับ Markup
                  </div>
                  <ul className="mt-1.5 list-inside list-disc space-y-1 text-sky-900">
                    <li>
                      <strong>Profit Margin (%)</strong> = กำไร ÷{" "}
                      <u>ราคาขาย</u> (เช่น ขาย 60 ต้นทุน 30 → กำไร 30 → Margin ={" "}
                      <strong>50%</strong>)
                    </li>
                    <li>
                      <strong>Markup (%)</strong> = กำไร ÷ <u>ต้นทุน</u> (เช่น
                      ต้นทุน 30 บวกเพิ่ม 30 → Markup = <strong>100%</strong>)
                    </li>
                  </ul>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* All Menus Pricing Matrix */}
      {menus.length > 0 && (
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-semibold text-stone-900">
            ตารางสรุปราคาขายและกำไรทุกเมนู
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                  <th className="pb-2.5 pr-4">เมนู</th>
                  <th className="pb-2.5 pr-4 text-right">ต้นทุน/ขวด</th>
                  <th className="pb-2.5 pr-4 text-right">
                    ราคาหน้าร้าน (กำไร)
                  </th>
                  <th className="pb-2.5 pr-4 text-right">
                    ราคา Delivery (กำไรหลัง GP)
                  </th>
                  <th className="pb-2.5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredMenus.map((m) => {
                  const snap = latestSnapshotByMenu.get(m.id);
                  const cost = Number(snap?.total_unit_cost ?? 0);
                  const ingPkg =
                    Number(snap?.ingredient_cost ?? 0) +
                    Number(snap?.packaging_cost ?? 0);
                  const calc = calculateChannelPricing({
                    unitCost: cost,
                    hiddenCostPct: Number(hiddenCostPct) || 0,
                    extraPackagingCost: Number(extraDeliveryPkg) || 0,
                    storefrontPrice: Number(m.storefront_price ?? 0),
                    deliveryPrice: Number(m.delivery_price ?? 0),
                    gpPct: Number(settings.default_delivery_gp_pct),
                    paymentFeePct: Number(settings.default_payment_fee_pct),
                    shopDiscountBaht: 0,
                    targetProfitMarginPct: Number(
                      settings.target_profit_margin_pct
                    ),
                    targetFoodCostPct: Number(settings.target_food_cost_pct),
                    ingredientAndPackagingCost: ingPkg,
                  });

                  return (
                    <tr key={m.id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-1.5">
                          <p className="font-medium text-stone-900">{m.name}</p>
                          {m.category === "topping" && (
                            <span className="rounded bg-[#FED74F]/70 px-1.5 py-0.5 text-[10px] font-bold text-[#003EC2]">
                              ท็อปปิ้ง
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500">
                          {m.category === "topping"
                            ? `ต่อเสิร์ฟ (${m.bottle_size_ml} g/ml)`
                            : `${m.bottle_size_ml} ml`}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-right font-medium text-stone-800">
                        {formatBaht(cost)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        <p className="font-semibold text-stone-900">
                          {m.storefront_price
                            ? formatBaht(Number(m.storefront_price), 0)
                            : `แนะนำ ${formatBaht(calc.recommendedStorefrontPrice, 0)}`}
                        </p>
                        <p
                          className={`text-xs font-medium ${
                            calc.storefrontProfit >= 0
                              ? "text-emerald-700"
                              : "text-red-600"
                          }`}
                        >
                          {calc.storefrontProfit >= 0 ? "+" : ""}
                          {formatBaht(calc.storefrontProfit)} (
                          {formatNumber(calc.storefrontProfitMarginPct, 0)}%)
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-right">
                        <p className="font-semibold text-stone-900">
                          {m.delivery_price
                            ? formatBaht(Number(m.delivery_price), 0)
                            : `แนะนำ ${formatBaht(calc.recommendedDeliveryPrice, 0)}`}
                        </p>
                        <p
                          className={`text-xs font-medium ${
                            calc.deliveryProfit >= 0
                              ? "text-emerald-700"
                              : "text-red-600"
                          }`}
                        >
                          {calc.deliveryProfit >= 0 ? "+" : ""}
                          {formatBaht(calc.deliveryProfit)} (
                          {formatNumber(calc.deliveryProfitMarginPct, 0)}%)
                        </p>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            selectSingleMenu(m.id);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="rounded-lg border border-stone-200 px-3 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                        >
                          ปรับราคา
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
