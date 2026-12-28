import { AppShell } from "@/components/AppShell";
import { IngredientsClient } from "@/components/ingredients/IngredientsClient";
import { SchemaRequiredNotice } from "@/components/SchemaRequiredNotice";
import { requireOwnerShop } from "@/lib/shop";
import type {
  Ingredient,
  IngredientCategory,
  InventoryLot,
  Unit,
} from "@/types/database";

export default async function IngredientsPage() {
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
    { data: ingredients },
    { data: ingredientLots },
  ] = await Promise.all([
    supabase
      .from("ingredient_categories")
      .select("*")
      .eq("shop_id", shop.id)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("units")
      .select("*")
      .eq("shop_id", shop.id)
      .order("code", { ascending: true }),
    supabase
      .from("ingredients")
      .select("*")
      .eq("shop_id", shop.id)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("inventory_lots")
      .select("*")
      .eq("shop_id", shop.id)
      .eq("item_type", "ingredient")
      .order("received_at", { ascending: true }),
  ]);

  return (
    <AppShell userEmail={user.email}>
      <IngredientsClient
        shopId={shop.id}
        initialCategories={(categories ?? []) as IngredientCategory[]}
        units={(units ?? []) as Unit[]}
        initialIngredients={(ingredients ?? []) as Ingredient[]}
        ingredientLots={(ingredientLots ?? []) as InventoryLot[]}
      />
    </AppShell>
  );
}
