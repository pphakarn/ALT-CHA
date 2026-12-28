import { AppShell } from "@/components/AppShell";
import { EquipmentSuppliersClient } from "@/components/master-data/EquipmentSuppliersClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type { Equipment, Supplier } from "@/types/database";

export default async function EquipmentSuppliersPage() {
  const { supabase, user, shop, schemaError } = await requireOwnerShop();

  if (schemaError || !shop) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  const [{ data: equipment }, { data: suppliers }] = await Promise.all([
    supabase
      .from("equipment")
      .select("*")
      .eq("shop_id", shop.id)
      .order("purchased_at", { ascending: false }),
    supabase
      .from("suppliers")
      .select("*")
      .eq("shop_id", shop.id)
      .order("name", { ascending: true }),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <EquipmentSuppliersClient
        shopId={shop.id}
        initialEquipment={(equipment ?? []) as Equipment[]}
        initialSuppliers={(suppliers ?? []) as Supplier[]}
      />
    </AppShell>
  );
}
