import { z } from "zod";

export const DELIVERY_COUNTRIES = ["GB", "IE"] as const;
export const DeliveryCountrySchema = z.enum(DELIVERY_COUNTRIES);
export type DeliveryCountry = z.infer<typeof DeliveryCountrySchema>;

export const CURRENCIES = ["GBP", "EUR"] as const;
export const CurrencySchema = z.enum(CURRENCIES);
export type Currency = z.infer<typeof CurrencySchema>;

export const PRODUCT_CATEGORIES = ["furniture", "electronics"] as const;
export const ProductCategorySchema = z.enum(PRODUCT_CATEGORIES);
export type ProductCategory = z.infer<typeof ProductCategorySchema>;

export const ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CANCELLED",
  "REFUNDED",
] as const;
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PAYMENT_STATUSES = [
  "PENDING",
  "PAID",
  "FAILED",
  "EXPIRED",
  "REFUNDED",
] as const;
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const EMAIL_STATUSES = ["QUEUED", "SENT", "FAILED"] as const;
export const EmailStatusSchema = z.enum(EMAIL_STATUSES);
export type EmailStatus = z.infer<typeof EmailStatusSchema>;

export const PAYMENT_OUTCOMES = ["SUCCESS", "FAILURE"] as const;
export const PaymentOutcomeSchema = z.enum(PAYMENT_OUTCOMES);
export type PaymentOutcome = z.infer<typeof PaymentOutcomeSchema>;

export const VAT_RATES_PERCENT: Record<DeliveryCountry, number> = {
  GB: 20,
  IE: 23,
};
