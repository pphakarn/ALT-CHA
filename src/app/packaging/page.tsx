import { AppShell } from "@/components/AppShell";
import { PackagingClient } from "@/components/packaging/PackagingClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  InventoryLot,
  PackagingCategory,
  PackagingItem,
  Supplier,
  Unit,
} from "@/types/database";

export default async function PackagingPage() {
  const { supabase, user, shop, schemaError } = await requireOwnerShop();

  if (schemaError || !shop) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  const [
    { data: categories },
    { data: units },
    { data: items },
    { data: packagingLots },
    { data: suppliers },
  ] = await Promise.all([
    supabase
      .from("packaging_categories")
      .select("*")
      .eq("shop_id", shop.id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("units")
      .select("*")
      .eq("shop_id", shop.id)
      .order("code", { ascending: true }),
    supabase
      .from("packaging_items")
      .select("*")
      .eq("shop_id", shop.id)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("inventory_lots")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("item_type", "packaging")
      .order("received_at", { ascending: true }),
    supabase
      .from("suppliers")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <PackagingClient
        shopId={shop.id}
        defaultBottleMl={shop.default_bottle_ml}
        initialCategories={(categories ?? []) as PackagingCategory[]}
        units={(units ?? []) as Unit[]}
        initialItems={(items ?? []) as PackagingItem[]}
        packagingLots={(packagingLots ?? []) as InventoryLot[]}
        suppliers={(suppliers ?? []) as Supplier[]}
      />
    </AppShell>
  );
}
