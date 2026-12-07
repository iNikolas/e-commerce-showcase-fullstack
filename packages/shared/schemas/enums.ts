import { z } from "zod";

export const DELIVERY_COUNTRIES = ["GB", "IE"] as const;
export const DeliveryCountrySchema = z.enum(DELIVERY_COUNTRIES).meta({
  id: "DeliveryCountry",
  title: "DeliveryCountry",
  description:
    "ISO 3166-1 alpha-2 delivery country (determines VAT rate: 20% GB, 23% IE)",
  example: "GB",
});
export type DeliveryCountry = z.infer<typeof DeliveryCountrySchema>;

export const CURRENCIES = ["GBP", "EUR"] as const;
export const CurrencySchema = z.enum(CURRENCIES).meta({
  id: "Currency",
  title: "Currency",
  description: "ISO 4217 billing currency",
  example: "GBP",
});
export type Currency = z.infer<typeof CurrencySchema>;

export const PRODUCT_CATEGORIES = ["furniture", "electronics"] as const;
export const ProductCategorySchema = z.enum(PRODUCT_CATEGORIES).meta({
  id: "ProductCategory",
  title: "ProductCategory",
  description: "Catalog product category used for coupon eligibility",
  example: "electronics",
});
export type ProductCategory = z.infer<typeof ProductCategorySchema>;

export const ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CANCELLED",
  "REFUNDED",
] as const;
export const OrderStatusSchema = z.enum(ORDER_STATUSES).meta({
  id: "OrderStatus",
  title: "OrderStatus",
  description: "Order lifecycle status",
  example: "PENDING",
});
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PAYMENT_STATUSES = [
  "PENDING",
  "PAID",
  "FAILED",
  "EXPIRED",
  "REFUNDED",
] as const;
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES).meta({
  id: "PaymentStatus",
  title: "PaymentStatus",
  description: "Order payment state",
  example: "PENDING",
});
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const EMAIL_STATUSES = ["QUEUED", "SENT", "FAILED"] as const;
export const EmailStatusSchema = z.enum(EMAIL_STATUSES).meta({
  id: "EmailStatus",
  title: "EmailStatus",
  description: "Asynchronous notification email delivery status",
  example: "SENT",
});
export type EmailStatus = z.infer<typeof EmailStatusSchema>;

export const PAYMENT_OUTCOMES = ["SUCCESS", "FAILURE"] as const;
export const PaymentOutcomeSchema = z.enum(PAYMENT_OUTCOMES).meta({
  id: "PaymentOutcome",
  title: "PaymentOutcome",
  description: "Simulated payment gateway outcome",
  example: "SUCCESS",
});
export type PaymentOutcome = z.infer<typeof PaymentOutcomeSchema>;

export const VAT_RATES_PERCENT: Record<DeliveryCountry, number> = {
  GB: 20,
  IE: 23,
};
