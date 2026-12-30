export type UnitType = "weight" | "volume" | "count";
export type CostingMethod = "fifo" | "weighted_average";
export type SaleChannel =
  | "storefront"
  | "grab"
  | "lineman"
  | "shopeefood"
  | "robinhood"
  | "other_delivery";

export interface Shop {
  id: string;
  owner_id: string;
  name: string;
  currency: string;
  timezone: string;
  default_bottle_ml: number;
  join_code?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShopMember {
  id: string;
  shop_id: string;
  user_id: string;
  role: "owner" | "member";
  user_email: string | null;
  created_at: string;
}

export interface AppSettings {
  shop_id: string;
  costing_method: CostingMethod;
  target_monthly_bottles: number;
  target_profit_margin_pct: number;
  target_food_cost_pct: number;
  default_waste_buffer_pct: number;
  default_delivery_gp_pct: number;
  default_payment_fee_pct: number;
  default_direct_labor_per_bottle: number;
  default_overhead_per_bottle: number;
  initial_capital: number;
  created_at: string;
  updated_at: string;
}

export interface Unit {
  id: string;
  shop_id: string;
  code: string;
  name: string;
  unit_type: UnitType;
  is_base: boolean;
  created_at: string;
}

export interface UnitConversion {
  id: string;
  shop_id: string;
  from_unit_id: string;
  to_unit_id: string;
  multiplier: number;
  created_at: string;
}

export interface IngredientCategory {
  id: string;
  shop_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface Ingredient {
  id: string;
  shop_id: string;
  name: string;
  category_id: string | null;
  purchase_unit_id: string;
  usage_unit_id: string;
  minimum_stock: number;
  default_yield_pct: number;
  is_perishable: boolean;
  is_active: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface PackagingCategory {
  id: string;
  shop_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface PackagingItem {
  id: string;
  shop_id: string;
  name: string;
  category_id: string | null;
  unit_id: string;
  size_ml: number | null;
  minimum_stock: number;
  is_active: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Equipment {
  id: string;
  shop_id: string;
  name: string;
  purchase_price: number;
  purchased_at: string;
  useful_life_months: number;
  salvage_value: number;
  monthly_depreciation: number;
  is_active: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Supplier {
  id: string;
  shop_id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  address: string | null;
  note: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type AllocationMethod = "value" | "weight" | "quantity";
export type PurchasePaymentStatus = "paid" | "unpaid" | "partial";
export type DocumentStatus = "draft" | "completed" | "cancelled";
export type InventoryItemType = "ingredient" | "packaging";
export type LotStage = "raw" | "prepared";
export type StockMovementType =
  | "purchase_in"
  | "prep_out"
  | "prep_in"
  | "sale_out"
  | "sale_return"
  | "waste_out"
  | "adjustment";
export type WasteReason =
  | "expired"
  | "spoiled"
  | "damaged"
  | "prep_loss"
  | "spilled"
  | "other";

export interface Purchase {
  id: string;
  shop_id: string;
  supplier_id: string | null;
  purchase_number: string;
  purchased_at: string;
  subtotal: number;
  discount_amount: number;
  delivery_fee: number;
  other_cost: number;
  total_amount: number;
  allocation_method: AllocationMethod;
  payment_status: PurchasePaymentStatus;
  status: DocumentStatus;
  note: string | null;
  created_at: string;
}

export interface PurchaseItem {
  id: string;
  shop_id: string;
  purchase_id: string;
  item_type: InventoryItemType;
  ingredient_id: string | null;
  packaging_item_id: string | null;
  quantity: number;
  purchase_unit_id: string;
  unit_price: number;
  line_total: number;
  received_quantity: number;
  expiry_date: string | null;
}

export interface InventoryLot {
  id: string;
  shop_id: string;
  item_type: InventoryItemType;
  ingredient_id: string | null;
  packaging_item_id: string | null;
  purchase_item_id: string | null;
  lot_stage: LotStage;
  lot_code: string;
  received_quantity: number;
  remaining_quantity: number;
  unit_id: string;
  unit_cost: number;
  received_at: string;
  expiry_date: string | null;
}

export interface StockMovement {
  id: string;
  shop_id: string;
  lot_id: string | null;
  item_type: InventoryItemType;
  ingredient_id: string | null;
  packaging_item_id: string | null;
  movement_type: StockMovementType;
  quantity_delta: number;
  unit_id: string;
  unit_cost: number;
  total_cost: number;
  reference_type: string | null;
  reference_id: string | null;
  note: string | null;
  previous_state?: {
    remaining_quantity?: number;
    unit_cost?: number;
    expiry_date?: string | null;
  } | null;
  created_at: string;
}

export interface PreparationBatch {
  id: string;
  shop_id: string;
  ingredient_id: string;
  source_lot_id: string;
  output_lot_id: string | null;
  input_quantity: number;
  output_quantity: number;
  waste_quantity: number;
  yield_percent: number;
  total_cost: number;
  usable_unit_cost: number;
  prepared_at: string;
  note: string | null;
}

export interface WasteRecord {
  id: string;
  shop_id: string;
  lot_id: string | null;
  item_type: InventoryItemType;
  ingredient_id: string | null;
  packaging_item_id: string | null;
  quantity: number;
  unit_id: string;
  unit_cost: number;
  total_cost: number;
  reason: WasteReason;
  recorded_at: string;
  note: string | null;
}

export type RecipeStatus = "draft" | "active" | "archived";
export type MenuCategory = "drink" | "topping";

export interface Menu {
  id: string;
  shop_id: string;
  name: string;
  category?: MenuCategory;
  bottle_size_ml: number;
  storefront_price: number | null;
  delivery_price: number | null;
  is_base_recipe: boolean;
  yield_quantity: number;
  yield_unit_id: string | null;
  is_active: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Recipe {
  id: string;
  shop_id: string;
  menu_id: string;
  version: number;
  status: RecipeStatus;
  effective_from: string;
  total_volume_ml: number;
  direct_labor_cost: number;
  overhead_cost: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecipeItem {
  id: string;
  shop_id: string;
  recipe_id: string;
  ingredient_id: string | null;
  sub_menu_id: string | null;
  quantity: number;
  unit_id: string;
  created_at: string;
}

export interface RecipePackaging {
  id: string;
  shop_id: string;
  recipe_id: string;
  packaging_item_id: string;
  quantity: number;
  created_at: string;
}

export interface CostSnapshot {
  id: string;
  shop_id: string;
  menu_id: string;
  recipe_id: string;
  recipe_version: number;
  ingredient_cost: number;
  packaging_cost: number;
  direct_labor_cost: number;
  overhead_cost: number;
  total_unit_cost: number;
  costing_method: CostingMethod;
  captured_at: string;
  breakdown: {
    ingredients?: {
      ingredient_id: string;
      name: string;
      quantity: number;
      unit_code: string;
      unit_cost: number;
      line_cost: number;
    }[];
    packaging?: {
      packaging_item_id: string;
      name: string;
      quantity: number;
      unit_code: string;
      unit_cost: number;
      line_cost: number;
    }[];
  };
}

export type PaymentMethodType =
  | "cash"
  | "qr_transfer"
  | "platform_wallet"
  | "card"
  | "other";

export type ExpenseCategory =
  | "rent"
  | "utilities"
  | "labor"
  | "marketing"
  | "transport"
  | "maintenance"
  | "supplies"
  | "other";

export interface Sale {
  id: string;
  shop_id: string;
  order_number: string;
  channel: SaleChannel;
  sold_at: string;
  subtotal: number;
  discount_amount: number;
  net_sales: number;
  payment_status: "paid" | "unpaid" | "refunded";
  status: DocumentStatus;
  idempotency_key: string;
  note: string | null;
  created_at: string;
}

export interface SaleItem {
  id: string;
  shop_id: string;
  sale_id: string;
  menu_id: string;
  recipe_id: string;
  recipe_version: number;
  quantity: number;
  unit_price: number;
  unit_cost_snapshot: number;
  discount_amount: number;
  line_total: number;
  total_cost: number;
}

export interface SaleFee {
  id: string;
  shop_id: string;
  sale_id: string;
  fee_type: "gp" | "payment_fee" | "promo_subsidy" | "delivery_subsidy" | "other";
  rate_percent: number | null;
  amount: number;
  note: string | null;
}

export interface Expense {
  id: string;
  shop_id: string;
  expense_date: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  payment_method: "cash" | "qr_transfer" | "card" | "other";
  is_fixed_cost: boolean;
  note: string | null;
  created_at: string;
}

export interface CashTransaction {
  id: string;
  shop_id: string;
  occurred_at: string;
  direction: "in" | "out";
  channel: PaymentMethodType;
  amount: number;
  reference_type: string | null;
  reference_id: string | null;
  note: string | null;
  created_at: string;
}

export interface PlatformSettlement {
  id: string;
  shop_id: string;
  platform: Exclude<SaleChannel, "storefront">;
  period_start: string;
  period_end: string;
  gross_amount: number;
  total_fees: number;
  net_payout: number;
  settled_at: string | null;
  status: "pending" | "settled";
  note: string | null;
}

export interface DailyClosing {
  id: string;
  shop_id: string;
  closing_date: string;
  total_orders: number;
  total_bottles: number;
  storefront_sales: number;
  delivery_sales: number;
  total_gp_fees: number;
  total_cogs: number;
  total_expenses: number;
  total_waste: number;
  estimated_profit: number;
  expected_cash: number;
  actual_cash: number;
  cash_difference: number;
  note: string | null;
  closed_at: string;
}
