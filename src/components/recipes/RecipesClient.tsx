"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Beaker,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CupSoda,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { formatBaht, formatNumber, formatThaiDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type {
  CostingMethod,
  CostSnapshot,
  Ingredient,
  Menu,
  PackagingItem,
  Recipe,
  RecipeItem,
  RecipePackaging,
  Unit,
} from "@/types/database";

interface RecipesClientProps {
  shopId: string;
  defaultBottleMl: number;
  defaultDirectLabor: number;
  defaultOverhead: number;
  costingMethod: CostingMethod;
  ingredients: Ingredient[];
  packagingItems: PackagingItem[];
  units: Unit[];
  menus: Menu[];
  recipes: Recipe[];
  recipeItems: RecipeItem[];
  recipePackaging: RecipePackaging[];
  snapshots: CostSnapshot[];
}

interface DraftLineRow {
  key: string;
  source_type: "ingredient" | "sub_menu";
  source_id: string;
  quantity: string;
  unit_id: string;
}

interface DraftPkgRow {
  key: string;
  packaging_item_id: string;
  quantity: string;
}

export function RecipesClient({
  shopId,
  defaultBottleMl,
  defaultDirectLabor,
  defaultOverhead,
  costingMethod,
  ingredients,
  packagingItems,
  units,
  menus,
  recipes,
  recipeItems,
  recipePackaging,
  snapshots,
}: RecipesClientProps) {
  const router = useRouter();
  const mlUnitId =
    units.find((u) => u.code === "ml")?.id ?? units[0]?.id ?? "";
  const gUnitId =
    units.find((u) => u.code === "g")?.id ?? units[0]?.id ?? "";

  const [tab, setTab] = useState<"menu" | "topping" | "base">("menu");
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [nextVersionLabel, setNextVersionLabel] = useState<number>(1);
  const [menuName, setMenuName] = useState("");
  const [bottleSizeMl, setBottleSizeMl] = useState(String(defaultBottleMl));
  const [yieldQuantity, setYieldQuantity] = useState("1900");
  const [yieldUnitId, setYieldUnitId] = useState(mlUnitId);
  const [directLaborCost, setDirectLaborCost] = useState(
    String(defaultDirectLabor)
  );
  const [overheadCost, setOverheadCost] = useState(String(defaultOverhead));
  const [note, setNote] = useState("");

  const [lineRows, setLineRows] = useState<DraftLineRow[]>([
    {
      key: "row-1",
      source_type: "ingredient",
      source_id: "",
      quantity: "",
      unit_id: gUnitId,
    },
  ]);

  const [pkgRows, setPkgRows] = useState<DraftPkgRow[]>([
    { key: "pkg-1", packaging_item_id: "", quantity: "1" },
  ]);

  const [saving, setSaving] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [expandedMenuId, setExpandedMenuId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const ingredientsMap = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients]
  );
  const unitsMap = useMemo(
    () => new Map(units.map((u) => [u.id, u])),
    [units]
  );

  const baseMenus = useMemo(
    () => menus.filter((m) => m.is_base_recipe),
    [menus]
  );
  const drinkMenus = useMemo(
    () => menus.filter((m) => !m.is_base_recipe && m.category !== "topping"),
    [menus]
  );
  const toppingMenus = useMemo(
    () => menus.filter((m) => !m.is_base_recipe && m.category === "topping"),
    [menus]
  );
  const baseMenusMap = useMemo(
    () => new Map(baseMenus.map((m) => [m.id, m])),
    [baseMenus]
  );

  const recipesByMenu = useMemo(() => {
    const map = new Map<string, Recipe[]>();
    for (const r of recipes) {
      const list = map.get(r.menu_id) ?? [];
      list.push(r);
      map.set(r.menu_id, list);
    }
    return map;
  }, [recipes]);

  const itemsByRecipe = useMemo(() => {
    const map = new Map<string, RecipeItem[]>();
    for (const item of recipeItems) {
      const list = map.get(item.recipe_id) ?? [];
      list.push(item);
      map.set(item.recipe_id, list);
    }
    return map;
  }, [recipeItems]);

  const pkgByRecipe = useMemo(() => {
    const map = new Map<string, RecipePackaging[]>();
    for (const item of recipePackaging) {
      const list = map.get(item.recipe_id) ?? [];
      list.push(item);
      map.set(item.recipe_id, list);
    }
    return map;
  }, [recipePackaging]);

  const snapshotsByMenu = useMemo(() => {
    const map = new Map<string, CostSnapshot[]>();
    for (const snap of snapshots) {
      const list = map.get(snap.menu_id) ?? [];
      list.push(snap);
      map.set(snap.menu_id, list);
    }
    return map;
  }, [snapshots]);

  function resetForm(nextTab = tab) {
    setEditingMenuId(null);
    setNextVersionLabel(1);
    setMenuName("");
    setBottleSizeMl(nextTab === "topping" ? "30" : String(defaultBottleMl));
    setYieldQuantity("1900");
    setYieldUnitId(mlUnitId);
    setDirectLaborCost(
      nextTab === "base" || nextTab === "topping" ? "0" : String(defaultDirectLabor)
    );
    setOverheadCost(
      nextTab === "base" || nextTab === "topping" ? "0" : String(defaultOverhead)
    );
    setNote("");
    setLineRows([
      {
        key: `row-${Date.now()}`,
        source_type: "ingredient",
        source_id: "",
        quantity: "",
        unit_id: gUnitId,
      },
    ]);
    setPkgRows([
      { key: `pkg-${Date.now()}`, packaging_item_id: "", quantity: "1" },
    ]);
    setError(null);
  }

  function switchTab(nextTab: "menu" | "topping" | "base") {
    setTab(nextTab);
    setSuccessMsg(null);
    resetForm(nextTab);
  }

  function startNewVersion(menu: Menu) {
    const nextTab: "menu" | "topping" | "base" = menu.is_base_recipe
      ? "base"
      : menu.category === "topping"
        ? "topping"
        : "menu";
    setTab(nextTab);
    const menuRecipes = recipesByMenu.get(menu.id) ?? [];
    const activeRecipe =
      menuRecipes.find((r) => r.status === "active") ?? menuRecipes[0];
    const maxVer = menuRecipes.reduce((m, r) => Math.max(m, r.version), 0);

    setEditingMenuId(menu.id);
    setNextVersionLabel(maxVer + 1);
    setMenuName(menu.name);
    setBottleSizeMl(String(menu.bottle_size_ml));
    setYieldQuantity(String(menu.yield_quantity || 1900));
    setYieldUnitId(menu.yield_unit_id ?? mlUnitId);
    setDirectLaborCost(
      String(activeRecipe?.direct_labor_cost ?? (nextTab === "base" ? 0 : defaultDirectLabor))
    );
    setOverheadCost(
      String(activeRecipe?.overhead_cost ?? (nextTab === "base" ? 0 : defaultOverhead))
    );
    setNote("");

    if (activeRecipe) {
      const existingIng = itemsByRecipe.get(activeRecipe.id) ?? [];
      setLineRows(
        existingIng.length > 0
          ? existingIng.map((it) => ({
              key: it.id,
              source_type: it.sub_menu_id ? "sub_menu" : "ingredient",
              source_id: it.sub_menu_id ?? it.ingredient_id ?? "",
              quantity: String(it.quantity),
              unit_id: it.unit_id,
            }))
          : [
              {
                key: `row-${Date.now()}`,
                source_type: "ingredient",
                source_id: "",
                quantity: "",
                unit_id: gUnitId,
              },
            ]
      );

      const existingPkg = pkgByRecipe.get(activeRecipe.id) ?? [];
      setPkgRows(
        existingPkg.length > 0
          ? existingPkg.map((pk) => ({
              key: pk.id,
              packaging_item_id: pk.packaging_item_id,
              quantity: String(pk.quantity),
            }))
          : [{ key: `pkg-${Date.now()}`, packaging_item_id: "", quantity: "1" }]
      );
    }

    setError(null);
    setSuccessMsg(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startDuplicateMenu(menu: Menu) {
    const nextTab: "menu" | "topping" | "base" = menu.is_base_recipe
      ? "base"
      : menu.category === "topping"
        ? "topping"
        : "menu";
    setTab(nextTab);
    const menuRecipes = recipesByMenu.get(menu.id) ?? [];
    const activeRecipe =
      menuRecipes.find((r) => r.status === "active") ?? menuRecipes[0];

    setEditingMenuId(null);
    setNextVersionLabel(1);
    setMenuName(`${menu.name} (สำเนา)`);
    setBottleSizeMl(String(menu.bottle_size_ml));
    setYieldQuantity(String(menu.yield_quantity || 1900));
    setYieldUnitId(menu.yield_unit_id ?? mlUnitId);
    setDirectLaborCost(
      String(
        activeRecipe?.direct_labor_cost ??
          (nextTab === "base" ? 0 : defaultDirectLabor)
      )
    );
    setOverheadCost(
      String(
        activeRecipe?.overhead_cost ??
          (nextTab === "base" ? 0 : defaultOverhead)
      )
    );
    setNote("");

    if (activeRecipe) {
      const existingIng = itemsByRecipe.get(activeRecipe.id) ?? [];
      setLineRows(
        existingIng.length > 0
          ? existingIng.map((it, idx) => ({
              key: `copy-ing-${Date.now()}-${idx}`,
              source_type: it.sub_menu_id ? "sub_menu" : "ingredient",
              source_id: it.sub_menu_id ?? it.ingredient_id ?? "",
              quantity: String(it.quantity),
              unit_id: it.unit_id,
            }))
          : [
              {
                key: `row-${Date.now()}`,
                source_type: "ingredient",
                source_id: "",
                quantity: "",
                unit_id: gUnitId,
              },
            ]
      );

      const existingPkg = pkgByRecipe.get(activeRecipe.id) ?? [];
      setPkgRows(
        existingPkg.length > 0
          ? existingPkg.map((pk, idx) => ({
              key: `copy-pkg-${Date.now()}-${idx}`,
              packaging_item_id: pk.packaging_item_id,
              quantity: String(pk.quantity),
            }))
          : [{ key: `pkg-${Date.now()}`, packaging_item_id: "", quantity: "1" }]
      );
    }

    setError(null);
    setSuccessMsg(
      `คัดลอกส่วนผสมและบรรจุภัณฑ์จาก "${menu.name}" เรียบร้อยแล้ว — เปลี่ยนชื่อเมนูและปรับส่วนผสมด้านบนได้เลย`
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSaveVersion(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    const isBase = tab === "base";
    const isTopping = tab === "topping";

    const validItems = lineRows
      .filter((r) => r.source_id && Number(r.quantity) > 0 && r.unit_id)
      .map((r) => ({
        ingredient_id: r.source_type === "ingredient" ? r.source_id : null,
        sub_menu_id: r.source_type === "sub_menu" ? r.source_id : null,
        quantity: Number(r.quantity),
        unit_id: r.unit_id,
      }));

    const validPkg = isBase
      ? []
      : pkgRows
          .filter((r) => r.packaging_item_id && Number(r.quantity) > 0)
          .map((r) => ({
            packaging_item_id: r.packaging_item_id,
            quantity: Number(r.quantity),
          }));

    if (!menuName.trim() || validItems.length === 0) {
      setError("กรุณากรอกชื่อและเพิ่มส่วนผสมอย่างน้อย 1 รายการ");
      setSaving(false);
      return;
    }

    try {
      const supabase = createClient();
      const { data: savedRecipeId, error: rpcErr } = await supabase.rpc(
        "save_recipe_version_atomic",
        {
          p_shop_id: shopId,
          p_menu_id: editingMenuId,
          p_menu_name: menuName.trim(),
          p_bottle_size_ml: isBase
            ? Math.max(1, Math.round(Number(yieldQuantity) || 1900))
            : isTopping
              ? Math.max(1, Math.round(Number(bottleSizeMl) || 30))
              : Math.max(1, Math.round(Number(bottleSizeMl) || 380)),
          p_direct_labor_cost: isBase
            ? 0
            : Math.max(0, Number(directLaborCost) || 0),
          p_overhead_cost: isBase ? 0 : Math.max(0, Number(overheadCost) || 0),
          p_note: note.trim() || null,
          p_items: validItems,
          p_packaging: validPkg,
          p_is_base_recipe: isBase,
          p_yield_quantity: isBase
            ? Math.max(0.001, Number(yieldQuantity) || 1900)
            : 1,
          p_yield_unit_id: isBase ? yieldUnitId || mlUnitId : null,
        }
      );

      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }

      // Persist menu category ('drink' vs 'topping') for sellable menus
      if (!isBase) {
        let targetMenuId = editingMenuId;
        if (!targetMenuId && savedRecipeId) {
          const { data: recRow } = await supabase
            .from("recipes")
            .select("menu_id")
            .eq("id", savedRecipeId)
            .single();
          targetMenuId = recRow?.menu_id ?? null;
        }
        if (targetMenuId) {
          const { error: catErr } = await supabase
            .from("menus")
            .update({ category: isTopping ? "topping" : "drink" })
            .eq("id", targetMenuId)
            .eq("shop_id", shopId);
          if (catErr) {
            setError(
              `บันทึกสูตรแล้ว แต่อัปเดตหมวดท็อปปิ้งไม่สำเร็จ (กรุณารัน migration 009_menu_category.sql ใน Supabase): ${catErr.message}`
            );
            return;
          }
        }
      }

      setSuccessMsg(
        isBase
          ? `บันทึกสูตรเบส "${menuName.trim()}" เรียบร้อยแล้ว — สามารถนำไปเลือกใส่ในเมนูขายจริงเป็น ml ได้ทันที`
          : isTopping
            ? editingMenuId
              ? `บันทึกสูตรท็อปปิ้ง "${menuName.trim()}" Version ${nextVersionLabel} เรียบร้อยแล้ว`
              : `สร้างท็อปปิ้ง "${menuName.trim()}" Version 1 และคำนวณต้นทุนต่อเสิร์ฟเรียบร้อยแล้ว`
            : editingMenuId
              ? `บันทึกสูตร "${menuName.trim()}" Version ${nextVersionLabel} และเก็บ Cost Snapshot เรียบร้อยแล้ว`
              : `สร้างเมนู "${menuName.trim()}" Version 1 และคำนวณต้นทุน FIFO (Auto-Yield) เรียบร้อยแล้ว`
      );
      resetForm(tab);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleRecaptureCost(recipeId: string) {
    setRefreshingId(recipeId);
    setError(null);
    setSuccessMsg(null);
    try {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc(
        "capture_recipe_cost_snapshot",
        {
          p_shop_id: shopId,
          p_recipe_id: recipeId,
        }
      );
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      setSuccessMsg("อัปเดต Cost Snapshot จากต้นทุนล็อตล่าสุดเรียบร้อยแล้ว");
      router.refresh();
    } finally {
      setRefreshingId(null);
    }
  }

  const displayedMenus =
    tab === "base" ? baseMenus : tab === "topping" ? toppingMenus : drinkMenus;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            เมนูและสูตร (Recipes &amp; Base Tea)
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            สร้างสูตรเบสน้ำชา (เช่น 1 หม้อได้ 1,900 ml) แล้วนำไปใส่ในเมนูขวด{" "}
            {defaultBottleMl} ml • คำนวณต้นทุน{" "}
            <strong>
              {costingMethod === "fifo" ? "FIFO + Auto-Yield" : "Weighted Average"}
            </strong>
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg bg-stone-200/70 p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => switchTab("menu")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition ${
              tab === "menu"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <CupSoda className="h-4 w-4" />
            เมนูเครื่องดื่ม ({drinkMenus.length})
          </button>
          <button
            type="button"
            onClick={() => switchTab("topping")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition ${
              tab === "topping"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Sparkles className="h-4 w-4" />
            ท็อปปิ้ง ({toppingMenus.length})
          </button>
          <button
            type="button"
            onClick={() => switchTab("base")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition ${
              tab === "base"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Beaker className="h-4 w-4" />
            สูตรเบสน้ำชา ({baseMenus.length})
          </button>
        </div>
      </div>

      {ingredients.length === 0 && (
        <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            ยังไม่มีวัตถุดิบในระบบ กรุณาเพิ่มวัตถุดิบและบันทึกการซื้อก่อนสร้างสูตร
          </span>
          <Link
            href="/ingredients"
            className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            ไปเพิ่มวัตถุดิบ
          </Link>
        </div>
      )}

      {/* Recipe Builder Form */}
      <form
        onSubmit={handleSaveVersion}
        className="space-y-5 rounded-xl border border-stone-200 bg-white p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {tab === "base" ? (
              <Beaker className="h-5 w-5 text-emerald-600" />
            ) : tab === "topping" ? (
              <Sparkles className="h-5 w-5 text-amber-500" />
            ) : (
              <CupSoda className="h-5 w-5 text-emerald-600" />
            )}
            <h2 className="text-base font-semibold text-stone-900">
              {editingMenuId
                ? `ออกสูตรใหม่ (Version ${nextVersionLabel})`
                : tab === "base"
                  ? "สร้างสูตรเบสน้ำชา (เช่น ต้ม 1 หม้อได้ 1,900 ml)"
                  : tab === "topping"
                    ? "สร้างรายการท็อปปิ้งใหม่ (เช่น ไข่มุก, บุก, เจลลี่)"
                    : "สร้างเมนูเครื่องดื่มใหม่ (Version 1)"}
            </h2>
          </div>
          {editingMenuId && (
            <button
              type="button"
              onClick={() => resetForm()}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-100"
            >
              <X className="h-3.5 w-3.5" />
              ยกเลิก
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-stone-700">
              {tab === "base"
                ? "ชื่อสูตรเบสน้ำชา"
                : tab === "topping"
                  ? "ชื่อท็อปปิ้ง"
                  : "ชื่อเมนูขาย"}
            </label>
            <input
              type="text"
              required
              placeholder={
                tab === "base"
                  ? "เช่น น้ำชาเบส 1 หม้อ, น้ำชามะลิเบส"
                  : tab === "topping"
                    ? "เช่น บุกบราวน์ชูการ์, เจลลี่น้ำผึ้ง, ไข่มุก, ครีมชีส"
                    : "เช่น ชาส้มสด, ชาแตงโม, ชาเสาวรส"
              }
              value={menuName}
              onChange={(e) => setMenuName(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          {tab === "base" ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ต้ม 1 สูตรได้ปริมาณรวม
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step="any"
                  placeholder="1900"
                  value={yieldQuantity}
                  onChange={(e) => setYieldQuantity(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  หน่วยที่ได้
                </label>
                <select
                  value={yieldUnitId}
                  onChange={(e) => setYieldUnitId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  {tab === "topping" ? "ปริมาณต่อเสิร์ฟ (g / ml)" : "ขนาดขวด (ml)"}
                </label>
                <input
                  type="number"
                  required
                  min={tab === "topping" ? 1 : 50}
                  value={bottleSizeMl}
                  onChange={(e) => setBottleSizeMl(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  หมายเหตุสูตร (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  placeholder="เช่น หวานปกติ"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </>
          )}
        </div>

        {/* Ingredients / Base Recipes List */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-semibold text-stone-700">
              {tab === "base"
                ? "ส่วนผสมในการต้ม 1 หม้อ (เช่น ใบชา 20 g, น้ำดื่ม 1600 ml, น้ำแข็ง 400 g)"
                : tab === "topping"
                  ? "1. วัตถุดิบที่ใช้ต่อ 1 เสิร์ฟท็อปปิ้ง (เช่น บุก 30 g, น้ำเชื่อม 10 ml)"
                  : "1. วัตถุดิบ & สูตรเบสน้ำชาที่ใช้ต่อ 1 ขวด (ใส่ปริมาณเนื้อผลไม้จริงได้เลย ระบบคิด Auto-Yield ให้)"}
            </label>
            <button
              type="button"
              onClick={() =>
                setLineRows((prev) => [
                  ...prev,
                  {
                    key: `row-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    source_type: "ingredient",
                    source_id: "",
                    quantity: "",
                    unit_id: gUnitId,
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200"
            >
              <Plus className="h-3.5 w-3.5" />
              เพิ่มส่วนผสม
            </button>
          </div>

          <div className="space-y-2">
            {lineRows.map((row) => {
              const selectValue = row.source_id
                ? `${row.source_type}:${row.source_id}`
                : "";

              return (
                <div
                  key={row.key}
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/60 p-2"
                >
                  <select
                    value={selectValue}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        setLineRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key ? { ...r, source_id: "" } : r
                          )
                        );
                        return;
                      }
                      const [type, id] = val.split(":") as [
                        "ingredient" | "sub_menu",
                        string,
                      ];
                      let nextUnit = row.unit_id;
                      if (type === "ingredient") {
                        nextUnit =
                          ingredientsMap.get(id)?.usage_unit_id ?? gUnitId;
                      } else {
                        nextUnit =
                          baseMenusMap.get(id)?.yield_unit_id ?? mlUnitId;
                      }
                      setLineRows((prev) =>
                        prev.map((r) =>
                          r.key === row.key
                            ? {
                                ...r,
                                source_type: type,
                                source_id: id,
                                unit_id: nextUnit,
                              }
                            : r
                        )
                      );
                    }}
                    className="col-span-6 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  >
                    <option value="">-- เลือกวัตถุดิบ / สูตรเบส --</option>
                    {(tab === "menu" || tab === "topping") && baseMenus.length > 0 && (
                      <optgroup label="สูตรเบสน้ำชา (ใส่เป็น ml ได้เลย)">
                        {baseMenus.map((bm) => (
                          <option key={bm.id} value={`sub_menu:${bm.id}`}>
                            [เบส] {bm.name} (
                            {formatNumber(Number(bm.yield_quantity), 0)}{" "}
                            {unitsMap.get(bm.yield_unit_id ?? "")?.code ?? "ml"})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="วัตถุดิบในคลัง">
                      {ingredients.map((i) => (
                        <option key={i.id} value={`ingredient:${i.id}`}>
                          {i.name}
                          {Number(i.default_yield_pct) < 100
                            ? ` (Yield ${Number(i.default_yield_pct)}%)`
                            : ""}
                        </option>
                      ))}
                    </optgroup>
                  </select>

                  <input
                    type="number"
                    min={0.001}
                    step="any"
                    placeholder="ปริมาณ"
                    value={row.quantity}
                    onChange={(e) =>
                      setLineRows((prev) =>
                        prev.map((r) =>
                          r.key === row.key
                            ? { ...r, quantity: e.target.value }
                            : r
                        )
                      )
                    }
                    className="col-span-3 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />

                  <select
                    value={row.unit_id}
                    onChange={(e) =>
                      setLineRows((prev) =>
                        prev.map((r) =>
                          r.key === row.key
                            ? { ...r, unit_id: e.target.value }
                            : r
                        )
                      )
                    }
                    className="col-span-2 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </select>

                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setLineRows((prev) =>
                          prev.length <= 1
                            ? prev
                            : prev.filter((r) => r.key !== row.key)
                        )
                      }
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

        {/* Packaging & Labor/Overhead (Sellable Menus & Toppings) */}
        {tab !== "base" && (
          <>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-700">
                  {tab === "topping"
                    ? "2. บรรจุภัณฑ์เสริม เช่น ถ้วยแยกท็อปปิ้ง (ไม่บังคับ)"
                    : "2. บรรจุภัณฑ์ที่ใช้ต่อ 1 ขวด (ขวด, ฝา, ซีล, ฉลาก, ถุง)"}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setPkgRows((prev) => [
                      ...prev,
                      {
                        key: `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        packaging_item_id: "",
                        quantity: "1",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มบรรจุภัณฑ์
                </button>
              </div>

              <div className="space-y-2">
                {pkgRows.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/60 p-2"
                  >
                    <select
                      value={row.packaging_item_id}
                      onChange={(e) =>
                        setPkgRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key
                              ? { ...r, packaging_item_id: e.target.value }
                              : r
                          )
                        )
                      }
                      className="col-span-8 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    >
                      <option value="">-- เลือกบรรจุภัณฑ์ (ไม่บังคับ) --</option>
                      {packagingItems.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      placeholder="จำนวน"
                      value={row.quantity}
                      onChange={(e) =>
                        setPkgRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key
                              ? { ...r, quantity: e.target.value }
                              : r
                          )
                        )
                      }
                      className="col-span-3 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />

                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setPkgRows((prev) =>
                            prev.length <= 1
                              ? prev
                              : prev.filter((r) => r.key !== row.key)
                          )
                        }
                        className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-4 border-t border-stone-100 pt-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  {tab === "topping"
                    ? "3. ค่าแรงทางตรง (บาท/เสิร์ฟ)"
                    : "3. ค่าแรงทางตรง (บาท/ขวด)"}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={directLaborCost}
                  onChange={(e) => setDirectLaborCost(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  {tab === "topping"
                    ? "4. ค่าใช้จ่ายการผลิต/Overhead (บาท/เสิร์ฟ)"
                    : "4. ค่าใช้จ่ายการผลิต/Overhead (บาท/ขวด)"}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={overheadCost}
                  onChange={(e) => setOverheadCost(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {editingMenuId
                    ? `บันทึก Version ${nextVersionLabel}`
                    : tab === "topping"
                      ? "บันทึกท็อปปิ้ง & คำนวณต้นทุน"
                      : "บันทึกเมนู & คำนวณต้นทุน"}
                </button>
              </div>
            </div>
          </>
        )}

        {tab === "base" && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              บันทึกสูตรเบสน้ำชา
            </button>
          </div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
        {successMsg && (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700">
            <Check className="h-4 w-4" />
            {successMsg}
          </p>
        )}
      </form>

      {/* Saved Menus / Base Recipes List */}
      <div className="space-y-4">
        <h2 className="text-base font-semibold text-stone-900">
          {tab === "base"
            ? `รายการสูตรเบสน้ำชาทั้งหมด (${displayedMenus.length})`
            : tab === "topping"
              ? `รายการท็อปปิ้งและต้นทุนต่อเสิร์ฟ (${displayedMenus.length})`
              : `รายการเมนูเครื่องดื่มและต้นทุนต่อขวดล่าสุด (${displayedMenus.length})`}
        </h2>

        {displayedMenus.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-300 bg-white py-10 text-center text-sm text-stone-500">
            {tab === "base"
              ? "ยังไม่มีสูตรเบสน้ำชา ลองสร้างสูตรต้มน้ำชา 1 หม้อ (เช่น ใบชา 20 g = 1,900 ml) ด้านบนได้เลย"
              : tab === "topping"
                ? "ยังไม่มีรายการท็อปปิ้ง ลองสร้างท็อปปิ้งแรก (เช่น บุกบราวน์ชูการ์, ไข่มุก, เจลลี่) ด้านบนได้เลย"
                : `ยังไม่มีเมนูที่สร้างไว้ ลองสร้างเมนูแรกขนาด ${defaultBottleMl} ml ด้านบนได้เลย`}
          </div>
        ) : (
          displayedMenus.map((menu) => {
            const menuRecipes = recipesByMenu.get(menu.id) ?? [];
            const activeRecipe =
              menuRecipes.find((r) => r.status === "active") ?? menuRecipes[0];
            const menuSnapshots = snapshotsByMenu.get(menu.id) ?? [];
            const latestSnap = menuSnapshots[0];
            const isExpanded = expandedMenuId === menu.id;
            const yieldUnitCode =
              unitsMap.get(menu.yield_unit_id ?? "")?.code ?? "ml";
            const perYieldCost =
              menu.is_base_recipe && Number(menu.yield_quantity) > 0 && latestSnap
                ? Number(latestSnap.total_unit_cost) / Number(menu.yield_quantity)
                : 0;
            const zeroCostItems = [
              ...(latestSnap?.breakdown?.ingredients ?? []),
              ...(latestSnap?.breakdown?.packaging ?? []),
            ]
              .filter((x) => Number(x.unit_cost) === 0)
              .map((x) => x.name);

            return (
              <div
                key={menu.id}
                className="rounded-xl border border-stone-200 bg-white p-5"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-stone-900">
                        {menu.name}
                      </h3>
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
                        {menu.is_base_recipe
                          ? `ได้ ${formatNumber(Number(menu.yield_quantity), 0)} ${yieldUnitCode}`
                          : menu.category === "topping"
                            ? `ท็อปปิ้ง • ${menu.bottle_size_ml} g/ml`
                            : `${menu.bottle_size_ml} ml`}
                      </span>
                      {activeRecipe && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                          สูตร v{activeRecipe.version}
                        </span>
                      )}
                    </div>

                    {latestSnap && !menu.is_base_recipe && (
                      <p className="mt-1.5 text-xs text-stone-600">
                        วัตถุดิบ {formatBaht(Number(latestSnap.ingredient_cost))}{" "}
                        + บรรจุภัณฑ์{" "}
                        {formatBaht(Number(latestSnap.packaging_cost))} +
                        ค่าแรง {formatBaht(Number(latestSnap.direct_labor_cost))}{" "}
                        + Overhead{" "}
                        {formatBaht(Number(latestSnap.overhead_cost))}
                      </p>
                    )}

                    {latestSnap && menu.is_base_recipe && (
                      <p className="mt-1.5 text-xs text-stone-600">
                        ต้นทุนรวมทั้งหม้อ{" "}
                        <strong>
                          {formatBaht(Number(latestSnap.total_unit_cost))}
                        </strong>{" "}
                        • เฉลี่ย{" "}
                        <strong className="text-emerald-800">
                          {formatBaht(perYieldCost, 4)} / {yieldUnitCode}
                        </strong>
                      </p>
                    )}

                    {zeroCostItems.length > 0 && (
                      <p className="mt-1.5 text-xs font-medium text-amber-700">
                        ⚠️ ยังไม่มีราคาซื้อในสต็อกสำหรับ:{" "}
                        {zeroCostItems.join(", ")} —{" "}
                        <Link
                          href="/purchases"
                          className="underline hover:text-amber-900"
                        >
                          ไปบันทึกรับซื้อที่หน้า การซื้อ
                        </Link>{" "}
                        แล้วกลับมากด &quot;อัปเดตต้นทุน&quot;
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {latestSnap && (
                      <div className="text-right">
                        <p className="text-[11px] text-stone-500">
                          {menu.is_base_recipe
                            ? `ต้นทุน / 100 ${yieldUnitCode}`
                            : "ต้นทุนรวมต่อขวด"}
                        </p>
                        <p className="text-xl font-bold text-emerald-800">
                          {menu.is_base_recipe
                            ? formatBaht(perYieldCost * 100, 2)
                            : formatBaht(Number(latestSnap.total_unit_cost))}
                        </p>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      {activeRecipe && (
                        <button
                          type="button"
                          onClick={() => handleRecaptureCost(activeRecipe.id)}
                          disabled={refreshingId === activeRecipe.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              refreshingId === activeRecipe.id
                                ? "animate-spin"
                                : ""
                            }`}
                          />
                          อัปเดตต้นทุน
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => startDuplicateMenu(menu)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                        title="คัดลอกส่วนผสมและบรรจุภัณฑ์ไปสร้างเมนูใหม่"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        คัดลอกสูตร
                      </button>

                      <button
                        type="button"
                        onClick={() => startNewVersion(menu)}
                        className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                      >
                        ออก Version ใหม่
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMenuId(isExpanded ? null : menu.id)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
                      >
                        <History className="h-3.5 w-3.5" />
                        รายละเอียด
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {isExpanded && latestSnap && (
                  <div className="mt-4 space-y-4 border-t border-stone-100 pt-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="rounded-lg bg-stone-50 p-3 text-xs">
                        <p className="font-semibold text-stone-800">
                          รายละเอียดวัตถุดิบ &amp; สูตรเบส
                        </p>
                        <div className="mt-2 space-y-1">
                          {(latestSnap.breakdown?.ingredients ?? []).map(
                            (item, i) => (
                              <div
                                key={i}
                                className="flex justify-between text-stone-600"
                              >
                                <span>
                                  {item.name} ({formatNumber(item.quantity, 1)}{" "}
                                  {item.unit_code})
                                </span>
                                <span className="font-medium text-stone-900">
                                  {formatBaht(item.line_cost)}
                                </span>
                              </div>
                            )
                          )}
                        </div>
                      </div>

                      {!menu.is_base_recipe && (
                        <div className="rounded-lg bg-stone-50 p-3 text-xs">
                          <p className="font-semibold text-stone-800">
                            รายละเอียดบรรจุภัณฑ์
                          </p>
                          <div className="mt-2 space-y-1">
                            {(latestSnap.breakdown?.packaging ?? []).length ===
                            0 ? (
                              <p className="text-stone-400">
                                ไม่ได้ผูกบรรจุภัณฑ์ในสูตรนี้
                              </p>
                            ) : (
                              (latestSnap.breakdown?.packaging ?? []).map(
                                (item, i) => (
                                  <div
                                    key={i}
                                    className="flex justify-between text-stone-600"
                                  >
                                    <span>
                                      {item.name} ×{" "}
                                      {formatNumber(item.quantity, 1)}{" "}
                                      {item.unit_code}
                                    </span>
                                    <span className="font-medium text-stone-900">
                                      {formatBaht(item.line_cost)}
                                    </span>
                                  </div>
                                )
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="text-xs text-stone-500">
                      อัปเดต Cost Snapshot ล่าสุด:{" "}
                      {formatThaiDate(latestSnap.captured_at)} (มีประวัติทั้งหมด{" "}
                      {menuSnapshots.length} รายการ)
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
