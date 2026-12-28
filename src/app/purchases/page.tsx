import { AppShell } from "@/components/AppShell";
import { PurchasesClient } from "@/components/purchases/PurchasesClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  Ingredient,
  PackagingItem,
  Purchase,
  PurchaseItem,
  Supplier,
  Unit,
} from "@/types/database";

export default async function PurchasesPage() {
  const { supabase, user, shop, schemaError } = await requireOwnerShop();

  if (schemaError || !shop) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  const [
    { data: suppliers },
    { data: ingredients },
    { data: packaging },
    { data: units },
    { data: purchases },
    { data: purchaseItems },
  ] = await Promise.all([
    supabase
      .from("suppliers")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("ingredients")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("packaging_items")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("units")
      .select("*")
      .eq("shop_id", shop.id)
      .order("code", { ascending: true }),
    supabase
      .from("purchases")
      .select("*")
      .eq("shop_id", shop.id)
      .order("purchased_at", { ascending: false })
      .limit(50),
    supabase
      .from("purchase_items")
      .select("*")
      .eq("shop_id", shop.id)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <PurchasesClient
        shopId={shop.id}
        suppliers={(suppliers ?? []) as Supplier[]}
        ingredients={(ingredients ?? []) as Ingredient[]}
        packagingItems={(packaging ?? []) as PackagingItem[]}
        units={(units ?? []) as Unit[]}
        initialPurchases={(purchases ?? []) as Purchase[]}
        initialPurchaseItems={(purchaseItems ?? []) as PurchaseItem[]}
      />
    </AppShell>
  );
}
