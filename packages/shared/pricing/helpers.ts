import type {
  PricingLineInput,
  PricingCouponInput,
  OrderPricingBreakdown,
  CalculatedLine,
} from "./types";
import { VAT_RATES_PERCENT } from "../schemas/enums";
import type { Currency, DeliveryCountry } from "../schemas/enums";

export function calculateOrderPricing(params: {
  items: PricingLineInput[];
  deliveryCountry: DeliveryCountry;
  coupon?: PricingCouponInput | null;
}): OrderPricingBreakdown {
  const { items, deliveryCountry, coupon } = params;

  if (coupon && coupon.expired) {
    throw new Error(`Coupon "${coupon.code}" has expired`);
  }

  let hasEligibleItem = false;

  const lines: CalculatedLine[] = items.map((item) => {
    const lineSubtotalMinor = item.unitPriceMinor * item.quantity;

    const isEligibleForCoupon =
      !!coupon &&
      (coupon.category == null || coupon.category === item.category);

    if (isEligibleForCoupon) {
      hasEligibleItem = true;
    }

    const lineDiscountMinor = isEligibleForCoupon
      ? Math.round((lineSubtotalMinor * coupon!.discountPercentage) / 100)
      : 0;

    return {
      productId: item.productId,
      unitPriceMinor: item.unitPriceMinor,
      quantity: item.quantity,
      lineSubtotalMinor,
      lineDiscountMinor,
    };
  });

  const subtotalMinor = lines.reduce((sum, l) => sum + l.lineSubtotalMinor, 0);
  const discountMinor = lines.reduce((sum, l) => sum + l.lineDiscountMinor, 0);

  if (coupon && !hasEligibleItem) {
    throw new Error(
      `Coupon "${coupon.code}" is not eligible for any items in this order`,
    );
  }

  const taxableMinor = subtotalMinor - discountMinor;
  const vatRatePercent = VAT_RATES_PERCENT[deliveryCountry];
  const vatMinor = Math.round((taxableMinor * vatRatePercent) / 100);
  const totalMinor = taxableMinor + vatMinor;

  return {
    lines,
    subtotalMinor,
    discountMinor,
    taxableMinor,
    vatRatePercent,
    vatMinor,
    totalMinor,
    appliedCouponCode: coupon ? coupon.code : null,
  };
}

export function getUnitPriceForCurrency(
  priceList: { gbpMinor?: number | null; eurMinor?: number | null },
  currency: Currency,
): number | null {
  return currency === "GBP"
    ? (priceList.gbpMinor ?? null)
    : (priceList.eurMinor ?? null);
}

export function formatMinorCurrency(
  amountMinor: number,
  currency: Currency,
): string {
  const locale = currency === "GBP" ? "en-GB" : "en-IE";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}
