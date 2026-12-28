import { cache } from "react";
import { redirect } from "next/navigation";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { AppSettings, Shop } from "@/types/database";

type ShopWithSettingsRow = Shop & {
  app_settings: AppSettings | AppSettings[] | null;
};

function extractSettings(
  raw: AppSettings | AppSettings[] | null | undefined
): AppSettings | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

export const requireOwnerShop = cache(async function requireOwnerShop() {
  const { isConfigured } = getSupabaseEnv();
  if (!isConfigured) {
    redirect("/");
  }

  const supabase = await createClient();

  // Middleware already verified the user via supabase.auth.getUser() and refreshed
  // cookies for this request. Reading the local session avoids a duplicate Auth
  // network round-trip; PostgREST still validates the JWT on every DB query.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;

  if (!user) {
    redirect("/login");
  }

  // 1. Check active shop from profiles.shop_id first (supports joined multi-user shops)
  let shopRow: ShopWithSettingsRow | null = null;

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("shop_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profileRow?.shop_id) {
    const { data: activeShop } = await supabase
      .from("shops")
      .select("*, app_settings(*)")
      .eq("id", profileRow.shop_id)
      .maybeSingle();
    if (activeShop) {
      shopRow = activeShop as ShopWithSettingsRow;
    }
  }

  // 2. Fallback: fetch any shop accessible to user (owned or joined via RLS)
  if (!shopRow) {
    const { data: existingShopRow, error: existingShopError } = await supabase
      .from("shops")
      .select("*, app_settings(*)")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existingShopError) {
      return {
        supabase,
        user,
        shop: null as Shop | null,
        settings: null as AppSettings | null,
        schemaError: existingShopError.message,
      };
    }
    shopRow = existingShopRow as ShopWithSettingsRow | null;
  }

  if (!shopRow) {
    redirect("/join-shop");
  }

  const { app_settings: rawSettings, ...shopData } = shopRow;
  const shop = shopData as Shop;
  let resolvedSettings = extractSettings(rawSettings);

  if (!resolvedSettings) {
    const { data: createdSettings, error: createSettingsError } = await supabase
      .from("app_settings")
      .upsert({ shop_id: shop.id }, { onConflict: "shop_id" })
      .select("*")
      .single();

    if (createSettingsError) {
      return {
        supabase,
        user,
        shop,
        settings: null as AppSettings | null,
        schemaError: createSettingsError.message,
      };
    }
    resolvedSettings = createdSettings as AppSettings;
  }

  return {
    supabase,
    user,
    shop,
    settings: resolvedSettings,
    schemaError: null as string | null,
  };
});
