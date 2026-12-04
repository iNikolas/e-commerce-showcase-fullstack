import { z } from "zod";
import {
  CurrencySchema,
  DeliveryCountrySchema,
  EmailStatusSchema,
  OrderStatusSchema,
  PaymentOutcomeSchema,
  PaymentStatusSchema,
  ProductCategorySchema,
} from "./enums";

export const CreateOrderItemSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  quantity: z.number().int().min(1, "Quantity must be at least 1"),
});
export type CreateOrderItemInput = z.infer<typeof CreateOrderItemSchema>;

export const CreateOrderSchema = z.object({
  customerEmail: z.string().email("Valid customer email is required"),
  items: z
    .array(CreateOrderItemSchema)
    .min(1, "Order must contain at least one product"),
  couponCode: z.string().trim().min(1).optional().nullable(),
});
export type CreateOrderInput = z.infer<typeof CreateOrderSchema>;

export const SimulatePaymentSchema = z.object({
  outcome: PaymentOutcomeSchema,
});
export type SimulatePaymentInput = z.infer<typeof SimulatePaymentSchema>;

export const CustomerLookupQuerySchema = z.object({
  email: z.string().email("Valid email is required"),
});
export type CustomerLookupQuery = z.infer<typeof CustomerLookupQuerySchema>;

export const DiscountCouponResponseSchema = z.object({
  id: z.string(),
  code: z.string(),
  expired: z.boolean(),
  discountPercentage: z.number().int().min(0).max(100),
  category: ProductCategorySchema.nullable(),
});
export type DiscountCouponResponse = z.infer<
  typeof DiscountCouponResponseSchema
>;

export const CustomerResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  deliveryCountry: DeliveryCountrySchema,
  orderCurrency: CurrencySchema,
  completedOrdersCount: z.number().int().nonnegative(),
  abandonedOrdersCount: z.number().int().nonnegative(),
  discountCoupons: z.array(DiscountCouponResponseSchema),
});
export type CustomerResponse = z.infer<typeof CustomerResponseSchema>;

export const ProductResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortDescription: z.string(),
  inStock: z.number().int(),
  allowSellingWhenOutOfStock: z.boolean(),
  category: ProductCategorySchema.nullable(),
  priceList: z.object({
    gbpMinor: z.number().int().nonnegative().nullable(),
    eurMinor: z.number().int().nonnegative().nullable(),
  }),
});
export type ProductResponse = z.infer<typeof ProductResponseSchema>;

export const OrderItemResponseSchema = z.object({
  id: z.string(),
  productId: z.string(),
  productName: z.string(),
  category: ProductCategorySchema.nullable(),
  unitPriceMinor: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
  lineSubtotalMinor: z.number().int().nonnegative(),
  lineDiscountMinor: z.number().int().nonnegative(),
});
export type OrderItemResponse = z.infer<typeof OrderItemResponseSchema>;

export const EmailLogResponseSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  recipientEmail: z.string().email(),
  status: EmailStatusSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  createdAt: z.string().datetime(),
  sentAt: z.string().datetime().nullable(),
});
export type EmailLogResponse = z.infer<typeof EmailLogResponseSchema>;

export const OrderSummaryResponseSchema = z.object({
  id: z.string(),
  customerId: z.string(),
  customerEmail: z.string().email(),
  customerName: z.string(),
  deliveryCountry: DeliveryCountrySchema,
  currency: CurrencySchema,
  appliedCouponCode: z.string().nullable(),
  subtotalMinor: z.number().int().nonnegative(),
  discountMinor: z.number().int().nonnegative(),
  vatRatePercent: z.number().int().nonnegative(),
  vatMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  orderStatus: OrderStatusSchema,
  paymentStatus: PaymentStatusSchema,
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type OrderSummaryResponse = z.infer<typeof OrderSummaryResponseSchema>;

export const OrderDetailsResponseSchema = OrderSummaryResponseSchema.extend({
  items: z.array(OrderItemResponseSchema),
  emailLogs: z.array(EmailLogResponseSchema),
});
export type OrderDetailsResponse = z.infer<typeof OrderDetailsResponseSchema>;
