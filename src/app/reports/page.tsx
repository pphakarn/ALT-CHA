import { AppShell } from "@/components/AppShell";
import { ReportsClient } from "@/components/reports/ReportsClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  Equipment,
  Expense,
  InventoryLot,
  Menu,
  Sale,
  SaleFee,
  SaleItem,
  WasteRecord,
} from "@/types/database";

export default async function ReportsPage() {
  const { supabase, user, shop, settings, schemaError } =
    await requireOwnerShop();

  if (schemaError || !shop || !settings) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  const [
    { data: sales },
    { data: saleItems },
    { data: saleFees },
    { data: expenses },
    { data: waste },
    { data: equipment },
    { data: lots },
    { data: menus },
  ] = await Promise.all([
    supabase
      .from("sales")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("status", "completed")
      .order("sold_at", { ascending: false }),
    supabase.from("sale_items").select("*").eq("shop_id", shop.id),
    supabase.from("sale_fees").select("*").eq("shop_id", shop.id),
    supabase
      .from("expenses")
      .select("*")
      .eq("shop_id", shop.id)
      .order("expense_date", { ascending: false }),
    supabase
      .from("waste_records")
      .select("*")
      .eq("shop_id", shop.id)
      .order("recorded_at", { ascending: false }),
    supabase
      .from("equipment")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_active", true),
    supabase
      .from("inventory_lots")
      .select("*")
      .eq("shop_id", shop.id)
      .gt("remaining_quantity", 0),
    supabase
      .from("menus")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_base_recipe", false),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <ReportsClient
        shop={shop}
        settings={settings}
        sales={(sales ?? []) as Sale[]}
        saleItems={(saleItems ?? []) as SaleItem[]}
        saleFees={(saleFees ?? []) as SaleFee[]}
        expenses={(expenses ?? []) as Expense[]}
        wasteRecords={(waste ?? []) as WasteRecord[]}
        equipment={(equipment ?? []) as Equipment[]}
        activeLots={(lots ?? []) as InventoryLot[]}
        menus={(menus ?? []) as Menu[]}
      />
    </AppShell>
  );
}
