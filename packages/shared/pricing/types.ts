import type { ProductCategory } from "../schemas/enums";

export interface PricingLineInput {
  productId: string;
  unitPriceMinor: number;
  quantity: number;
  category: ProductCategory | null;
}

export interface PricingCouponInput {
  code: string;
  discountPercentage: number;
  category: ProductCategory | null;
  expired: boolean;
}

export interface CalculatedLine {
  productId: string;
  unitPriceMinor: number;
  quantity: number;
  lineSubtotalMinor: number;
  lineDiscountMinor: number;
}

export interface OrderPricingBreakdown {
  lines: CalculatedLine[];
  subtotalMinor: number;
  discountMinor: number;
  taxableMinor: number;
  vatRatePercent: number;
  vatMinor: number;
  totalMinor: number;
  appliedCouponCode: string | null;
}
