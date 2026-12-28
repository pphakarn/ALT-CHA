import { AppShell } from "@/components/AppShell";
import { InventoryClient } from "@/components/inventory/InventoryClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  Ingredient,
  InventoryLot,
  PackagingItem,
  PreparationBatch,
  StockMovement,
  Unit,
  WasteRecord,
} from "@/types/database";

export default async function InventoryPage() {
  const { supabase, user, shop, schemaError } = await requireOwnerShop();

  if (schemaError || !shop) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  const [
    { data: ingredients },
    { data: packaging },
    { data: units },
    { data: lots },
    { data: depletedLots },
    { data: batches },
    { data: waste },
    { data: movements },
  ] = await Promise.all([
    supabase
      .from("ingredients")
      .select("*")
      .eq("shop_id", shop.id)
      .order("name", { ascending: true }),
    supabase
      .from("packaging_items")
      .select("*")
      .eq("shop_id", shop.id)
      .order("name", { ascending: true }),
    supabase.from("units").select("*").eq("shop_id", shop.id),
    supabase
      .from("inventory_lots")
      .select("*")
      .eq("shop_id", shop.id)
      .gt("remaining_quantity", 0)
      .order("received_at", { ascending: true }),
    supabase
      .from("inventory_lots")
      .select("*")
      .eq("shop_id", shop.id)
      .lte("remaining_quantity", 0)
      .order("received_at", { ascending: false })
      .limit(100),
    supabase
      .from("preparation_batches")
      .select("*")
      .eq("shop_id", shop.id)
      .order("prepared_at", { ascending: false })
      .limit(50),
    supabase
      .from("waste_records")
      .select("*")
      .eq("shop_id", shop.id)
      .order("recorded_at", { ascending: false })
      .limit(50),
    supabase
      .from("stock_movements")
      .select("*")
      .eq("shop_id", shop.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <InventoryClient
        shopId={shop.id}
        ingredients={(ingredients ?? []) as Ingredient[]}
        packagingItems={(packaging ?? []) as PackagingItem[]}
        units={(units ?? []) as Unit[]}
        lots={(lots ?? []) as InventoryLot[]}
        depletedLots={(depletedLots ?? []) as InventoryLot[]}
        batches={(batches ?? []) as PreparationBatch[]}
        wasteRecords={(waste ?? []) as WasteRecord[]}
        movements={(movements ?? []) as StockMovement[]}
      />
    </AppShell>
  );
}
