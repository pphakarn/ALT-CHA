import { AppShell } from "@/components/AppShell";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { SettingsClient } from "@/components/settings/SettingsClient";
import { requireOwnerShop } from "@/lib/shop";
import type { Shop, ShopMember, Unit, UnitConversion } from "@/types/database";

export default async function SettingsPage() {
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
    { data: unitsRows },
    { data: conversionsRows },
    { data: membersRows, error: membersErr },
    { data: accessibleShopsRows },
  ] = await Promise.all([
    supabase
      .from("units")
      .select("*")
      .eq("shop_id", shop.id)
      .order("unit_type", { ascending: true })
      .order("code", { ascending: true }),
    supabase
      .from("unit_conversions")
      .select("*")
      .eq("shop_id", shop.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("shop_members")
      .select("*")
      .eq("shop_id", shop.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("shops")
      .select("*")
      .order("created_at", { ascending: true }),
  ]);

  const membersReady = !membersErr && Boolean(shop.join_code);

  return (
    <AppShell userEmail={user.email}>
      <SettingsClient
        currentUserId={user.id}
        initialShop={shop}
        initialSettings={settings}
        initialUnits={(unitsRows ?? []) as Unit[]}
        initialConversions={(conversionsRows ?? []) as UnitConversion[]}
        initialMembers={(membersRows ?? []) as ShopMember[]}
        accessibleShops={(accessibleShopsRows ?? [shop]) as Shop[]}
        membersReady={membersReady}
      />
    </AppShell>
  );
}
