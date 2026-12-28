import { AppShell } from "@/components/AppShell";
import { RecipesClient } from "@/components/recipes/RecipesClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  CostSnapshot,
  Ingredient,
  Menu,
  PackagingItem,
  Recipe,
  RecipeItem,
  RecipePackaging,
  Unit,
} from "@/types/database";

export default async function RecipesPage() {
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
    { data: ingredients },
    { data: packaging },
    { data: units },
    { data: menus },
    { data: recipes },
    { data: recipeItems },
    { data: recipePackaging },
    { data: snapshots },
  ] = await Promise.all([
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
      .from("menus")
      .select("*")
      .eq("shop_id", shop.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("recipes")
      .select("*")
      .eq("shop_id", shop.id)
      .order("version", { ascending: false }),
    supabase.from("recipe_items").select("*").eq("shop_id", shop.id),
    supabase.from("recipe_packaging").select("*").eq("shop_id", shop.id),
    supabase
      .from("cost_snapshots")
      .select("*")
      .eq("shop_id", shop.id)
      .order("captured_at", { ascending: false })
      .limit(200),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <RecipesClient
        shopId={shop.id}
        defaultBottleMl={shop.default_bottle_ml}
        defaultDirectLabor={Number(settings.default_direct_labor_per_bottle)}
        defaultOverhead={Number(settings.default_overhead_per_bottle)}
        costingMethod={settings.costing_method}
        ingredients={(ingredients ?? []) as Ingredient[]}
        packagingItems={(packaging ?? []) as PackagingItem[]}
        units={(units ?? []) as Unit[]}
        menus={(menus ?? []) as Menu[]}
        recipes={(recipes ?? []) as Recipe[]}
        recipeItems={(recipeItems ?? []) as RecipeItem[]}
        recipePackaging={(recipePackaging ?? []) as RecipePackaging[]}
        snapshots={(snapshots ?? []) as CostSnapshot[]}
      />
    </AppShell>
  );
}
