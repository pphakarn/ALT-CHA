import { AppShell } from "@/components/AppShell";
import { SalesClient } from "@/components/sales/SalesClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  CashTransaction,
  DailyClosing,
  Expense,
  Menu,
  PlatformSettlement,
  Sale,
  SaleFee,
  SaleItem,
  WasteRecord,
} from "@/types/database";

export default async function SalesPage() {
  const { supabase, user, shop, settings, schemaError } =
    await requireOwnerShop();

  if (schemaError || !shop || !settings) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  async function fetchAll<T>(
    table: string,
    selectCols: string,
    orderCol?: string,
    ascending = false
  ): Promise<T[]> {
    const pageSize = 1000;
    const all: T[] = [];
    let from = 0;
    while (true) {
      let query = supabase
        .from(table)
        .select(selectCols)
        .eq("shop_id", shop!.id)
        .range(from, from + pageSize - 1);
      if (orderCol) {
        query = query.order(orderCol, { ascending });
      }
      const { data, error } = await query;
      if (error || !data || data.length === 0) break;
      all.push(...(data as T[]));
      if (data.length < pageSize) break;
      from += pageSize;
    }
    return all;
  }

  const [
    { data: menus },
    sales,
    saleItems,
    saleFees,
    expenses,
    cashTx,
    settlements,
    wasteRecords,
    { data: dailyClosings },
    purchaseItems,
    { data: ingredients },
    { data: packagingItems },
  ] = await Promise.all([
    supabase
      .from("menus")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_active", true)
      .eq("is_base_recipe", false)
      .order("name", { ascending: true }),
    fetchAll<Sale>("sales", "*", "sold_at", false),
    fetchAll<SaleItem>("sale_items", "*", "created_at", false),
    fetchAll<SaleFee>("sale_fees", "*"),
    fetchAll<Expense>("expenses", "*", "expense_date", false),
    fetchAll<CashTransaction>("cash_transactions", "*", "occurred_at", false),
    fetchAll<PlatformSettlement>(
      "platform_settlements",
      "*",
      "period_end",
      false
    ),
    fetchAll<WasteRecord>("waste_records", "*", "recorded_at", false),
    supabase
      .from("daily_closings")
      .select("*")
      .eq("shop_id", shop.id)
      .order("closing_date", { ascending: false })
      .limit(90),
    fetchAll<{
      purchase_id: string;
      ingredient_id: string | null;
      packaging_item_id: string | null;
    }>("purchase_items", "purchase_id, ingredient_id, packaging_item_id"),
    supabase.from("ingredients").select("id, name").eq("shop_id", shop.id),
    supabase.from("packaging_items").select("id, name").eq("shop_id", shop.id),
  ]);

  const ingNameMap = new Map(
    (ingredients ?? []).map((i: { id: string; name: string }) => [i.id, i.name])
  );
  const pkgNameMap = new Map(
    (packagingItems ?? []).map((p: { id: string; name: string }) => [p.id, p.name])
  );
  const purchaseItemNames: Record<string, string[]> = {};
  for (const pi of purchaseItems) {
    const name = pi.ingredient_id
      ? ingNameMap.get(pi.ingredient_id)
      : pi.packaging_item_id
        ? pkgNameMap.get(pi.packaging_item_id)
        : undefined;
    if (!name) continue;
    if (!purchaseItemNames[pi.purchase_id]) {
      purchaseItemNames[pi.purchase_id] = [];
    }
    if (!purchaseItemNames[pi.purchase_id].includes(name)) {
      purchaseItemNames[pi.purchase_id].push(name);
    }
  }

  return (
    <AppShell userEmail={user.email}>
      <SalesClient
        shopId={shop.id}
        defaultGpPct={Number(settings.default_delivery_gp_pct)}
        initialCapital={Number(settings.initial_capital)}
        menus={(menus ?? []) as Menu[]}
        sales={sales}
        saleItems={saleItems}
        saleFees={saleFees}
        expenses={expenses}
        cashTransactions={cashTx}
        settlements={settlements}
        wasteRecords={wasteRecords}
        dailyClosings={(dailyClosings ?? []) as DailyClosing[]}
        purchaseItemNames={purchaseItemNames}
      />
    </AppShell>
  );
}
