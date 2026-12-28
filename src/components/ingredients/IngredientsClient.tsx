"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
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
  Ingredient,
  IngredientCategory,
  InventoryLot,
  Unit,
} from "@/types/database";

interface IngredientsClientProps {
  shopId: string;
  initialCategories: IngredientCategory[];
  units: Unit[];
  initialIngredients: Ingredient[];
  ingredientLots: InventoryLot[];
}

export function IngredientsClient({
  shopId,
  initialCategories,
  units,
  initialIngredients,
  ingredientLots,
}: IngredientsClientProps) {
  const router = useRouter();
  const defaultPurchaseUnit =
    units.find((u) => u.code === "kg")?.id ?? units[0]?.id ?? "";
  const defaultUsageUnit =
    units.find((u) => u.code === "g")?.id ?? units[0]?.id ?? "";

  const [categories, setCategories] =
    useState<IngredientCategory[]>(initialCategories);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [addingCat, setAddingCat] = useState(false);

  const [ingredients, setIngredients] =
    useState<Ingredient[]>(initialIngredients);
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState<string>("all");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [yieldBeforeG, setYieldBeforeG] = useState("");
  const [yieldAfterG, setYieldAfterG] = useState("");
  const [form, setForm] = useState({
    name: "",
    category_id: initialCategories[0]?.id ?? "",
    purchase_unit_id: defaultPurchaseUnit,
    usage_unit_id: defaultUsageUnit,
    minimum_stock: "0",
    default_yield_pct: "100",
    is_perishable: true,
    note: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Optional initial stock purchase on create
  const [addInitialStock, setAddInitialStock] = useState(false);
  const [initQty, setInitQty] = useState("");
  const [initTotalPrice, setInitTotalPrice] = useState("");

  const stockByIngId = useMemo(() => {
    const map = new Map<
      string,
      { remaining: number; fifoUnitCost: number | null }
    >();
    for (const lot of ingredientLots) {
      if (!lot.ingredient_id) continue;
      const rem = Number(lot.remaining_quantity);
      const cost = Number(lot.unit_cost);
      const curr = map.get(lot.ingredient_id) ?? {
        remaining: 0,
        fifoUnitCost: null,
      };
      if (rem > 0) {
        curr.remaining += rem;
        if (curr.fifoUnitCost === null) curr.fifoUnitCost = cost;
      } else if (curr.fifoUnitCost === null) {
        curr.fifoUnitCost = cost;
      }
      map.set(lot.ingredient_id, curr);
    }
    return map;
  }, [ingredientLots]);

  const previewInitUnitCost = useMemo(() => {
    const q = Number(initQty) || 0;
    const p = Number(initTotalPrice) || 0;
    return q > 0 && p >= 0 ? p / q : 0;
  }, [initQty, initTotalPrice]);

  const unitsMap = useMemo(
    () => new Map(units.map((u) => [u.id, u])),
    [units]
  );
  const categoriesMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((item) => {
      const matchCat =
        filterCat === "all" || (item.category_id ?? "") === filterCat;
      const matchQ =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.note ?? "").toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [ingredients, search, filterCat]);

  function resetForm() {
    setEditingId(null);
    setYieldBeforeG("");
    setYieldAfterG("");
    setAddInitialStock(false);
    setInitQty("");
    setInitTotalPrice("");
    setForm({
      name: "",
      category_id: categories[0]?.id ?? "",
      purchase_unit_id: defaultPurchaseUnit,
      usage_unit_id: defaultUsageUnit,
      minimum_stock: "0",
      default_yield_pct: "100",
      is_perishable: true,
      note: "",
    });
    setError(null);
  }

  function startEdit(item: Ingredient) {
    setEditingId(item.id);
    setForm({
      name: item.name,
      category_id: item.category_id ?? "",
      purchase_unit_id: item.purchase_unit_id,
      usage_unit_id: item.usage_unit_id,
      minimum_stock: String(item.minimum_stock),
      default_yield_pct: String(item.default_yield_pct),
      is_perishable: item.is_perishable,
      note: item.note ?? "",
    });
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleAddCategory(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setAddingCat(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data, error: catErr } = await supabase
        .from("ingredient_categories")
        .insert({
          shop_id: shopId,
          name: newCategoryName.trim(),
          sort_order: categories.length + 1,
        })
        .select()
        .single();

      if (catErr) {
        setError(catErr.message);
        return;
      }

      setCategories((prev) => [...prev, data as IngredientCategory]);
      setNewCategoryName("");
    } finally {
      setAddingCat(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const minStock = Number(form.minimum_stock) || 0;
    const yieldPct = Number(form.default_yield_pct);

    if (
      !form.name.trim() ||
      !form.purchase_unit_id ||
      !form.usage_unit_id ||
      Number.isNaN(yieldPct) ||
      yieldPct <= 0 ||
      yieldPct > 100
    ) {
      setError("กรุณากรอกชื่อวัตถุดิบ หน่วยซื้อ/หน่วยใช้ และ Yield % (1–100)");
      setSaving(false);
      return;
    }

    const payload = {
      shop_id: shopId,
      name: form.name.trim(),
      category_id: form.category_id || null,
      purchase_unit_id: form.purchase_unit_id,
      usage_unit_id: form.usage_unit_id,
      minimum_stock: Math.max(0, minStock),
      default_yield_pct: yieldPct,
      is_perishable: form.is_perishable,
      note: form.note.trim() || null,
    };

    try {
      const supabase = createClient();
      if (editingId) {
        const { data, error: upErr } = await supabase
          .from("ingredients")
          .update(payload)
          .eq("id", editingId)
          .select()
          .single();

        if (upErr) {
          setError(upErr.message);
          return;
        }
        setIngredients((prev) =>
          prev.map((row) =>
            row.id === editingId ? (data as Ingredient) : row
          )
        );
        resetForm();
      } else {
        const { data, error: inErr } = await supabase
          .from("ingredients")
          .insert(payload)
          .select()
          .single();

        if (inErr) {
          setError(inErr.message);
          return;
        }
        const created = data as Ingredient;
        setIngredients((prev) => [created, ...prev]);

        if (addInitialStock && Number(initQty) > 0 && Number(initTotalPrice) >= 0) {
          const qty = Number(initQty);
          const total = Number(initTotalPrice);
          const unitPrice = Number((total / qty).toFixed(6));

          const { error: poErr } = await supabase.rpc("create_purchase_atomic", {
            p_shop_id: shopId,
            p_supplier_id: null,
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
                item_type: "ingredient",
                ingredient_id: created.id,
                packaging_item_id: null,
                purchase_unit_id: created.usage_unit_id,
                quantity: qty,
                unit_price: unitPrice,
                expiry_date: null,
              },
            ],
          });

          if (poErr) {
            setError(`เพิ่มชื่อวัตถุดิบแล้ว แต่รับเข้าสต็อกไม่สำเร็จ: ${poErr.message}`);
            return;
          }

          setSuccessMsg(
            `เพิ่ม "${created.name}" และรับเข้าสต็อก ${formatNumber(qty, 0)} ${unitsMap.get(created.usage_unit_id)?.code ?? ""} (ต้นทุน ${formatBaht(unitPrice, 4)}/หน่วย) เรียบร้อยแล้ว`
          );
          resetForm();
          router.refresh();
          return;
        }

        setSuccessMsg(`เพิ่มวัตถุดิบ "${created.name}" เรียบร้อยแล้ว`);
        resetForm();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: Ingredient) {
    const supabase = createClient();
    const next = !item.is_active;
    const { error: err } = await supabase
      .from("ingredients")
      .update({ is_active: next })
      .eq("id", item.id);
    if (!err) {
      setIngredients((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, is_active: next } : r))
      );
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    const supabase = createClient();
    const { error: delErr } = await supabase
      .from("ingredients")
      .delete()
      .eq("id", id);
    if (delErr) {
      setError(
        delErr.code === "23503"
          ? "ไม่สามารถลบได้ เนื่องจากมีเอกสารซื้อ สต็อก หรือสูตรใช้งานวัตถุดิบนี้อยู่ (แนะนำให้กดปิดใช้งานแทน)"
          : delErr.message
      );
      return;
    }
    setIngredients((prev) => prev.filter((r) => r.id !== id));
    if (editingId === id) resetForm();
  }

  const usageUnitCode = unitsMap.get(form.usage_unit_id)?.code ?? "g";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          วัตถุดิบ (Ingredients)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          กำหนดรายการวัตถุดิบ หน่วยซื้อ (เช่น kg) และหน่วยใช้จริงในสูตร (เช่น g) พร้อมจุดเตือนสต็อกต่ำ
        </p>
      </div>

      {/* Add / Edit Ingredient Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-stone-200 bg-white p-6"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900">
            {editingId ? "แก้ไขวัตถุดิบ" : "เพิ่มวัตถุดิบใหม่"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
            >
              <X className="h-3.5 w-3.5" />
              ยกเลิก
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ชื่อวัตถุดิบ
            </label>
            <input
              type="text"
              required
              placeholder="เช่น ส้มสายน้ำผึ้ง, ใบชามะลิ, น้ำเชื่อม"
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
              <option value="">-- ไม่ระบุหมวดหมู่ --</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              หน่วยซื้อ (Purchase Unit)
            </label>
            <select
              value={form.purchase_unit_id}
              onChange={(e) =>
                setForm((f) => ({ ...f, purchase_unit_id: e.target.value }))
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
              หน่วยใช้จริงในสูตร (Usage Unit)
            </label>
            <select
              value={form.usage_unit_id}
              onChange={(e) =>
                setForm((f) => ({ ...f, usage_unit_id: e.target.value }))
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
              สต็อกขั้นต่ำสำหรับแจ้งเตือน ({usageUnitCode})
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={form.minimum_stock}
              onChange={(e) =>
                setForm((f) => ({ ...f, minimum_stock: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              Yield เริ่มต้นโดยประมาณ (%) — เนื้อที่ใช้ได้จริง
            </label>
            <input
              type="number"
              min={1}
              max={100}
              step="0.01"
              value={form.default_yield_pct}
              onChange={(e) =>
                setForm((f) => ({ ...f, default_yield_pct: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 sm:col-span-2 lg:col-span-3">
            <p className="text-xs font-semibold text-emerald-900">
              ตัวช่วยคำนวณ Yield % จากน้ำหนักจริง (ไม่ต้องกดเครื่องคิดเลข)
            </p>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] text-emerald-800">
                  น้ำหนักก่อนปอก (กรัม)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="เช่น 3244"
                  value={yieldBeforeG}
                  onChange={(e) => {
                    const beforeVal = e.target.value;
                    setYieldBeforeG(beforeVal);
                    const b = Number(beforeVal);
                    const a = Number(yieldAfterG);
                    if (b > 0 && a > 0 && a <= b) {
                      setForm((f) => ({
                        ...f,
                        default_yield_pct: ((a / b) * 100).toFixed(2),
                      }));
                    }
                  }}
                  className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-emerald-800">
                  น้ำหนักเนื้อหลังปอก (กรัม)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="เช่น 1780"
                  value={yieldAfterG}
                  onChange={(e) => {
                    const afterVal = e.target.value;
                    setYieldAfterG(afterVal);
                    const b = Number(yieldBeforeG);
                    const a = Number(afterVal);
                    if (b > 0 && a > 0 && a <= b) {
                      setForm((f) => ({
                        ...f,
                        default_yield_pct: ((a / b) * 100).toFixed(2),
                      }));
                    }
                  }}
                  className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div className="flex flex-col justify-center rounded-lg bg-white px-3 py-1.5 text-xs">
                <span className="text-stone-500">Yield % ที่คำนวณได้</span>
                <span className="text-base font-bold text-emerald-800">
                  {form.default_yield_pct}%
                </span>
              </div>
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-stone-700">
              หมายเหตุ (ไม่บังคับ)
            </label>
            <input
              type="text"
              placeholder="เช่น เก็บในตู้แช่ 4°C, ปอกแล้วใช้ภายใน 2 วัน"
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex items-end justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                checked={form.is_perishable}
                onChange={(e) =>
                  setForm((f) => ({ ...f, is_perishable: e.target.checked }))
                }
                className="h-4 w-4 rounded border-stone-300 text-emerald-600"
              />
              ของสด/มีวันหมดอายุ
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : editingId ? (
                <Save className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              {editingId ? "บันทึก" : "เพิ่มวัตถุดิบ"}
            </button>
          </div>
          {!editingId && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:col-span-2 lg:col-span-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-emerald-900">
                <input
                  type="checkbox"
                  checked={addInitialStock}
                  onChange={(e) => setAddInitialStock(e.target.checked)}
                  className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                />
                <PackageCheck className="h-4 w-4" />
                รับเข้าสต็อกล็อตแรกพร้อมใส่ราคาซื้อทันที (ไม่ต้องสลับไปหน้าการซื้อ)
              </label>

              {addInitialStock && (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-emerald-800">
                      ปริมาณที่ซื้อ ({usageUnitCode})
                    </label>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      required={addInitialStock}
                      placeholder="เช่น 400, 904, 3244"
                      value={initQty}
                      onChange={(e) => setInitQty(e.target.value)}
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-emerald-800">
                      ราคารวมที่จ่าย (บาท)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      required={addInitialStock}
                      placeholder="เช่น 131, 61.50"
                      value={initTotalPrice}
                      onChange={(e) => setInitTotalPrice(e.target.value)}
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="flex flex-col justify-center rounded-lg bg-white px-3 py-1.5 text-xs">
                    <span className="text-stone-500">ต้นทุนเฉลี่ยต่อหน่วย</span>
                    <span className="text-base font-bold text-emerald-800">
                      {formatBaht(previewInitUnitCost, 4)} / {usageUnitCode}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {successMsg && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-700">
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
          เพิ่มหมวดหมู่วัตถุดิบ:
        </span>
        <input
          type="text"
          value={newCategoryName}
          onChange={(e) => setNewCategoryName(e.target.value)}
          placeholder="เช่น ผลไม้แช่แข็ง"
          className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs outline-none focus:border-emerald-600"
        />
        <button
          type="submit"
          disabled={addingCat}
          className="rounded-lg bg-stone-900 px-3 py-1 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-60"
        >
          เพิ่มหมวด
        </button>
      </form>

      {/* Table */}
      <div className="rounded-xl border border-stone-200 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาวัตถุดิบ..."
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
              ทั้งหมด ({ingredients.length})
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
          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed border-stone-300 py-10 text-center text-sm text-stone-500">
              ยังไม่มีวัตถุดิบในหมวดนี้ เริ่มเพิ่มวัตถุดิบแรกด้านบนได้เลย
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                  <th className="pb-2.5 pr-4">ชื่อวัตถุดิบ</th>
                  <th className="pb-2.5 pr-4">หมวดหมู่</th>
                  <th className="pb-2.5 pr-4">หน่วยซื้อ → หน่วยใช้</th>
                  <th className="pb-2.5 pr-4 text-right">คงเหลือในสต็อก</th>
                  <th className="pb-2.5 pr-4 text-right">ต้นทุนล่าสุด</th>
                  <th className="pb-2.5 pr-4 text-center">Yield ตั้งต้น</th>
                  <th className="pb-2.5 pr-4 text-center">สถานะ</th>
                  <th className="pb-2.5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filtered.map((item) => {
                  const pUnit = unitsMap.get(item.purchase_unit_id);
                  const uUnit = unitsMap.get(item.usage_unit_id);
                  const cat = item.category_id
                    ? categoriesMap.get(item.category_id)
                    : null;
                  const st = stockByIngId.get(item.id);

                  return (
                    <tr
                      key={item.id}
                      className={item.is_active ? "" : "opacity-50"}
                    >
                      <td className="py-3 pr-4">
                        <p className="font-medium text-stone-900">
                          {item.name}
                        </p>
                        {item.note && (
                          <p className="text-xs text-stone-500">{item.note}</p>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-stone-600">
                        {cat?.name ?? "-"}
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium text-stone-700">
                        {pUnit?.code ?? "?"} → {uUnit?.code ?? "?"}
                      </td>
                      <td className="py-3 pr-4 text-right text-xs text-stone-700">
                        <span className="font-semibold text-stone-900">
                          {formatNumber(st?.remaining ?? 0, 1)}{" "}
                          {uUnit?.code ?? ""}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-right text-xs font-semibold text-emerald-800">
                        {st?.fifoUnitCost !== null &&
                        st?.fifoUnitCost !== undefined
                          ? `${formatBaht(st.fifoUnitCost, 4)}/${uUnit?.code ?? ""}`
                          : "ยังไม่มีราคาซื้อ"}
                      </td>
                      <td className="py-3 pr-4 text-center text-xs">
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                          {formatNumber(Number(item.default_yield_pct), 0)}%
                        </span>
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
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="rounded p-1.5 text-stone-500 hover:bg-red-50 hover:text-red-600"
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
