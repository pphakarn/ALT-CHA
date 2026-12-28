"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Loader2,
  PackageCheck,
  Pencil,
  Plus,
  Save,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { formatBaht, formatNumber } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type {
  InventoryLot,
  PackagingCategory,
  PackagingItem,
  Supplier,
  Unit,
} from "@/types/database";

interface PackagingClientProps {
  shopId: string;
  defaultBottleMl: number;
  initialCategories: PackagingCategory[];
  units: Unit[];
  initialItems: PackagingItem[];
  packagingLots: InventoryLot[];
  suppliers: Supplier[];
}

export function PackagingClient({
  shopId,
  defaultBottleMl,
  initialCategories,
  units,
  initialItems,
  packagingLots,
  suppliers,
}: PackagingClientProps) {
  const router = useRouter();
  const defaultUnitId =
    units.find((u) => u.code === "piece")?.id ??
    units.find((u) => u.code === "bottle")?.id ??
    units[0]?.id ??
    "";

  const [categories, setCategories] =
    useState<PackagingCategory[]>(initialCategories);
  const [newCatName, setNewCatName] = useState("");
  const [items, setItems] = useState<PackagingItem[]>(initialItems);
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState<string>("all");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    category_id: initialCategories[0]?.id ?? "",
    unit_id: defaultUnitId,
    size_ml: "",
    minimum_stock: "50",
    spec_size: "",
    brand_material: "",
    pack_qty_note: "",
    note: "",
  });

  // Optional initial stock purchase on create
  const [addInitialStock, setAddInitialStock] = useState(false);
  const [initQty, setInitQty] = useState("");
  const [initTotalPrice, setInitTotalPrice] = useState("");
  const [initSupplierId, setInitSupplierId] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const unitsMap = useMemo(
    () => new Map(units.map((u) => [u.id, u])),
    [units]
  );
  const categoriesMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  // Stock & FIFO unit cost per packaging item
  const stockByItemId = useMemo(() => {
    const map = new Map<
      string,
      { remaining: number; value: number; fifoUnitCost: number | null }
    >();

    for (const lot of packagingLots) {
      if (!lot.packaging_item_id) continue;
      const rem = Number(lot.remaining_quantity);
      const cost = Number(lot.unit_cost);
      const curr = map.get(lot.packaging_item_id) ?? {
        remaining: 0,
        value: 0,
        fifoUnitCost: null,
      };
      if (rem > 0) {
        curr.remaining += rem;
        curr.value += rem * cost;
        if (curr.fifoUnitCost === null) {
          curr.fifoUnitCost = cost; // oldest active lot (FIFO)
        }
      } else if (curr.fifoUnitCost === null) {
        curr.fifoUnitCost = cost; // fallback to latest known cost
      }
      map.set(lot.packaging_item_id, curr);
    }

    return map;
  }, [packagingLots]);

  const kpis = useMemo(() => {
    let totalValue = 0;
    let lowCount = 0;
    let activeCount = 0;

    for (const item of items) {
      if (item.is_active) activeCount += 1;
      const st = stockByItemId.get(item.id);
      if (st) totalValue += st.value;
      const rem = st?.remaining ?? 0;
      if (
        item.is_active &&
        Number(item.minimum_stock) > 0 &&
        rem < Number(item.minimum_stock)
      ) {
        lowCount += 1;
      }
    }

    return { activeCount, totalValue, lowCount };
  }, [items, stockByItemId]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchCat =
        filterCat === "all" || (item.category_id ?? "") === filterCat;
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.note ?? "").toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [items, search, filterCat]);

  const previewInitUnitCost = useMemo(() => {
    const q = Number(initQty) || 0;
    const p = Number(initTotalPrice) || 0;
    return q > 0 && p >= 0 ? p / q : 0;
  }, [initQty, initTotalPrice]);

  function buildCombinedNote() {
    const parts: string[] = [];
    if (form.spec_size.trim()) parts.push(`ขนาด/สเปก: ${form.spec_size.trim()}`);
    if (form.brand_material.trim())
      parts.push(`ยี่ห้อ/วัสดุ: ${form.brand_material.trim()}`);
    if (form.pack_qty_note.trim())
      parts.push(`บรรจุแพ็ก: ${form.pack_qty_note.trim()}`);
    if (form.note.trim()) parts.push(form.note.trim());
    return parts.length > 0 ? parts.join(" | ") : null;
  }

  function resetForm() {
    setEditingId(null);
    setForm({
      name: "",
      category_id: categories[0]?.id ?? "",
      unit_id: defaultUnitId,
      size_ml: "",
      minimum_stock: "50",
      spec_size: "",
      brand_material: "",
      pack_qty_note: "",
      note: "",
    });
    setAddInitialStock(false);
    setInitQty("");
    setInitTotalPrice("");
    setInitSupplierId("");
    setError(null);
  }

  function startEdit(item: PackagingItem) {
    setEditingId(item.id);
    setForm({
      name: item.name,
      category_id: item.category_id ?? "",
      unit_id: item.unit_id,
      size_ml: item.size_ml !== null ? String(item.size_ml) : "",
      minimum_stock: String(item.minimum_stock),
      spec_size: "",
      brand_material: "",
      pack_qty_note: "",
      note: item.note ?? "",
    });
    setAddInitialStock(false);
    setError(null);
    setSuccessMsg(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleAddCategory(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setError(null);
    const supabase = createClient();
    const { data, error: err } = await supabase
      .from("packaging_categories")
      .insert({
        shop_id: shopId,
        name: newCatName.trim(),
        sort_order: categories.length + 1,
      })
      .select()
      .single();
    if (err) {
      setError(err.message);
      return;
    }
    setCategories((prev) => [...prev, data as PackagingCategory]);
    setNewCatName("");
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    if (!form.name.trim() || !form.unit_id) {
      setError("กรุณากรอกชื่อบรรจุภัณฑ์และหน่วยนับ");
      setSaving(false);
      return;
    }

    const payload = {
      shop_id: shopId,
      name: form.name.trim(),
      category_id: form.category_id || null,
      unit_id: form.unit_id,
      size_ml: form.size_ml.trim() ? Number(form.size_ml) : null,
      minimum_stock: Math.max(0, Number(form.minimum_stock) || 0),
      note: buildCombinedNote(),
    };

    try {
      const supabase = createClient();
      if (editingId) {
        const { data, error: err } = await supabase
          .from("packaging_items")
          .update(payload)
          .eq("id", editingId)
          .select()
          .single();
        if (err) {
          setError(err.message);
          return;
        }
        setItems((prev) =>
          prev.map((r) => (r.id === editingId ? (data as PackagingItem) : r))
        );
        setSuccessMsg(`อัปเดตบรรจุภัณฑ์ "${form.name.trim()}" เรียบร้อยแล้ว`);
        resetForm();
      } else {
        const { data, error: err } = await supabase
          .from("packaging_items")
          .insert(payload)
          .select()
          .single();
        if (err) {
          setError(err.message);
          return;
        }

        const created = data as PackagingItem;
        setItems((prev) => [created, ...prev]);

        // Optionally record initial stock purchase immediately
        if (addInitialStock && Number(initQty) > 0 && Number(initTotalPrice) >= 0) {
          const qty = Number(initQty);
          const total = Number(initTotalPrice);
          const unitPrice = Number((total / qty).toFixed(6));

          const { error: poErr } = await supabase.rpc("create_purchase_atomic", {
            p_shop_id: shopId,
            p_supplier_id: initSupplierId || null,
            p_purchased_at: new Date().toISOString(),
            p_discount_amount: 0,
            p_delivery_fee: 0,
            p_other_cost: 0,
            p_allocation_method: "value",
            p_payment_status: "paid",
            p_payment_channel: "qr_transfer",
            p_note: `รับเข้าสต็อกเริ่มต้น: ${created.name}`,
            p_items: [
              {
                item_type: "packaging",
                ingredient_id: null,
                packaging_item_id: created.id,
                purchase_unit_id: created.unit_id,
                quantity: qty,
                unit_price: unitPrice,
                expiry_date: null,
              },
            ],
          });

          if (poErr) {
            setError(
              `เพิ่มชื่อบรรจุภัณฑ์แล้ว แต่รับเข้าสต็อกไม่สำเร็จ: ${poErr.message}`
            );
            return;
          }

          setSuccessMsg(
            `เพิ่ม "${created.name}" และรับเข้าสต็อก ${formatNumber(qty, 0)} หน่วย (ต้นทุน ${formatBaht(unitPrice, 2)}/หน่วย) เรียบร้อยแล้ว`
          );
          resetForm();
          router.refresh();
          return;
        }

        setSuccessMsg(`เพิ่มบรรจุภัณฑ์ "${created.name}" เรียบร้อยแล้ว`);
        resetForm();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: PackagingItem) {
    const supabase = createClient();
    const next = !item.is_active;
    const { error: err } = await supabase
      .from("packaging_items")
      .update({ is_active: next })
      .eq("id", item.id);
    if (!err) {
      setItems((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, is_active: next } : r))
      );
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("ยืนยันลบบรรจุภัณฑ์รายการนี้?")) return;
    setError(null);
    const supabase = createClient();
    const { error: err } = await supabase
      .from("packaging_items")
      .delete()
      .eq("id", id);
    if (err) {
      setError(
        err.code === "23503"
          ? "ไม่สามารถลบได้ เนื่องจากบรรจุภัณฑ์นี้มีประวัติการซื้อ สต็อก หรือสูตรใช้งานอยู่ (แนะนำให้กดปิดใช้งานแทน)"
          : err.message
      );
      return;
    }
    setItems((prev) => prev.filter((r) => r.id !== id));
    if (editingId === id) resetForm();
  }

  const selectedUnitCode = unitsMap.get(form.unit_id)?.code ?? "piece";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          บรรจุภัณฑ์ (Packaging)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          จัดการรายละเอียดขวด {defaultBottleMl} ml, ฝา, ซีล, สติกเกอร์, ถุงหิ้ว พร้อมติดตามสต็อกคงเหลือและต้นทุนต่อชิ้นล่าสุด
        </p>
      </div>

      {/* KPI Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">
            รายการบรรจุภัณฑ์ที่ใช้งาน
          </p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {kpis.activeCount} รายการ
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-medium text-stone-500">
            มูลค่าสต็อกบรรจุภัณฑ์คงเหลือ
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-800">
            {formatBaht(kpis.totalValue)}
          </p>
        </div>
        <div
          className={`rounded-xl border p-5 ${
            kpis.lowCount > 0
              ? "border-amber-200 bg-amber-50/70"
              : "border-stone-200 bg-white"
          }`}
        >
          <p className="text-xs font-medium text-stone-600">
            บรรจุภัณฑ์ใกล้หมด (ต่ำกว่าขั้นต่ำ)
          </p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {kpis.lowCount} รายการ
          </p>
        </div>
      </div>

      {/* Detailed Add / Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-stone-200 bg-white p-6"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900">
            {editingId ? "แก้ไขรายละเอียดบรรจุภัณฑ์" : "เพิ่มบรรจุภัณฑ์ใหม่"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-100"
            >
              <X className="h-3.5 w-3.5" />
              ยกเลิกแก้ไข
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ชื่อบรรจุภัณฑ์
            </label>
            <input
              type="text"
              required
              placeholder={`เช่น ขวด PET ${defaultBottleMl} ml + ฝา, ถุงหูหิ้วใส 6×14, สติกเกอร์โลโก้`}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              หมวดหมู่
            </label>
            <select
              value={form.category_id}
              onChange={(e) =>
                setForm((f) => ({ ...f, category_id: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="">-- ไม่ระบุ --</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              หน่วยนับที่ใช้ในสูตร
            </label>
            <select
              value={form.unit_id}
              onChange={(e) =>
                setForm((f) => ({ ...f, unit_id: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ปริมาตรขวด/แก้ว (ml — ว่างไว้ถ้าเป็นถุง/สติกเกอร์)
            </label>
            <input
              type="number"
              min={1}
              placeholder={`เช่น ${defaultBottleMl} (ว่างไว้ได้)`}
              value={form.size_ml}
              onChange={(e) =>
                setForm((f) => ({ ...f, size_ml: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              สต็อกขั้นต่ำสำหรับแจ้งเตือน ({selectedUnitCode})
            </label>
            <input
              type="number"
              min={0}
              value={form.minimum_stock}
              onChange={(e) =>
                setForm((f) => ({ ...f, minimum_stock: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          {!editingId && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ขนาด / มิติ (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  placeholder="เช่น 6×14 นิ้ว, 4×4 cm, ปากขวด 30mm"
                  value={form.spec_size}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, spec_size: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ยี่ห้อ / วัสดุ / สี (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  placeholder="เช่น LL Hero, PET ใส, สติกเกอร์ PP กันน้ำ"
                  value={form.brand_material}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, brand_material: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ขนาดแพ็กตอนซื้อ (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  placeholder="เช่น 50 ใบ/แพ็ก, 500g = 100 ใบ, 42 ดวง/แผ่น"
                  value={form.pack_qty_note}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, pack_qty_note: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="mb-1 block text-xs font-medium text-stone-700">
              หมายเหตุ / รายละเอียดเพิ่มเติม (เช่น ลิงก์ร้านที่สั่ง, เงื่อนไขสั่งขั้นต่ำ)
            </label>
            <input
              type="text"
              placeholder="เช่น สั่งจาก Shopee ร้าน A ส่งฟรีเมื่อครบ 2 แพ็ก"
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        {/* Optional: Record initial purchase right away */}
        {!editingId && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-emerald-900">
              <input
                type="checkbox"
                checked={addInitialStock}
                onChange={(e) => setAddInitialStock(e.target.checked)}
                className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
              />
              <PackageCheck className="h-4 w-4" />
              รับเข้าสต็อกล็อตแรกพร้อมบันทึกต้นทุนทันที (ไม่ต้องสลับไปหน้าการซื้อ)
            </label>

            {addInitialStock && (
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] text-emerald-800">
                    จำนวนที่ได้ ({selectedUnitCode})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    required={addInitialStock}
                    placeholder="เช่น 50, 100, 42"
                    value={initQty}
                    onChange={(e) => setInitQty(e.target.value)}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-emerald-800">
                    ราคารวมที่ซื้อ (บาท)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required={addInitialStock}
                    placeholder="เช่น 366, 60, 170"
                    value={initTotalPrice}
                    onChange={(e) => setInitTotalPrice(e.target.value)}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-emerald-800">
                    ผู้จำหน่าย (ไม่บังคับ)
                  </label>
                  <select
                    value={initSupplierId}
                    onChange={(e) => setInitSupplierId(e.target.value)}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                  >
                    <option value="">-- ไม่ระบุ --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col justify-center rounded-lg bg-white px-3 py-1.5 text-xs">
                  <span className="text-stone-500">ต้นทุนเฉลี่ยต่อหน่วย</span>
                  <span className="text-base font-bold text-emerald-800">
                    {formatBaht(previewInitUnitCost, 2)} / {selectedUnitCode}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : editingId ? (
              <Save className="h-4 w-4" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {editingId
              ? "บันทึกการแก้ไข"
              : addInitialStock
                ? "เพิ่มบรรจุภัณฑ์ & รับเข้าสต็อก"
                : "เพิ่มบรรจุภัณฑ์"}
          </button>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {successMsg && (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700">
            <Check className="h-4 w-4" />
            {successMsg}
          </p>
        )}
      </form>

      {/* Quick Category Add */}
      <form
        onSubmit={handleAddCategory}
        className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3"
      >
        <Tag className="h-4 w-4 text-stone-400" />
        <span className="text-xs font-medium text-stone-600">
          เพิ่มหมวดหมู่บรรจุภัณฑ์:
        </span>
        <input
          type="text"
          value={newCatName}
          onChange={(e) => setNewCatName(e.target.value)}
          placeholder="เช่น กล่องเก็บความเย็น, ซีลคอขวด"
          className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs outline-none focus:border-emerald-600"
        />
        <button
          type="submit"
          className="rounded-lg bg-stone-900 px-3 py-1 text-xs font-medium text-white hover:bg-stone-800"
        >
          เพิ่มหมวด
        </button>
      </form>

      {/* Filter & Detailed Packaging Table */}
      <div className="rounded-xl border border-stone-200 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อ ยี่ห้อ หรือขนาด..."
              className="w-full rounded-lg border border-stone-300 py-2 pr-3 pl-9 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCat("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                filterCat === "all"
                  ? "bg-stone-900 text-white"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
            >
              ทั้งหมด ({items.length})
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCat(c.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  filterCat === c.id
                    ? "bg-stone-900 text-white"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          {filteredItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-stone-300 py-10 text-center text-sm text-stone-500">
              ยังไม่มีรายการบรรจุภัณฑ์ในหมวดนี้ ลองเพิ่มขวด {defaultBottleMl} ml, ถุง และสติกเกอร์ด้านบนได้เลย
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                  <th className="pb-2.5 pr-4">ชื่อ &amp; สเปกบรรจุภัณฑ์</th>
                  <th className="pb-2.5 pr-4">หมวดหมู่</th>
                  <th className="pb-2.5 pr-4 text-right">คงเหลือ / ขั้นต่ำ</th>
                  <th className="pb-2.5 pr-4 text-right">ต้นทุนล่าสุด/หน่วย</th>
                  <th className="pb-2.5 pr-4 text-center">สถานะ</th>
                  <th className="pb-2.5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredItems.map((item) => {
                  const u = unitsMap.get(item.unit_id);
                  const c = item.category_id
                    ? categoriesMap.get(item.category_id)
                    : null;
                  const st = stockByItemId.get(item.id);
                  const remaining = st?.remaining ?? 0;
                  const isLow =
                    item.is_active &&
                    Number(item.minimum_stock) > 0 &&
                    remaining < Number(item.minimum_stock);

                  return (
                    <tr
                      key={item.id}
                      className={item.is_active ? "" : "opacity-50"}
                    >
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-stone-900">
                            {item.name}
                          </span>
                          {item.size_ml && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                              {item.size_ml} ml
                            </span>
                          )}
                          {isLow && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              <AlertTriangle className="h-3 w-3" />
                              ใกล้หมด
                            </span>
                          )}
                        </div>
                        {item.note && (
                          <p className="mt-0.5 text-xs text-stone-500">
                            {item.note}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-stone-600">
                        {c?.name ?? "-"}
                      </td>
                      <td className="py-3 pr-4 text-right text-xs">
                        <p className="font-semibold text-stone-900">
                          {formatNumber(remaining, 0)} {u?.code ?? ""}
                        </p>
                        <p className="text-[11px] text-stone-400">
                          ขั้นต่ำ {formatNumber(Number(item.minimum_stock), 0)}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold text-emerald-800">
                        {st?.fifoUnitCost !== null &&
                        st?.fifoUnitCost !== undefined
                          ? `${formatBaht(st.fifoUnitCost, 2)} / ${u?.code ?? ""}`
                          : "-"}
                      </td>
                      <td className="py-3 pr-4 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(item)}
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            item.is_active
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-200 text-stone-600"
                          }`}
                        >
                          {item.is_active ? "ใช้งาน" : "ปิดใช้งาน"}
                        </button>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="rounded p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                            title="แก้ไข"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="rounded p-1.5 text-stone-500 hover:bg-red-50 hover:text-red-600"
                            title="ลบ"
                          >
                            <Trash2 className="h-4 w-4" />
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
  );
}
