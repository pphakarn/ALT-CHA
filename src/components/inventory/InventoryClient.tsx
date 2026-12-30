"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Boxes,
  Check,
  History,
  Loader2,
  Pencil,
  RotateCcw,
  Scissors,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { formatBaht, formatNumber, formatThaiDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type {
  Ingredient,
  InventoryLot,
  PackagingItem,
  PreparationBatch,
  StockMovement,
  StockMovementType,
  Unit,
  WasteReason,
  WasteRecord,
} from "@/types/database";

interface InventoryClientProps {
  shopId: string;
  ingredients: Ingredient[];
  packagingItems: PackagingItem[];
  units: Unit[];
  lots: InventoryLot[];
  depletedLots: InventoryLot[];
  batches: PreparationBatch[];
  wasteRecords: WasteRecord[];
  movements: StockMovement[];
}

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  purchase_in: "รับซื้อเข้า",
  prep_out: "เบิกปอก/เตรียม",
  prep_in: "รับเนื้อพร้อมใช้",
  sale_out: "ตัดสต็อกขาย",
  sale_return: "คืนสต็อกยกเลิกบิล",
  waste_out: "ตัดของเสีย",
  adjustment: "ปรับยอดสต็อก",
};

const WASTE_REASON_LABELS: Record<WasteReason, string> = {
  expired: "หมดอายุ",
  spoiled: "เน่าเสีย / ช้ำ",
  damaged: "ชำรุด / แตก",
  prep_loss: "สูญเสียระหว่างเตรียม",
  spilled: "หก / ชงเสีย",
  other: "อื่นๆ",
};

export function InventoryClient({
  shopId,
  ingredients,
  packagingItems,
  units,
  lots,
  depletedLots,
  batches,
  wasteRecords,
  movements,
}: InventoryClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"overview" | "prep" | "waste" | "movements">(
    "overview"
  );

  // Prep form state
  const rawIngredientLots = useMemo(
    () =>
      lots.filter((l) => l.item_type === "ingredient" && l.lot_stage === "raw"),
    [lots]
  );
  const [prepLotId, setPrepLotId] = useState(rawIngredientLots[0]?.id ?? "");
  const [prepInputQty, setPrepInputQty] = useState("");
  const [prepOutputQty, setPrepOutputQty] = useState("");
  const [prepExpiry, setPrepExpiry] = useState("");
  const [prepNote, setPrepNote] = useState("");
  const [savingPrep, setSavingPrep] = useState(false);
  const [prepErr, setPrepErr] = useState<string | null>(null);
  const [prepMsg, setPrepMsg] = useState<string | null>(null);

  // Waste form state
  const [wasteLotId, setWasteLotId] = useState(lots[0]?.id ?? "");
  const [wasteQty, setWasteQty] = useState("");
  const [wasteReason, setWasteReason] = useState<WasteReason>("spoiled");
  const [wasteNote, setWasteNote] = useState("");
  const [savingWaste, setSavingWaste] = useState(false);
  const [wasteErr, setWasteErr] = useState<string | null>(null);
  const [wasteMsg, setWasteMsg] = useState<string | null>(null);

  // Lot edit state
  const [editingLot, setEditingLot] = useState<InventoryLot | null>(null);
  const [editQty, setEditQty] = useState("");
  const [editUnitCost, setEditUnitCost] = useState("");
  const [editExpiry, setEditExpiry] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editMsg, setEditMsg] = useState<string | null>(null);
  const [showDepleted, setShowDepleted] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [movementErr, setMovementErr] = useState<string | null>(null);
  const [movementMsg, setMovementMsg] = useState<string | null>(null);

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
  const lotsMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const latestAdjustmentByLotId = useMemo(() => {
    const map = new Map<string, StockMovement>();
    for (const m of movements) {
      if (m.movement_type === "adjustment" && m.lot_id && !map.has(m.lot_id)) {
        map.set(m.lot_id, m);
      }
    }
    return map;
  }, [movements]);

  function getItemName(
    type: "ingredient" | "packaging",
    ingId: string | null,
    pkgId: string | null
  ) {
    if (type === "ingredient") {
      return ingredientsMap.get(ingId ?? "")?.name ?? "วัตถุดิบ";
    }
    return packagingMap.get(pkgId ?? "")?.name ?? "บรรจุภัณฑ์";
  }

  // KPI calculations
  const totalInventoryValue = useMemo(
    () =>
      lots.reduce(
        (sum, l) => sum + Number(l.remaining_quantity) * Number(l.unit_cost),
        0
      ),
    [lots]
  );

  const expiringSoonCount = useMemo(() => {
    const threshold = Date.now() + 3 * 24 * 60 * 60 * 1000;
    return lots.filter(
      (l) => l.expiry_date && new Date(l.expiry_date).getTime() <= threshold
    ).length;
  }, [lots]);

  // Aggregated stock per item
  const stockSummary = useMemo(() => {
    const qtyByKey = new Map<string, { qty: number; value: number }>();
    for (const lot of lots) {
      const key =
        lot.item_type === "ingredient"
          ? `ing:${lot.ingredient_id}`
          : `pkg:${lot.packaging_item_id}`;
      const curr = qtyByKey.get(key) ?? { qty: 0, value: 0 };
      curr.qty += Number(lot.remaining_quantity);
      curr.value += Number(lot.remaining_quantity) * Number(lot.unit_cost);
      qtyByKey.set(key, curr);
    }

    const rows: {
      key: string;
      name: string;
      typeLabel: string;
      remaining: number;
      minStock: number;
      unitCode: string;
      value: number;
      isLow: boolean;
    }[] = [];

    for (const ing of ingredients) {
      const stats = qtyByKey.get(`ing:${ing.id}`) ?? { qty: 0, value: 0 };
      const u = unitsMap.get(ing.usage_unit_id)?.code ?? "";
      rows.push({
        key: `ing:${ing.id}`,
        name: ing.name,
        typeLabel: "วัตถุดิบ",
        remaining: stats.qty,
        minStock: Number(ing.minimum_stock),
        unitCode: u,
        value: stats.value,
        isLow: Number(ing.minimum_stock) > 0 && stats.qty < Number(ing.minimum_stock),
      });
    }

    for (const pkg of packagingItems) {
      const stats = qtyByKey.get(`pkg:${pkg.id}`) ?? { qty: 0, value: 0 };
      const u = unitsMap.get(pkg.unit_id)?.code ?? "";
      rows.push({
        key: `pkg:${pkg.id}`,
        name: pkg.name,
        typeLabel: "บรรจุภัณฑ์",
        remaining: stats.qty,
        minStock: Number(pkg.minimum_stock),
        unitCode: u,
        value: stats.value,
        isLow: Number(pkg.minimum_stock) > 0 && stats.qty < Number(pkg.minimum_stock),
      });
    }

    return rows;
  }, [ingredients, packagingItems, lots, unitsMap]);

  const lowStockCount = useMemo(
    () => stockSummary.filter((r) => r.isLow).length,
    [stockSummary]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredStockSummary = useMemo(() => {
    if (!normalizedQuery) return stockSummary;
    return stockSummary.filter(
      (r) =>
        r.name.toLowerCase().includes(normalizedQuery) ||
        r.typeLabel.toLowerCase().includes(normalizedQuery)
    );
  }, [stockSummary, normalizedQuery]);

  const displayedLots = useMemo(() => {
    const base = showDepleted ? [...lots, ...depletedLots] : lots;
    if (!normalizedQuery) return base;
    return base.filter((lot) => {
      const name = getItemName(
        lot.item_type,
        lot.ingredient_id,
        lot.packaging_item_id
      ).toLowerCase();
      return (
        name.includes(normalizedQuery) ||
        lot.lot_code.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [lots, depletedLots, showDepleted, normalizedQuery, ingredientsMap, packagingMap]);

  // Prep live preview
  const selectedPrepLot = lotsMap.get(prepLotId);
  const prepPreview = useMemo(() => {
    const inp = Number(prepInputQty) || 0;
    const out = Number(prepOutputQty) || 0;
    const rawUnitCost = Number(selectedPrepLot?.unit_cost ?? 0);
    const totalCost = inp * rawUnitCost;
    const waste = Math.max(0, inp - out);
    const yieldPct = inp > 0 ? (out / inp) * 100 : 0;
    const usableUnitCost = out > 0 ? totalCost / out : 0;
    return { totalCost, waste, yieldPct, usableUnitCost };
  }, [prepInputQty, prepOutputQty, selectedPrepLot]);

  async function handleRecordPrep(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingPrep(true);
    setPrepErr(null);
    setPrepMsg(null);

    try {
      const supabase = createClient();
      const { data: batchId, error } = await supabase.rpc(
        "record_preparation_batch_atomic",
        {
          p_shop_id: shopId,
          p_source_lot_id: prepLotId,
          p_input_quantity: Number(prepInputQty),
          p_output_quantity: Number(prepOutputQty),
          p_prepared_at: new Date().toISOString(),
          p_expiry_date: prepExpiry || null,
          p_note: prepNote.trim() || null,
        }
      );

      if (error) {
        setPrepErr(error.message);
        return;
      }

      let createdLotCode = "";
      if (batchId) {
        const { data: batchRow } = await supabase
          .from("preparation_batches")
          .select("output_lot_id")
          .eq("id", batchId)
          .maybeSingle();

        if (batchRow?.output_lot_id) {
          const { data: lotRow } = await supabase
            .from("inventory_lots")
            .select("lot_code")
            .eq("id", batchRow.output_lot_id)
            .maybeSingle();
          createdLotCode = (lotRow?.lot_code as string) ?? "";
        }
      }

      setPrepMsg(
        createdLotCode
          ? `บันทึกรอบเตรียมผลไม้เรียบร้อยแล้ว — รหัสล็อตพร้อมใช้: ${createdLotCode}`
          : "บันทึกรอบเตรียมผลไม้ ตัดสต็อกดิบ และสร้างล็อตพร้อมใช้เรียบร้อยแล้ว"
      );
      setPrepInputQty("");
      setPrepOutputQty("");
      setPrepNote("");
      router.refresh();
    } finally {
      setSavingPrep(false);
    }
  }

  async function handleRecordWaste(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingWaste(true);
    setWasteErr(null);
    setWasteMsg(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("record_waste_atomic", {
        p_shop_id: shopId,
        p_lot_id: wasteLotId,
        p_quantity: Number(wasteQty),
        p_reason: wasteReason,
        p_recorded_at: new Date().toISOString(),
        p_note: wasteNote.trim() || null,
      });

      if (error) {
        setWasteErr(error.message);
        return;
      }

      setWasteMsg("บันทึกของเสียและตัดสต็อกออกจากล็อตเรียบร้อยแล้ว");
      setWasteQty("");
      setWasteNote("");
      router.refresh();
    } finally {
      setSavingWaste(false);
    }
  }

  function startEditLot(lot: InventoryLot) {
    setEditingLot(lot);
    setEditQty(String(Number(lot.remaining_quantity)));
    setEditUnitCost(String(Number(lot.unit_cost)));
    setEditExpiry(lot.expiry_date ? lot.expiry_date.slice(0, 10) : "");
    setEditNote("");
    setEditErr(null);
    setEditMsg(null);
  }

  function cancelEditLot() {
    setEditingLot(null);
    setEditErr(null);
  }

  async function handleSaveLotEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingLot) return;

    const newQty = Number(editQty);
    const newUnitCost = Number(editUnitCost);

    if (Number.isNaN(newQty) || newQty < 0) {
      setEditErr("กรุณากรอกจำนวนคงเหลือที่มากกว่าหรือเท่ากับ 0");
      return;
    }
    if (Number.isNaN(newUnitCost) || newUnitCost < 0) {
      setEditErr("กรุณากรอกต้นทุนต่อหน่วยที่มากกว่าหรือเท่ากับ 0");
      return;
    }

    setSavingEdit(true);
    setEditErr(null);
    setEditMsg(null);

    try {
      const supabase = createClient();
      const oldQty = Number(editingLot.remaining_quantity);
      const oldUnitCost = Number(editingLot.unit_cost);
      const oldExpiry = editingLot.expiry_date
        ? editingLot.expiry_date.slice(0, 10)
        : "";
      const delta = Number((newQty - oldQty).toFixed(4));
      const costChanged = Math.abs(newUnitCost - oldUnitCost) > 0.000001;
      const expiryChanged = editExpiry !== oldExpiry;

      const { error: updateErr } = await supabase
        .from("inventory_lots")
        .update({
          remaining_quantity: newQty,
          unit_cost: newUnitCost,
          expiry_date: editExpiry || null,
        })
        .eq("id", editingLot.id)
        .eq("shop_id", shopId);

      if (updateErr) {
        setEditErr(updateErr.message);
        return;
      }

      if (delta !== 0 || costChanged || expiryChanged) {
        const u = unitsMap.get(editingLot.unit_id)?.code ?? "";
        const changeParts: string[] = [];
        if (delta !== 0) {
          changeParts.push(
            `จำนวน ${formatNumber(oldQty, 2)} → ${formatNumber(newQty, 2)} ${u}`
          );
        }
        if (costChanged) {
          changeParts.push(
            `ต้นทุน ${formatBaht(oldUnitCost, 4)} → ${formatBaht(newUnitCost, 4)}`
          );
        }
        if (expiryChanged) {
          changeParts.push(
            `หมดอายุ ${oldExpiry || "-"} → ${editExpiry || "-"}`
          );
        }
        const reasonSuffix = editNote.trim() ? ` — ${editNote.trim()}` : "";
        const { error: moveErr } = await supabase
          .from("stock_movements")
          .insert({
            shop_id: shopId,
            lot_id: editingLot.id,
            item_type: editingLot.item_type,
            ingredient_id: editingLot.ingredient_id,
            packaging_item_id: editingLot.packaging_item_id,
            movement_type: "adjustment",
            quantity_delta: delta,
            unit_id: editingLot.unit_id,
            unit_cost: newUnitCost,
            total_cost: Number((Math.abs(delta) * newUnitCost).toFixed(2)),
            reference_type: "manual_adjustment",
            reference_id: editingLot.id,
            note: `ปรับยอด ${editingLot.lot_code} (${changeParts.join(", ")})${reasonSuffix}`,
            previous_state: {
              remaining_quantity: oldQty,
              unit_cost: oldUnitCost,
              expiry_date: editingLot.expiry_date ?? null,
            },
          });

        if (moveErr) {
          setEditErr(
            `อัปเดตล็อตแล้ว แต่บันทึกประวัติเคลื่อนไหวไม่สำเร็จ: ${moveErr.message}`
          );
          router.refresh();
          return;
        }
      }

      const itemName = getItemName(
        editingLot.item_type,
        editingLot.ingredient_id,
        editingLot.packaging_item_id
      );
      setEditMsg(
        `อัปเดตสต็อก ${itemName} (${editingLot.lot_code}) เรียบร้อยแล้ว`
      );
      setEditingLot(null);
      router.refresh();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleUndoAdjustment(
    movement: StockMovement,
    sourceTab: "overview" | "movements"
  ) {
    if (
      !window.confirm(
        "ยืนยันยกเลิกการปรับยอดนี้ และคืนค่าจำนวน/ต้นทุน/วันหมดอายุกลับเป็นค่าก่อนหน้า?"
      )
    ) {
      return;
    }
    setUndoingId(movement.id);
    if (sourceTab === "overview") {
      setEditErr(null);
      setEditMsg(null);
    } else {
      setMovementErr(null);
      setMovementMsg(null);
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_stock_adjustment_atomic", {
        p_shop_id: shopId,
        p_movement_id: movement.id,
      });
      if (error) {
        if (sourceTab === "overview") setEditErr(error.message);
        else setMovementErr(error.message);
        return;
      }
      const msg = "ยกเลิกการปรับยอดและคืนค่าล็อตสต็อกกลับเป็นค่าก่อนหน้าเรียบร้อยแล้ว";
      if (sourceTab === "overview") setEditMsg(msg);
      else setMovementMsg(msg);
      router.refresh();
    } finally {
      setUndoingId(null);
    }
  }

  async function handleUndoPrepBatch(
    batchId: string,
    sourceTab: "prep" | "movements",
    buttonKey?: string
  ) {
    if (
      !window.confirm(
        "ยืนยันยกเลิกรอบปอก/เตรียมผลไม้นี้?\nระบบจะคืนสต็อกวัตถุดิบดิบกลับเข้าล็อตเดิม และลบล็อตเนื้อพร้อมใช้ที่สร้างขึ้น"
      )
    ) {
      return;
    }
    setUndoingId(buttonKey ?? batchId);
    if (sourceTab === "prep") {
      setPrepErr(null);
      setPrepMsg(null);
    } else {
      setMovementErr(null);
      setMovementMsg(null);
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_preparation_batch_atomic", {
        p_shop_id: shopId,
        p_batch_id: batchId,
      });
      if (error) {
        if (sourceTab === "prep") setPrepErr(error.message);
        else setMovementErr(error.message);
        return;
      }
      const msg = "ยกเลิกรอบเตรียมผลไม้และคืนสต็อกวัตถุดิบดิบเรียบร้อยแล้ว";
      if (sourceTab === "prep") setPrepMsg(msg);
      else setMovementMsg(msg);
      router.refresh();
    } finally {
      setUndoingId(null);
    }
  }

  async function handleUndoWaste(
    wasteId: string,
    sourceTab: "waste" | "movements",
    buttonKey?: string
  ) {
    if (
      !window.confirm(
        "ยืนยันยกเลิกรายการของเสียนี้ และคืนจำนวนสต็อกกลับเข้าล็อตเดิม?"
      )
    ) {
      return;
    }
    setUndoingId(buttonKey ?? wasteId);
    if (sourceTab === "waste") {
      setWasteErr(null);
      setWasteMsg(null);
    } else {
      setMovementErr(null);
      setMovementMsg(null);
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_waste_record_atomic", {
        p_shop_id: shopId,
        p_waste_id: wasteId,
      });
      if (error) {
        if (sourceTab === "waste") setWasteErr(error.message);
        else setMovementErr(error.message);
        return;
      }
      const msg = "ยกเลิกรายการของเสียและคืนสต็อกกลับเข้าล็อตเดิมเรียบร้อยแล้ว";
      if (sourceTab === "waste") setWasteMsg(msg);
      else setMovementMsg(msg);
      router.refresh();
    } finally {
      setUndoingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          สต็อก FIFO &amp; เตรียมผลไม้ (Inventory &amp; Yield)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          ติดตามสต็อกแยกล็อต FIFO บันทึกรอบปอก/เตรียมผลไม้คำนวณ Yield จริง และบันทึกของเสีย
        </p>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">
            มูลค่าสต็อกคงเหลือ (Inventory Valuation)
          </p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {formatBaht(totalInventoryValue)}
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            {lots.length} ล็อตที่คงเหลือ
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            lowStockCount > 0
              ? "border-amber-200 bg-amber-50/70"
              : "border-stone-200 bg-white"
          }`}
        >
          <p className="text-xs font-medium text-stone-600">รายการสต็อกต่ำ</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {lowStockCount} รายการ
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            ต่ำกว่าจุดสั่งซื้อขั้นต่ำ
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            expiringSoonCount > 0
              ? "border-red-200 bg-red-50/70"
              : "border-stone-200 bg-white"
          }`}
        >
          <p className="text-xs font-medium text-stone-600">
            ล็อตใกล้หมดอายุ (≤ 3 วัน)
          </p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {expiringSoonCount} ล็อต
          </p>
          <p className="mt-0.5 text-xs text-stone-500">ควรรีบใช้ก่อน (FIFO)</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-stone-200/70 p-1 text-sm font-medium">
        {[
          { id: "overview", label: "ภาพรวมสต็อก & ล็อต", icon: Boxes },
          { id: "prep", label: "ปอก/เตรียมผลไม้ (Yield)", icon: Scissors },
          { id: "waste", label: "บันทึกของเสีย", icon: Trash2 },
          { id: "movements", label: "ประวัติเคลื่อนไหว", icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                tab === t.id
                  ? "bg-white text-stone-900 shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview & Lots */}
      {tab === "overview" && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative max-w-sm flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                placeholder="ค้นหาชื่อวัตถุดิบ, บรรจุภัณฑ์ หรือรหัสล็อต..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50">
              <input
                type="checkbox"
                checked={showDepleted}
                onChange={(e) => setShowDepleted(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-600 focus:ring-emerald-600"
              />
              แสดงล็อตที่หมดแล้ว (0) ({depletedLots.length})
            </label>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              สต็อกคงเหลือรวมแยกตามรายการ
            </h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                    <th className="pb-2.5 pr-4">รายการ</th>
                    <th className="pb-2.5 pr-4">ประเภท</th>
                    <th className="pb-2.5 pr-4 text-right">คงเหลือ</th>
                    <th className="pb-2.5 pr-4 text-right">จุดเตือนขั้นต่ำ</th>
                    <th className="pb-2.5 text-right">มูลค่าสต็อก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredStockSummary.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2.5 pr-4 font-medium text-stone-900">
                        <span className="inline-flex items-center gap-1.5">
                          {row.name}
                          {row.isLow && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              <AlertTriangle className="h-3 w-3" />
                              สต็อกต่ำ
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-stone-500">
                        {row.typeLabel}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-semibold text-stone-900">
                        {formatNumber(row.remaining, 2)} {row.unitCode}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-xs text-stone-500">
                        {formatNumber(row.minStock, 0)} {row.unitCode}
                      </td>
                      <td className="py-2.5 text-right font-medium text-emerald-800">
                        {formatBaht(row.value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  ล็อตสต็อกที่คงเหลือ (เรียงตามลำดับ FIFO)
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  กดปุ่ม &ldquo;แก้ไข&rdquo; เพื่อปรับจำนวนคงเหลือ ต้นทุน/หน่วย หรือวันหมดอายุ (ระบบจะบันทึกประวัติการปรับยอดให้อัตโนมัติ)
                </p>
              </div>
              {editMsg && (
                <p className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
                  <Check className="h-3.5 w-3.5" />
                  {editMsg}
                </p>
              )}
            </div>

            {editingLot && (() => {
              const editUnit = unitsMap.get(editingLot.unit_id)?.code ?? "";
              const oldQty = Number(editingLot.remaining_quantity);
              const parsedNewQty = Number(editQty);
              const delta = Number.isNaN(parsedNewQty) ? 0 : parsedNewQty - oldQty;
              return (
                <form
                  onSubmit={handleSaveLotEdit}
                  className="mt-4 space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-stone-900">
                        แก้ไขสต็อก:{" "}
                        {getItemName(
                          editingLot.item_type,
                          editingLot.ingredient_id,
                          editingLot.packaging_item_id
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-stone-500">
                        {editingLot.lot_code} • คงเหลือเดิม{" "}
                        {formatNumber(oldQty, 2)} {editUnit}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={cancelEditLot}
                      className="rounded-lg p-1 text-stone-500 hover:bg-white hover:text-stone-800"
                      aria-label="ปิดหน้าต่างแก้ไข"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        จำนวนคงเหลือใหม่ ({editUnit})
                      </label>
                      <input
                        type="number"
                        required
                        min={0}
                        step="any"
                        value={editQty}
                        onChange={(e) => setEditQty(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                      />
                      {delta !== 0 && (
                        <p
                          className={`mt-1 text-[11px] font-medium ${
                            delta > 0 ? "text-emerald-700" : "text-amber-700"
                          }`}
                        >
                          ส่วนต่าง: {delta > 0 ? "+" : ""}
                          {formatNumber(delta, 2)} {editUnit}
                          {parsedNewQty === 0 ? " (ตัดล็อตนี้เป็น 0)" : ""}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        ต้นทุน / {editUnit} (บาท)
                      </label>
                      <input
                        type="number"
                        required
                        min={0}
                        step="any"
                        value={editUnitCost}
                        onChange={(e) => setEditUnitCost(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        วันหมดอายุ (ไม่บังคับ)
                      </label>
                      <input
                        type="date"
                        value={editExpiry}
                        onChange={(e) => setEditExpiry(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        เหตุผลการปรับยอด
                      </label>
                      <input
                        type="text"
                        placeholder="เช่น นับสต็อกจริง, ลงจำนวนผิด"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  {editErr && <p className="text-xs text-red-600">{editErr}</p>}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelEditLot}
                      className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {savingEdit ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      บันทึกการแก้ไข
                    </button>
                  </div>
                </form>
              );
            })()}

            <div className="mt-4 overflow-x-auto">
              {displayedLots.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  {normalizedQuery
                    ? "ไม่พบล็อตที่ตรงกับคำค้นหา"
                    : "ยังไม่มีสต็อกคงเหลือ ลองบันทึกการซื้อสินค้าในหน้า การซื้อ ก่อนครับ"}
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">รหัสล็อต</th>
                      <th className="pb-2.5 pr-4">รายการ</th>
                      <th className="pb-2.5 pr-4">สถานะ</th>
                      <th className="pb-2.5 pr-4 text-right">คงเหลือ</th>
                      <th className="pb-2.5 pr-4 text-right">ต้นทุน/หน่วย</th>
                      <th className="pb-2.5 pr-4 text-right">วันหมดอายุ</th>
                      <th className="pb-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {displayedLots.map((lot) => {
                      const u = unitsMap.get(lot.unit_id)?.code ?? "";
                      const isEditing = editingLot?.id === lot.id;
                      const isDepleted = Number(lot.remaining_quantity) <= 0;
                      return (
                        <tr
                          key={lot.id}
                          className={
                            isEditing
                              ? "bg-emerald-50/40"
                              : isDepleted
                                ? "bg-stone-50/70 opacity-75"
                                : undefined
                          }
                        >
                          <td className="py-2.5 pr-4 font-mono text-xs text-stone-600">
                            {lot.lot_code}
                          </td>
                          <td className="py-2.5 pr-4 font-medium text-stone-900">
                            {getItemName(
                              lot.item_type,
                              lot.ingredient_id,
                              lot.packaging_item_id
                            )}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                lot.lot_stage === "prepared"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-stone-100 text-stone-700"
                              }`}
                            >
                              {lot.lot_stage === "prepared"
                                ? "พร้อมใช้ (ปอกแล้ว)"
                                : "ดิบ / รับเข้า"}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-right font-semibold text-stone-900">
                            {formatNumber(Number(lot.remaining_quantity), 2)}{" "}
                            {u}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-emerald-800">
                            {formatBaht(Number(lot.unit_cost), 4)} / {u}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-xs text-stone-600">
                            {lot.expiry_date
                              ? formatThaiDate(lot.expiry_date)
                              : "-"}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {latestAdjustmentByLotId.has(lot.id) && (
                                <button
                                  type="button"
                                  disabled={
                                    undoingId ===
                                    latestAdjustmentByLotId.get(lot.id)?.id
                                  }
                                  onClick={() => {
                                    const mv = latestAdjustmentByLotId.get(
                                      lot.id
                                    );
                                    if (mv) handleUndoAdjustment(mv, "overview");
                                  }}
                                  title="ยกเลิกการแก้ไขล่าสุดของล็อตนี้และคืนค่าก่อนหน้า"
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  {undoingId ===
                                  latestAdjustmentByLotId.get(lot.id)?.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RotateCcw className="h-3 w-3" />
                                  )}
                                  คืนค่า
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => startEditLot(lot)}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                              >
                                <Pencil className="h-3 w-3" />
                                แก้ไข
                              </button>
                            </div>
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
      )}

      {/* TAB 2: Preparation & Yield */}
      {tab === "prep" && (
        <div className="space-y-6">
          <form
            onSubmit={handleRecordPrep}
            className="space-y-4 rounded-xl border border-stone-200 bg-white p-6"
          >
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                บันทึกรอบปอก / เตรียมผลไม้ (คำนวณ Yield จริง)
              </h2>
              <p className="text-xs text-stone-500">
                ตัวอย่าง: ชั่งส้มก่อนปอก 904 g → ได้เนื้อส้มหลังปอก 669 g → ระบบตัดสต็อกดิบและสร้างล็อตพร้อมใช้พร้อมต้นทุนต่อกรัมใหม่ให้อัตโนมัติ
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  เลือกล็อตวัตถุดิบดิบที่จะนำมาเตรียม
                </label>
                <select
                  required
                  value={prepLotId}
                  onChange={(e) => setPrepLotId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">-- เลือกล็อตวัตถุดิบ --</option>
                  {rawIngredientLots.map((l) => {
                    const u = unitsMap.get(l.unit_id)?.code ?? "";
                    return (
                      <option key={l.id} value={l.id}>
                        {getItemName("ingredient", l.ingredient_id, null)} •{" "}
                        {l.lot_code} (คงเหลือ{" "}
                        {formatNumber(Number(l.remaining_quantity), 1)} {u} @{" "}
                        {formatBaht(Number(l.unit_cost), 4)}/{u})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  น้ำหนักก่อนเตรียม (Input)
                </label>
                <input
                  type="number"
                  required
                  min={0.001}
                  step="any"
                  placeholder="เช่น 904"
                  value={prepInputQty}
                  onChange={(e) => setPrepInputQty(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  น้ำหนักหลังเตรียม (Output พร้อมใช้)
                </label>
                <input
                  type="number"
                  required
                  min={0.001}
                  step="any"
                  placeholder="เช่น 669"
                  value={prepOutputQty}
                  onChange={(e) => setPrepOutputQty(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  วันหมดอายุของเนื้อพร้อมใช้ (ไม่บังคับ)
                </label>
                <input
                  type="date"
                  value={prepExpiry}
                  onChange={(e) => setPrepExpiry(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  หมายเหตุ (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  placeholder="เช่น ปอกส้มรอบเช้า"
                  value={prepNote}
                  onChange={(e) => setPrepNote(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {/* Live Yield Preview */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center">
              <div className="grid grid-cols-3 gap-4 text-xs">
                <div>
                  <p className="text-emerald-700">Yield % จริง</p>
                  <p className="mt-0.5 text-lg font-bold text-emerald-900">
                    {formatNumber(prepPreview.yieldPct, 2)}%
                  </p>
                </div>
                <div>
                  <p className="text-emerald-700">สูญเสีย (Waste)</p>
                  <p className="mt-0.5 text-lg font-bold text-stone-800">
                    {formatNumber(prepPreview.waste, 1)}
                  </p>
                </div>
                <div>
                  <p className="text-emerald-700">ต้นทุนพร้อมใช้ใหม่</p>
                  <p className="mt-0.5 text-lg font-bold text-emerald-900">
                    {formatBaht(prepPreview.usableUnitCost, 4)}
                  </p>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPrep || !prepLotId}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingPrep ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Scissors className="h-4 w-4" />
                )}
                ยืนยันรอบเตรียม
              </button>
            </div>

            {prepErr && <p className="text-sm text-red-600">{prepErr}</p>}
            {prepMsg && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                {prepMsg}
              </p>
            )}
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              ประวัติรอบเตรียมผลไม้ล่าสุด ({batches.length})
            </h2>
            <div className="mt-4 overflow-x-auto">
              {batches.length === 0 ? (
                <p className="py-6 text-center text-sm text-stone-500">
                  ยังไม่มีประวัติการเตรียมผลไม้
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">วันที่</th>
                      <th className="pb-2.5 pr-4">วัตถุดิบ</th>
                      <th className="pb-2.5 pr-4 text-right">ก่อน → หลังเตรียม</th>
                      <th className="pb-2.5 pr-4 text-center">Yield %</th>
                      <th className="pb-2.5 pr-4 text-right">ต้นทุนพร้อมใช้/หน่วย</th>
                      <th className="pb-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {batches.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-4 text-xs text-stone-600">
                          {formatThaiDate(b.prepared_at)}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-stone-900">
                          {getItemName("ingredient", b.ingredient_id, null)}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-xs text-stone-700">
                          {formatNumber(Number(b.input_quantity), 1)} →{" "}
                          <strong>
                            {formatNumber(Number(b.output_quantity), 1)}
                          </strong>
                        </td>
                        <td className="py-2.5 pr-4 text-center">
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                            {formatNumber(Number(b.yield_percent), 2)}%
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-semibold text-emerald-800">
                          {formatBaht(Number(b.usable_unit_cost), 4)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            disabled={undoingId === b.id}
                            onClick={() => handleUndoPrepBatch(b.id, "prep")}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                          >
                            {undoingId === b.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3 w-3" />
                            )}
                            ยกเลิก &amp; คืนค่า
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Waste Records */}
      {tab === "waste" && (
        <div className="space-y-6">
          <form
            onSubmit={handleRecordWaste}
            className="space-y-4 rounded-xl border border-stone-200 bg-white p-6"
          >
            <h2 className="text-base font-semibold text-stone-900">
              บันทึกของเสีย / หมดอายุ / เสียหาย (Waste Record)
            </h2>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  เลือกล็อตที่เกิดของเสีย
                </label>
                <select
                  required
                  value={wasteLotId}
                  onChange={(e) => setWasteLotId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">-- เลือกล็อตสต็อก --</option>
                  {lots.map((l) => {
                    const u = unitsMap.get(l.unit_id)?.code ?? "";
                    return (
                      <option key={l.id} value={l.id}>
                        {getItemName(
                          l.item_type,
                          l.ingredient_id,
                          l.packaging_item_id
                        )}{" "}
                        • {l.lot_code} (คงเหลือ{" "}
                        {formatNumber(Number(l.remaining_quantity), 1)} {u})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ปริมาณที่ทิ้ง
                </label>
                <input
                  type="number"
                  required
                  min={0.001}
                  step="any"
                  value={wasteQty}
                  onChange={(e) => setWasteQty(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  สาเหตุ
                </label>
                <select
                  value={wasteReason}
                  onChange={(e) =>
                    setWasteReason(e.target.value as WasteReason)
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {(
                    Object.entries(WASTE_REASON_LABELS) as [
                      WasteReason,
                      string,
                    ][]
                  ).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <input
                  type="text"
                  placeholder="หมายเหตุเพิ่มเติม (ไม่บังคับ)"
                  value={wasteNote}
                  onChange={(e) => setWasteNote(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <button
                type="submit"
                disabled={savingWaste || !wasteLotId}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {savingWaste ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                บันทึกตัดของเสีย
              </button>
            </div>

            {wasteErr && <p className="text-sm text-red-600">{wasteErr}</p>}
            {wasteMsg && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                {wasteMsg}
              </p>
            )}
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              ประวัติของเสียล่าสุด ({wasteRecords.length})
            </h2>
            <div className="mt-4 overflow-x-auto">
              {wasteRecords.length === 0 ? (
                <p className="py-6 text-center text-sm text-stone-500">
                  ยังไม่มีประวัติของเสีย
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">วันที่</th>
                      <th className="pb-2.5 pr-4">รายการ</th>
                      <th className="pb-2.5 pr-4">สาเหตุ</th>
                      <th className="pb-2.5 pr-4 text-right">ปริมาณ</th>
                      <th className="pb-2.5 pr-4 text-right">มูลค่าสูญเสีย</th>
                      <th className="pb-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {wasteRecords.map((w) => {
                      const u = unitsMap.get(w.unit_id)?.code ?? "";
                      return (
                        <tr key={w.id}>
                          <td className="py-2.5 pr-4 text-xs text-stone-600">
                            {formatThaiDate(w.recorded_at)}
                          </td>
                          <td className="py-2.5 pr-4 font-medium text-stone-900">
                            {getItemName(
                              w.item_type,
                              w.ingredient_id,
                              w.packaging_item_id
                            )}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-stone-600">
                            {WASTE_REASON_LABELS[w.reason]}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-stone-700">
                            {formatNumber(Number(w.quantity), 2)} {u}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-semibold text-red-600">
                            -{formatBaht(Number(w.total_cost))}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              disabled={undoingId === w.id}
                              onClick={() => handleUndoWaste(w.id, "waste")}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                            >
                              {undoingId === w.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3 w-3" />
                              )}
                              ยกเลิก &amp; คืนค่า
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
      )}

      {/* TAB 4: Stock Movements */}
      {tab === "movements" && (
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                ประวัติการเคลื่อนไหวสต็อกทั้งหมด (Audit Trail)
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                สามารถกดยกเลิกและคืนค่าเดิมได้สำหรับรายการปรับยอดสต็อก, ปอก/เตรียมผลไม้ และบันทึกของเสีย
              </p>
            </div>
          </div>

          {movementErr && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {movementErr}
            </p>
          )}
          {movementMsg && (
            <p className="mt-3 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <Check className="h-4 w-4" />
              {movementMsg}
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            {movements.length === 0 ? (
              <p className="py-8 text-center text-sm text-stone-500">
                ยังไม่มีประวัติการเคลื่อนไหวสต็อก
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                    <th className="pb-2.5 pr-4">วันที่</th>
                    <th className="pb-2.5 pr-4">ประเภท</th>
                    <th className="pb-2.5 pr-4">รายการ</th>
                    <th className="pb-2.5 pr-4 text-right">เปลี่ยนแปลง</th>
                    <th className="pb-2.5 pr-4 text-right">มูลค่า</th>
                    <th className="pb-2.5 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {movements.map((m) => {
                    const u = unitsMap.get(m.unit_id)?.code ?? "";
                    const isPositive = Number(m.quantity_delta) >= 0;
                    const canUndoAdj = m.movement_type === "adjustment" && Boolean(m.lot_id);
                    const canUndoPrep =
                      m.reference_type === "preparation_batch" && Boolean(m.reference_id);
                    const canUndoWaste =
                      m.reference_type === "waste_record" && Boolean(m.reference_id);
                    const canUndo = canUndoAdj || canUndoPrep || canUndoWaste;

                    return (
                      <tr key={m.id}>
                        <td className="py-2.5 pr-4 text-xs text-stone-600">
                          {formatThaiDate(m.created_at)}
                        </td>
                        <td className="py-2.5 pr-4 text-xs font-medium text-stone-700">
                          {MOVEMENT_LABELS[m.movement_type]}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-stone-900">
                          {getItemName(
                            m.item_type,
                            m.ingredient_id,
                            m.packaging_item_id
                          )}
                          {m.note && (
                            <span className="ml-1.5 text-xs font-normal text-stone-400">
                              ({m.note})
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 pr-4 text-right font-semibold ${
                            isPositive ? "text-emerald-700" : "text-red-600"
                          }`}
                        >
                          {isPositive ? "+" : ""}
                          {formatNumber(Number(m.quantity_delta), 2)} {u}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-xs text-stone-700">
                          {formatBaht(Number(m.total_cost))}
                        </td>
                        <td className="py-2.5 text-right">
                          {canUndo ? (
                            <button
                              type="button"
                              disabled={undoingId === m.id}
                              onClick={() => {
                                if (canUndoAdj) {
                                  handleUndoAdjustment(m, "movements");
                                } else if (canUndoPrep && m.reference_id) {
                                  handleUndoPrepBatch(
                                    m.reference_id,
                                    "movements",
                                    m.id
                                  );
                                } else if (canUndoWaste && m.reference_id) {
                                  handleUndoWaste(
                                    m.reference_id,
                                    "movements",
                                    m.id
                                  );
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                            >
                              {undoingId === m.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3 w-3" />
                              )}
                              ยกเลิก &amp; คืนค่า
                            </button>
                          ) : (
                            <span className="text-xs text-stone-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
