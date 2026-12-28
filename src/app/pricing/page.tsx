import { AppShell } from "@/components/AppShell";
import { PricingClient } from "@/components/pricing/PricingClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type { CostSnapshot, Menu } from "@/types/database";

export default async function PricingPage() {
  const { supabase, user, shop, settings, schemaError } =
    await requireOwnerShop();

  if (schemaError || !shop || !settings) {
    return (
      <AppShell userEmail={user.email}>
        <SchemaRequiredNotice errorMessage={schemaError} />
      </AppShell>
    );
  }

  const [{ data: menus }, { data: snapshots }] = await Promise.all([
    supabase
      .from("menus")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("is_base_recipe", false)
      .order("name", { ascending: true }),
    supabase
      .from("cost_snapshots")
      .select("*")
      .eq("shop_id", shop.id)
      .order("captured_at", { ascending: false })
      .limit(300),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <PricingClient
        settings={settings}
        initialMenus={(menus ?? []) as Menu[]}
        snapshots={(snapshots ?? []) as CostSnapshot[]}
      />
    </AppShell>
  );
}
