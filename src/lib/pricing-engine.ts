export interface ChannelPricingInput {
  unitCost: number;
  hiddenCostPct?: number;
  extraPackagingCost: number;
  storefrontPrice: number;
  deliveryPrice: number;
  gpPct: number;
  paymentFeePct: number;
  shopDiscountBaht: number;
  targetProfitMarginPct: number;
  targetFoodCostPct: number;
  ingredientAndPackagingCost: number;
}

export interface ChannelPricingResult {
  // Hidden Cost
  hiddenCostBaht: number;

  // Storefront
  storefrontTotalCost: number;
  storefrontNetRevenue: number;
  storefrontPaymentFee: number;
  storefrontProfit: number;
  storefrontProfitMarginPct: number;
  storefrontMarkupPct: number;
  storefrontFoodCostPct: number;
  recommendedStorefrontByMargin: number;
  recommendedStorefrontByFoodCost: number;
  recommendedStorefrontPrice: number;

  // Delivery
  deliveryTotalCost: number;
  deliveryGpFee: number;
  deliveryPaymentFee: number;
  deliveryNetReceived: number;
  deliveryProfit: number;
  deliveryProfitMarginPct: number;
  deliveryMarkupPct: number;
  recommendedDeliveryPrice: number;
}

export function roundUpToNearest5(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil(value / 5) * 5;
}

export function calculateChannelPricing(
  input: ChannelPricingInput
): ChannelPricingResult {
  const {
    unitCost,
    hiddenCostPct = 0,
    extraPackagingCost,
    storefrontPrice,
    deliveryPrice,
    gpPct,
    paymentFeePct,
    shopDiscountBaht,
    targetProfitMarginPct,
    targetFoodCostPct,
    ingredientAndPackagingCost,
  } = input;

  const gpRate = Math.max(0, gpPct) / 100;
  const payRate = Math.max(0, paymentFeePct) / 100;
  const marginRate = Math.min(0.95, Math.max(0.05, targetProfitMarginPct / 100));
  const foodCostRate = Math.min(0.95, Math.max(0.05, targetFoodCostPct / 100));

  const hiddenCostBaht = unitCost * (Math.max(0, hiddenCostPct) / 100);
  const effectiveUnitCost = unitCost + hiddenCostBaht;

  // Recommended Storefront Price
  const recByMarginRaw =
    effectiveUnitCost > 0
      ? (effectiveUnitCost + shopDiscountBaht) / (1 - marginRate - payRate)
      : 0;
  const recByFoodCostRaw =
    ingredientAndPackagingCost > 0
      ? ingredientAndPackagingCost / foodCostRate
      : 0;
  const recommendedStorefrontByMargin = roundUpToNearest5(recByMarginRaw);
  const recommendedStorefrontByFoodCost = roundUpToNearest5(recByFoodCostRaw);
  const recommendedStorefrontPrice = Math.max(
    recommendedStorefrontByMargin,
    recommendedStorefrontByFoodCost
  );

  // Storefront Actual / Simulated
  const activeStorePrice =
    storefrontPrice > 0 ? storefrontPrice : recommendedStorefrontPrice;
  const storefrontPaymentFee = activeStorePrice * payRate;
  const storefrontNetRevenue =
    activeStorePrice - shopDiscountBaht - storefrontPaymentFee;
  const storefrontTotalCost = effectiveUnitCost;
  const storefrontProfit = storefrontNetRevenue - storefrontTotalCost;
  const storefrontProfitMarginPct =
    activeStorePrice > 0 ? (storefrontProfit / activeStorePrice) * 100 : 0;
  const storefrontMarkupPct =
    storefrontTotalCost > 0
      ? (storefrontProfit / storefrontTotalCost) * 100
      : 0;
  const storefrontFoodCostPct =
    activeStorePrice > 0
      ? (ingredientAndPackagingCost / activeStorePrice) * 100
      : 0;

  // Recommended Delivery Price (so delivery net profit matches storefront net profit)
  const deliveryTotalCost = effectiveUnitCost + extraPackagingCost;
  const targetNetForDelivery =
    activeStorePrice + extraPackagingCost + shopDiscountBaht;
  const deliveryNetFactor = Math.max(0.1, 1 - gpRate - payRate);
  const recommendedDeliveryPrice = roundUpToNearest5(
    targetNetForDelivery / deliveryNetFactor
  );

  // Delivery Actual / Simulated
  const activeDeliveryPrice =
    deliveryPrice > 0 ? deliveryPrice : recommendedDeliveryPrice;
  const deliveryGpFee = activeDeliveryPrice * gpRate;
  const deliveryPaymentFee = activeDeliveryPrice * payRate;
  const deliveryNetReceived =
    activeDeliveryPrice - deliveryGpFee - deliveryPaymentFee - shopDiscountBaht;
  const deliveryProfit = deliveryNetReceived - deliveryTotalCost;
  const deliveryProfitMarginPct =
    activeDeliveryPrice > 0 ? (deliveryProfit / activeDeliveryPrice) * 100 : 0;
  const deliveryMarkupPct =
    deliveryTotalCost > 0 ? (deliveryProfit / deliveryTotalCost) * 100 : 0;

  return {
    hiddenCostBaht,
    storefrontTotalCost,
    storefrontNetRevenue,
    storefrontPaymentFee,
    storefrontProfit,
    storefrontProfitMarginPct,
    storefrontMarkupPct,
    storefrontFoodCostPct,
    recommendedStorefrontByMargin,
    recommendedStorefrontByFoodCost,
    recommendedStorefrontPrice,
    deliveryTotalCost,
    deliveryGpFee,
    deliveryPaymentFee,
    deliveryNetReceived,
    deliveryProfit,
    deliveryProfitMarginPct,
    deliveryMarkupPct,
    recommendedDeliveryPrice,
  };
}
