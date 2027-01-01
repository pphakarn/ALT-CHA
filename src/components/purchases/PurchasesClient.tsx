"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, ShoppingCart, Trash2 } from "lucide-react";
import {
  formatBaht,
  formatNumber,
  formatThaiDate,
  getBangkokTodayStr,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type {
  AllocationMethod,
  Ingredient,
  InventoryItemType,
  PackagingItem,
  Purchase,
  PurchaseItem,
  PurchasePaymentStatus,
  Supplier,
  Unit,
} from "@/types/database";

interface PurchasesClientProps {
  shopId: string;
  suppliers: Supplier[];
  ingredients: Ingredient[];
  packagingItems: PackagingItem[];
  units: Unit[];
  initialPurchases: Purchase[];
  initialPurchaseItems: PurchaseItem[];
}

interface DraftPurchaseRow {
  key: string;
  item_type: InventoryItemType;
  item_id: string;
  purchase_unit_id: string;
  quantity: string;
  unit_price: string;
  expiry_date: string;
}

export function PurchasesClient({
  shopId,
  suppliers,
  ingredients,
  packagingItems,
  units,
  initialPurchases,
  initialPurchaseItems,
}: PurchasesClientProps) {
  const router = useRouter();
  const [supplierId, setSupplierId] = useState("");
  const [purchasedAt, setPurchasedAt] = useState(getBangkokTodayStr());
  const [discountAmount, setDiscountAmount] = useState("0");
  const [deliveryFee, setDeliveryFee] = useState("0");
  const [otherCost, setOtherCost] = useState("0");
  const [allocationMethod, setAllocationMethod] =
    useState<AllocationMethod>("value");
  const [paymentStatus, setPaymentStatus] =
    useState<PurchasePaymentStatus>("paid");
  const [paymentChannel, setPaymentChannel] = useState("qr_transfer");
  const [priceInputMode, setPriceInputMode] = useState<"total" | "unit">("total");
  const [note, setNote] = useState("");

  const [rows, setRows] = useState<DraftPurchaseRow[]>([
    {
      key: "row-1",
      item_type: "ingredient",
      item_id: "",
      purchase_unit_id: units[0]?.id ?? "",
      quantity: "",
      unit_price: "",
      expiry_date: "",
    },
  ]);

  const [saving, setSaving] = useState(false);
  const [deletingPoId, setDeletingPoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [createdLots, setCreatedLots] = useState<
    { lot_code: string; item_name: string; qty: number; unit: string }[]
  >([]);

  const suppliersMap = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s])),
    [suppliers]
  );
  const ingredientsMap = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients]
  );
  const packagingMap = useMemo(
    () => new Map(packagingItems.map((p) => [p.id, p])),
    [packagingItems]
  );
  const unitsMap = useMemo(
    () => new Map(units.map((u) => [u.id, u])),
    [units]
  );

  const itemsByPurchaseId = useMemo(() => {
    const map = new Map<string, PurchaseItem[]>();
    for (const item of initialPurchaseItems) {
      const arr = map.get(item.purchase_id) ?? [];
      arr.push(item);
      map.set(item.purchase_id, arr);
    }
    return map;
  }, [initialPurchaseItems]);

  const subtotal = useMemo(
    () =>
      rows.reduce((sum, r) => {
        const q = Number(r.quantity) || 0;
        const p = Number(r.unit_price) || 0;
        return sum + (priceInputMode === "total" ? p : q * p);
      }, 0),
    [rows, priceInputMode]
  );

  const grandTotal = useMemo(() => {
    const disc = Number(discountAmount) || 0;
    const del = Number(deliveryFee) || 0;
    const oth = Number(otherCost) || 0;
    return Math.max(0, subtotal - disc + del + oth);
  }, [subtotal, discountAmount, deliveryFee, otherCost]);

  function addRow() {
    setRows((prev) => [
      ...prev,
      {
        key: `row-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        item_type: "ingredient",
        item_id: "",
        purchase_unit_id: units[0]?.id ?? "",
        quantity: "",
        unit_price: "",
        expiry_date: "",
      },
    ]);
  }

  function removeRow(key: string) {
    setRows((prev) =>
      prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)
    );
  }

  function updateRow(key: string, patch: Partial<Omit<DraftPurchaseRow, "key">>) {
    setRows((prev) =>
      prev.map((r) => (r.key === key ? { ...r, ...patch } : r))
    );
  }

  function handleSelectItem(key: string, value: string) {
    if (!value) {
      updateRow(key, { item_id: "" });
      return;
    }
    const [type, id] = value.split(":") as [InventoryItemType, string];
    if (type === "ingredient") {
      const ing = ingredientsMap.get(id);
      updateRow(key, {
        item_type: "ingredient",
        item_id: id,
        purchase_unit_id: ing?.purchase_unit_id ?? units[0]?.id ?? "",
      });
    } else {
      const pkg = packagingMap.get(id);
      updateRow(key, {
        item_type: "packaging",
        item_id: id,
        purchase_unit_id: pkg?.unit_id ?? units[0]?.id ?? "",
      });
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    const validRows = rows.filter(
      (r) => r.item_id && Number(r.quantity) > 0 && Number(r.unit_price) >= 0
    );

    if (validRows.length === 0) {
      setError("กรุณาเพิ่มรายการซื้อพร้อมจำนวนและราคาต่อหน่วยอย่างน้อย 1 รายการ");
      setSaving(false);
      return;
    }

    const itemsPayload = validRows.map((r) => {
      const qty = Number(r.quantity);
      const enteredPrice = Number(r.unit_price);
      const resolvedUnitPrice =
        priceInputMode === "total" && qty > 0
          ? Number((enteredPrice / qty).toFixed(6))
          : enteredPrice;
      return {
        item_type: r.item_type,
        ingredient_id: r.item_type === "ingredient" ? r.item_id : null,
        packaging_item_id: r.item_type === "packaging" ? r.item_id : null,
        purchase_unit_id: r.purchase_unit_id,
        quantity: qty,
        unit_price: resolvedUnitPrice,
        expiry_date: r.expiry_date || null,
      };
    });

    try {
      const supabase = createClient();
      const { data: purchaseId, error: rpcError } = await supabase.rpc(
        "create_purchase_atomic",
        {
          p_shop_id: shopId,
          p_supplier_id: supplierId || null,
          p_purchased_at: new Date(`${purchasedAt}T12:00:00`).toISOString(),
          p_discount_amount: Number(discountAmount) || 0,
          p_delivery_fee: Number(deliveryFee) || 0,
          p_other_cost: Number(otherCost) || 0,
          p_allocation_method: allocationMethod,
          p_payment_status: paymentStatus,
          p_payment_channel: paymentChannel,
          p_note: note.trim() || null,
          p_items: itemsPayload,
        }
      );

      if (rpcError) {
        setError(rpcError.message);
        return;
      }

      // Fetch generated readable lot codes for this purchase so owner can label boxes immediately
      let lotSummaries: {
        lot_code: string;
        item_name: string;
        qty: number;
        unit: string;
      }[] = [];

      if (purchaseId) {
        const { data: poItemsData } = await supabase
          .from("purchase_items")
          .select("id")
          .eq("purchase_id", purchaseId);
        const poItemIds = (poItemsData ?? []).map((x) => x.id as string);

        if (poItemIds.length > 0) {
          const { data: lotsData } = await supabase
            .from("inventory_lots")
            .select(
              "lot_code, item_type, ingredient_id, packaging_item_id, received_quantity, unit_id"
            )
            .in("purchase_item_id", poItemIds)
            .order("lot_code", { ascending: true });

          lotSummaries = (lotsData ?? []).map((l) => ({
            lot_code: l.lot_code as string,
            item_name:
              l.item_type === "ingredient"
                ? ingredientsMap.get((l.ingredient_id as string) ?? "")?.name ??
                  "วัตถุดิบ"
                : packagingMap.get((l.packaging_item_id as string) ?? "")
                    ?.name ?? "บรรจุภัณฑ์",
            qty: Number(l.received_quantity),
            unit: unitsMap.get((l.unit_id as string) ?? "")?.code ?? "",
          }));
        }
      }

      setCreatedLots(lotSummaries);
      setSuccessMsg("บันทึกการซื้อและสร้างรหัสล็อตเรียบร้อยแล้ว");
      setDiscountAmount("0");
      setDeliveryFee("0");
      setOtherCost("0");
      setNote("");
      setRows([
        {
          key: `row-${Date.now()}`,
          item_type: "ingredient",
          item_id: "",
          purchase_unit_id: units[0]?.id ?? "",
          quantity: "",
          unit_price: "",
          expiry_date: "",
        },
      ]);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการบันทึกการซื้อ"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePurchase(po: Purchase) {
    if (
      !window.confirm(
        `ยืนยันลบเอกสารซื้อ ${po.purchase_number} (${formatBaht(Number(po.total_amount))})?\nระบบจะลบสต็อกล็อตที่รับเข้าและลบยอดเงินออกที่ผูกกับบิลนี้ด้วย`
      )
    ) {
      return;
    }

    setDeletingPoId(po.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const supabase = createClient();
      const poItems = itemsByPurchaseId.get(po.id) ?? [];
      const poItemIds = poItems.map((it) => it.id);

      if (poItemIds.length > 0) {
        const { data: linkedLots } = await supabase
          .from("inventory_lots")
          .select("id, lot_code, received_quantity, remaining_quantity")
          .eq("shop_id", shopId)
          .in("purchase_item_id", poItemIds);

        const usedLot = (linkedLots ?? []).find(
          (l) => Number(l.remaining_quantity) < Number(l.received_quantity)
        );
        if (usedLot) {
          setError(
            `ไม่สามารถลบ ${po.purchase_number} ได้ เนื่องจากล็อต ${usedLot.lot_code} ถูกนำไปใช้งานหรือขายแล้ว (หากต้องการปรับจำนวนให้แก้ที่หน้า สต็อก & เตรียมผลไม้)`
          );
          return;
        }

        await supabase
          .from("stock_movements")
          .delete()
          .eq("shop_id", shopId)
          .eq("reference_type", "purchase")
          .eq("reference_id", po.id);

        await supabase
          .from("inventory_lots")
          .delete()
          .eq("shop_id", shopId)
          .in("purchase_item_id", poItemIds);
      }

      await supabase
        .from("cash_transactions")
        .delete()
        .eq("shop_id", shopId)
        .eq("reference_type", "purchase")
        .eq("reference_id", po.id);

      await supabase
        .from("purchase_items")
        .delete()
        .eq("shop_id", shopId)
        .eq("purchase_id", po.id);

      const { error: delErr } = await supabase
        .from("purchases")
        .delete()
        .eq("shop_id", shopId)
        .eq("id", po.id);

      if (delErr) {
        setError(delErr.message);
        return;
      }

      await supabase.from("audit_logs").insert({
        shop_id: shopId,
        action: "delete_purchase",
        entity_type: "purchase",
        entity_id: po.id,
        payload: {
          purchase_number: po.purchase_number,
          total_amount: po.total_amount,
        },
      });

      setCreatedLots([]);
      setSuccessMsg(
        `ลบเอกสารซื้อ ${po.purchase_number} พร้อมคืนสต็อกและลบยอดเงินออกเรียบร้อยแล้ว`
      );
      router.refresh();
    } finally {
      setDeletingPoId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          การซื้อสินค้า (Purchasing)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          บันทึกการซื้อวัตถุดิบและบรรจุภัณฑ์ พร้อมกระจายส่วนลด/ค่าขนส่งเข้าต้นทุนล็อต FIFO อัตโนมัติ
        </p>
      </div>

      {ingredients.length === 0 && packagingItems.length === 0 && (
        <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            ยังไม่มีวัตถุดิบหรือบรรจุภัณฑ์ในระบบ กรุณาเพิ่มข้อมูลหลักก่อนบันทึกการซื้อ
          </span>
          <Link
            href="/ingredients"
            className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            ไปเพิ่มวัตถุดิบ
          </Link>
        </div>
      )}

      {/* Purchase Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-stone-200 bg-white p-6"
      >
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-semibold text-stone-900">
            สร้างเอกสารรับซื้อเข้าสต็อก
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              วันที่ซื้อ
            </label>
            <input
              type="date"
              required
              value={purchasedAt}
              onChange={(e) => setPurchasedAt(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ผู้จำหน่าย (Supplier)
            </label>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="">-- ไม่ระบุผู้จำหน่าย --</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              สถานะการชำระเงิน
            </label>
            <select
              value={paymentStatus}
              onChange={(e) =>
                setPaymentStatus(e.target.value as PurchasePaymentStatus)
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="paid">จ่ายแล้ว (ตัดกระแสเงินสด)</option>
              <option value="unpaid">ค้างจ่าย</option>
              <option value="partial">จ่ายบางส่วน</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ช่องทางจ่ายเงิน
            </label>
            <select
              value={paymentChannel}
              onChange={(e) => setPaymentChannel(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="qr_transfer">โอน / QR</option>
              <option value="cash">เงินสด</option>
              <option value="card">บัตรเครดิต/เดบิต</option>
              <option value="other">อื่นๆ</option>
            </select>
          </div>
        </div>

        {/* Line Items */}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-stone-700">
              รายการสินค้าที่ซื้อ (ระบบจะแปลงเป็นหน่วยใช้และสร้างล็อต FIFO อัตโนมัติ)
            </label>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md bg-stone-100 p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setPriceInputMode("total")}
                  className={`rounded px-2 py-1 ${
                    priceInputMode === "total"
                      ? "bg-white text-stone-900 shadow-2xs"
                      : "text-stone-500"
                  }`}
                >
                  กรอกราคารวม (บาท)
                </button>
                <button
                  type="button"
                  onClick={() => setPriceInputMode("unit")}
                  className={`rounded px-2 py-1 ${
                    priceInputMode === "unit"
                      ? "bg-white text-stone-900 shadow-2xs"
                      : "text-stone-500"
                  }`}
                >
                  กรอกราคา/หน่วย
                </button>
              </div>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200"
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มรายการ
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {rows.map((row) => {
              const lineTotal =
                priceInputMode === "total"
                  ? Number(row.unit_price) || 0
                  : (Number(row.quantity) || 0) * (Number(row.unit_price) || 0);
              const selectValue = row.item_id
                ? `${row.item_type}:${row.item_id}`
                : "";

              return (
                <div
                  key={row.key}
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/60 p-2.5"
                >
                  <select
                    value={selectValue}
                    onChange={(e) => handleSelectItem(row.key, e.target.value)}
                    className="col-span-12 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 sm:col-span-3"
                  >
                    <option value="">-- เลือกวัตถุดิบ / บรรจุภัณฑ์ --</option>
                    {ingredients.length > 0 && (
                      <optgroup label="วัตถุดิบ">
                        {ingredients.map((i) => (
                          <option key={i.id} value={`ingredient:${i.id}`}>
                            {i.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {packagingItems.length > 0 && (
                      <optgroup label="บรรจุภัณฑ์">
                        {packagingItems.map((p) => (
                          <option key={p.id} value={`packaging:${p.id}`}>
                            [แพ็กเกจ] {p.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <input
                    type="number"
                    min={0.001}
                    step="any"
                    placeholder="จำนวน"
                    value={row.quantity}
                    onChange={(e) =>
                      updateRow(row.key, { quantity: e.target.value })
                    }
                    className="col-span-4 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600 sm:col-span-2"
                  />

                  <select
                    value={row.purchase_unit_id}
                    onChange={(e) =>
                      updateRow(row.key, { purchase_unit_id: e.target.value })
                    }
                    className="col-span-4 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600 sm:col-span-2"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder={
                      priceInputMode === "total"
                        ? "ราคารวม (เช่น 61.50)"
                        : "ราคา/หน่วย"
                    }
                    value={row.unit_price}
                    onChange={(e) =>
                      updateRow(row.key, { unit_price: e.target.value })
                    }
                    className="col-span-4 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600 sm:col-span-2"
                  />

                  <input
                    type="date"
                    title="วันหมดอายุ (ไม่บังคับ)"
                    value={row.expiry_date}
                    onChange={(e) =>
                      updateRow(row.key, { expiry_date: e.target.value })
                    }
                    className="col-span-7 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600 sm:col-span-2"
                  />

                  <div className="col-span-5 flex items-center justify-end gap-1.5 sm:col-span-1">
                    <span className="text-xs font-semibold text-stone-800 sm:hidden">
                      {formatBaht(lineTotal)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeRow(row.key)}
                      className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Extra Costs & Allocation */}
        <div className="grid gap-4 border-t border-stone-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ส่วนลดท้ายบิล (บาท)
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ค่าขนส่ง / ค่ารถ (บาท)
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={deliveryFee}
              onChange={(e) => setDeliveryFee(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ค่าใช้จ่ายอื่นในการซื้อ (บาท)
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={otherCost}
              onChange={(e) => setOtherCost(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              วิธีกระจายค่าขนส่ง/ส่วนลดเข้าต้นทุน
            </label>
            <select
              value={allocationMethod}
              onChange={(e) =>
                setAllocationMethod(e.target.value as AllocationMethod)
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="value">ตามสัดส่วนมูลค่าสินค้า (แนะนำ)</option>
              <option value="quantity">ตามสัดส่วนจำนวนหน่วยที่ซื้อ</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:flex-row sm:items-center">
          <div className="space-y-0.5 text-sm">
            <p className="text-xs text-stone-600">
              ยอดสินค้ารวม {formatBaht(subtotal)} • ส่วนลด -
              {formatBaht(Number(discountAmount) || 0)} • ค่าขนส่ง/อื่น +
              {formatBaht((Number(deliveryFee) || 0) + (Number(otherCost) || 0))}
            </p>
            <p className="text-lg font-bold text-emerald-900">
              ยอดสุทธิที่ต้องจ่าย: {formatBaht(grandTotal)}
            </p>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            ยืนยันรับสินค้าเข้าสต็อก
          </button>
        </div>

        <input
          type="text"
          placeholder="หมายเหตุเอกสารซื้อ (ไม่บังคับ)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs outline-none focus:border-emerald-600"
        />

        {error && <p className="text-sm text-red-600">{error}</p>}
        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="flex items-center gap-1.5 font-semibold text-emerald-800">
              <Check className="h-4 w-4" />
              {successMsg}
            </p>
            {createdLots.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {createdLots.map((l) => (
                  <span
                    key={l.lot_code}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs"
                  >
                    <span className="font-mono font-bold text-emerald-800">
                      {l.lot_code}
                    </span>
                    <span className="text-stone-700">
                      {l.item_name} ({formatNumber(l.qty, 0)} {l.unit})
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      {/* Purchase History */}
      <div className="rounded-xl border border-stone-200 bg-white p-6">
        <h2 className="text-base font-semibold text-stone-900">
          ประวัติเอกสารซื้อล่าสุด ({initialPurchases.length})
        </h2>

        <div className="mt-4 overflow-x-auto">
          {initialPurchases.length === 0 ? (
            <div className="rounded-lg border border-dashed border-stone-300 py-8 text-center text-sm text-stone-500">
              ยังไม่มีประวัติการซื้อสินค้า
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                  <th className="pb-2.5 pr-4">เลขที่เอกสาร / วันที่</th>
                  <th className="pb-2.5 pr-4">ผู้จำหน่าย</th>
                  <th className="pb-2.5 pr-4">รายการสินค้า</th>
                  <th className="pb-2.5 pr-4 text-right">ค่าขนส่ง/ส่วนลด</th>
                  <th className="pb-2.5 pr-4 text-right">ยอดสุทธิ</th>
                  <th className="pb-2.5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {initialPurchases.map((po) => {
                  const sup = po.supplier_id
                    ? suppliersMap.get(po.supplier_id)
                    : null;
                  const poItems = itemsByPurchaseId.get(po.id) ?? [];

                  return (
                    <tr key={po.id}>
                      <td className="py-3 pr-4">
                        <p className="font-mono text-xs font-semibold text-stone-900">
                          {po.purchase_number}
                        </p>
                        <p className="text-xs text-stone-500">
                          {formatThaiDate(po.purchased_at)}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs text-stone-700">
                        {sup?.name ?? "-"}
                      </td>
                      <td className="py-3 pr-4 text-xs text-stone-700">
                        {poItems.map((it) => {
                          const name =
                            it.item_type === "ingredient"
                              ? ingredientsMap.get(it.ingredient_id ?? "")?.name
                              : packagingMap.get(it.packaging_item_id ?? "")
                                  ?.name;
                          const u = unitsMap.get(it.purchase_unit_id)?.code;
                          return (
                            <div key={it.id}>
                              {name ?? "สินค้า"} ×{" "}
                              {formatNumber(Number(it.quantity), 2)} {u ?? ""}
                            </div>
                          );
                        })}
                      </td>
                      <td className="py-3 pr-4 text-right text-xs text-stone-500">
                        +{formatBaht(Number(po.delivery_fee) + Number(po.other_cost))} / -
                        {formatBaht(Number(po.discount_amount))}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold text-stone-900">
                        {formatBaht(Number(po.total_amount))}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeletePurchase(po)}
                          disabled={deletingPoId === po.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                        >
                          {deletingPoId === po.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          ลบเอกสาร
                        </button>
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
  );
}
