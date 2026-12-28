import { redirect } from "next/navigation";
import { JoinShopClient } from "@/components/JoinShopClient";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { Shop } from "@/types/database";

export default async function JoinShopPage() {
  const { isConfigured } = getSupabaseEnv();
  if (!isConfigured) {
    redirect("/");
  }

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;

  if (!user) {
    redirect("/login");
  }

  const [{ data: shopsRows }, { data: profileRow }] = await Promise.all([
    supabase
      .from("shops")
      .select("*")
      .order("created_at", { ascending: true }),
    supabase
      .from("profiles")
      .select("shop_id")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  return (
    <JoinShopClient
      userEmail={user.email ?? ""}
      accessibleShops={(shopsRows ?? []) as Shop[]}
      activeShopId={(profileRow?.shop_id as string | null) ?? null}
    />
  );
}
