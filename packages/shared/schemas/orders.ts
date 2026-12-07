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

export const CreateOrderItemSchema = z
  .object({
    productId: z.string().min(1, "Product ID is required").meta({
      description: "Catalog product identifier",
      example: "prod_uk_plug_1",
    }),
    quantity: z.number().int().min(1, "Quantity must be at least 1").meta({
      description: "Number of units to order",
      example: 2,
    }),
  })
  .meta({
    id: "CreateOrderItem",
    title: "CreateOrderItem",
    description: "Line item requested during order creation",
  });
export type CreateOrderItemInput = z.infer<typeof CreateOrderItemSchema>;

export const CreateOrderSchema = z
  .object({
    customerEmail: z.string().email("Valid customer email is required").meta({
      description: "Registered customer email address",
      example: "alice@example.co.uk",
    }),
    items: z
      .array(CreateOrderItemSchema)
      .min(1, "Order must contain at least one product")
      .meta({
        description: "One or more catalog items to purchase",
      }),
    couponCode: z.string().trim().min(1).optional().nullable().meta({
      description: "Optional discount coupon code belonging to the customer",
      example: "TECH10",
    }),
  })
  .meta({
    id: "CreateOrderRequest",
    title: "CreateOrderRequest",
    description: "Payload for creating a new pending order",
  });
export type CreateOrderInput = z.infer<typeof CreateOrderSchema>;

export const SimulatePaymentSchema = z
  .object({
    outcome: PaymentOutcomeSchema.meta({
      description: "Simulated payment gateway result",
      example: "SUCCESS",
    }),
  })
  .meta({
    id: "SimulatePaymentRequest",
    title: "SimulatePaymentRequest",
    description: "Payload for simulating a payment attempt on a pending order",
  });
export type SimulatePaymentInput = z.infer<typeof SimulatePaymentSchema>;

export const CustomerLookupQuerySchema = z
  .object({
    email: z.string().email("Valid email is required").meta({
      description: "Customer email address (case-insensitive)",
      example: "alice@example.co.uk",
    }),
  })
  .meta({
    id: "CustomerLookupQuery",
    title: "CustomerLookupQuery",
    description: "Query parameters for looking up a customer by email",
  });
export type CustomerLookupQuery = z.infer<typeof CustomerLookupQuerySchema>;

export const DiscountCouponResponseSchema = z
  .object({
    id: z.string().meta({
      description: "Unique coupon identifier",
      example: "coupon_tech10",
    }),
    code: z.string().meta({
      description: "Redeemable coupon code",
      example: "TECH10",
    }),
    expired: z.boolean().meta({
      description: "Whether the coupon can no longer be redeemed",
      example: false,
    }),
    discountPercentage: z.number().int().min(0).max(100).meta({
      description: "Percentage discount applied to eligible line items",
      example: 10,
    }),
    category: ProductCategorySchema.nullable().meta({
      description:
        "Product category restriction, or null when valid across all categories",
      example: "electronics",
    }),
  })
  .meta({
    id: "DiscountCouponResponse",
    title: "DiscountCouponResponse",
    description: "Discount coupon assigned to a customer",
  });
export type DiscountCouponResponse = z.infer<
  typeof DiscountCouponResponseSchema
>;

export const CustomerResponseSchema = z
  .object({
    id: z.string().meta({
      description: "Unique customer identifier",
      example: "cust_alice_uk",
    }),
    name: z.string().meta({
      description: "Customer full name",
      example: "Alice Smith",
    }),
    email: z.string().email().meta({
      description: "Customer email address",
      example: "alice@example.co.uk",
    }),
    deliveryCountry: DeliveryCountrySchema.meta({
      description: "ISO 3166-1 alpha-2 delivery country used to determine VAT",
      example: "GB",
    }),
    orderCurrency: CurrencySchema.meta({
      description: "ISO 4217 billing currency for the customer",
      example: "GBP",
    }),
    completedOrdersCount: z.number().int().nonnegative().meta({
      description: "Total paid orders completed by the customer",
      example: 2,
    }),
    abandonedOrdersCount: z.number().int().nonnegative().meta({
      description: "Total orders expired or failed without payment",
      example: 0,
    }),
    discountCoupons: z.array(DiscountCouponResponseSchema).meta({
      description: "Discount coupons associated with this customer",
    }),
  })
  .meta({
    id: "CustomerResponse",
    title: "CustomerResponse",
    description: "Customer profile, billing currency, order stats, and coupons",
  });
export type CustomerResponse = z.infer<typeof CustomerResponseSchema>;

export const ProductResponseSchema = z
  .object({
    id: z.string().meta({
      description: "Unique product identifier",
      example: "prod_uk_plug_1",
    }),
    name: z.string().meta({
      description: "Display product name",
      example: "UK Smart Power Strip",
    }),
    shortDescription: z.string().meta({
      description: "Brief catalog summary",
      example: "4-way Type-G surge protector (UK market only).",
    }),
    inStock: z.number().int().meta({
      description:
        "Available stock count (may be negative when backorders are allowed)",
      example: 10,
    }),
    allowSellingWhenOutOfStock: z.boolean().meta({
      description:
        "Whether orders can still be placed at zero or negative stock",
      example: false,
    }),
    category: ProductCategorySchema.nullable().meta({
      description: "Product category, or null for uncategorized items",
      example: "electronics",
    }),
    priceList: z
      .object({
        gbpMinor: z.number().int().nonnegative().nullable().meta({
          description: "Unit price in GBP pence, or null if unavailable in GBP",
          example: 3500,
        }),
        eurMinor: z.number().int().nonnegative().nullable().meta({
          description: "Unit price in EUR cents, or null if unavailable in EUR",
          example: null,
        }),
      })
      .meta({
        description: "Per-currency unit prices in minor units",
      }),
  })
  .meta({
    id: "ProductResponse",
    title: "ProductResponse",
    description: "Catalog product with stock level and regional pricing",
  });
export type ProductResponse = z.infer<typeof ProductResponseSchema>;

export const OrderItemResponseSchema = z
  .object({
    id: z.string().meta({
      description: "Order line item UUID",
      example: "7b2f1c40-8a1e-4b3d-9c5e-1f2a3b4c5d6e",
    }),
    productId: z.string().meta({
      description: "Catalog product identifier",
      example: "prod_uk_plug_1",
    }),
    productName: z.string().meta({
      description: "Product name snapshot at time of order",
      example: "UK Smart Power Strip",
    }),
    category: ProductCategorySchema.nullable().meta({
      description: "Product category snapshot, or null if uncategorized",
      example: "electronics",
    }),
    unitPriceMinor: z.number().int().nonnegative().meta({
      description: "Unit price in minor currency units",
      example: 3500,
    }),
    quantity: z.number().int().positive().meta({
      description: "Ordered unit quantity",
      example: 2,
    }),
    lineSubtotalMinor: z.number().int().nonnegative().meta({
      description: "unitPriceMinor * quantity before discounts, in minor units",
      example: 7000,
    }),
    lineDiscountMinor: z.number().int().nonnegative().meta({
      description: "Coupon discount applied to this line item, in minor units",
      example: 700,
    }),
  })
  .meta({
    id: "OrderItemResponse",
    title: "OrderItemResponse",
    description: "Priced line item within an order",
  });
export type OrderItemResponse = z.infer<typeof OrderItemResponseSchema>;

export const EmailLogResponseSchema = z
  .object({
    id: z.string().meta({
      description: "Email delivery log UUID",
      example: "9d8e7f60-5a4b-4c3d-8e2f-1a0b9c8d7e6f",
    }),
    orderId: z.string().meta({
      description: "Associated order UUID",
      example: "c4e9a1b2-3d4f-4a5b-8c6d-7e8f9a0b1c2d",
    }),
    recipientEmail: z.string().email().meta({
      description: "Destination email address",
      example: "alice@example.co.uk",
    }),
    status: EmailStatusSchema.meta({
      description: "Current delivery status",
      example: "SENT",
    }),
    attempts: z.number().int().nonnegative().meta({
      description: "Number of delivery attempts executed by the worker",
      example: 1,
    }),
    lastError: z.string().nullable().meta({
      description: "Most recent delivery error message, or null on success",
      example: null,
    }),
    createdAt: z.string().datetime().meta({
      description: "ISO 8601 timestamp when the email job was queued",
      example: "2026-12-07T12:00:01.000Z",
    }),
    sentAt: z.string().datetime().nullable().meta({
      description:
        "ISO 8601 timestamp when the email was sent, or null if pending/failed",
      example: "2026-12-07T12:00:02.000Z",
    }),
  })
  .meta({
    id: "EmailLogResponse",
    title: "EmailLogResponse",
    description: "Asynchronous order notification email delivery record",
  });
export type EmailLogResponse = z.infer<typeof EmailLogResponseSchema>;

export const OrderSummaryResponseSchema = z
  .object({
    id: z.string().meta({
      description: "Order UUID",
      example: "c4e9a1b2-3d4f-4a5b-8c6d-7e8f9a0b1c2d",
    }),
    customerId: z.string().meta({
      description: "Customer identifier",
      example: "cust_alice_uk",
    }),
    customerEmail: z.string().email().meta({
      description: "Customer email snapshot",
      example: "alice@example.co.uk",
    }),
    customerName: z.string().meta({
      description: "Customer name snapshot",
      example: "Alice Smith",
    }),
    deliveryCountry: DeliveryCountrySchema.meta({
      description: "ISO 3166-1 alpha-2 delivery country",
      example: "GB",
    }),
    currency: CurrencySchema.meta({
      description: "Order billing currency",
      example: "GBP",
    }),
    appliedCouponCode: z.string().nullable().meta({
      description: "Coupon code applied to the order, or null if none",
      example: "TECH10",
    }),
    subtotalMinor: z.number().int().nonnegative().meta({
      description: "Sum of line subtotals before discounts, in minor units",
      example: 7000,
    }),
    discountMinor: z.number().int().nonnegative().meta({
      description: "Total coupon discount applied, in minor units",
      example: 700,
    }),
    vatRatePercent: z.number().int().nonnegative().meta({
      description: "Applied VAT rate percentage (20 for GB, 23 for IE)",
      example: 20,
    }),
    vatMinor: z.number().int().nonnegative().meta({
      description:
        "VAT calculated on (subtotalMinor - discountMinor), in minor units",
      example: 1260,
    }),
    totalMinor: z.number().int().nonnegative().meta({
      description: "Final payable total including VAT, in minor units",
      example: 7560,
    }),
    orderStatus: OrderStatusSchema.meta({
      description: "Current order lifecycle status",
      example: "PENDING",
    }),
    paymentStatus: PaymentStatusSchema.meta({
      description: "Current payment status",
      example: "PENDING",
    }),
    expiresAt: z.string().datetime().meta({
      description: "ISO 8601 timestamp when an unpaid order expires",
      example: "2026-12-07T12:10:00.000Z",
    }),
    createdAt: z.string().datetime().meta({
      description: "ISO 8601 creation timestamp",
      example: "2026-12-07T12:00:00.000Z",
    }),
    updatedAt: z.string().datetime().meta({
      description: "ISO 8601 last-update timestamp",
      example: "2026-12-07T12:00:00.000Z",
    }),
  })
  .meta({
    id: "OrderSummaryResponse",
    title: "OrderSummaryResponse",
    description: "Order summary returned by list endpoints",
  });
export type OrderSummaryResponse = z.infer<typeof OrderSummaryResponseSchema>;

export const OrderDetailsResponseSchema = OrderSummaryResponseSchema.extend({
  items: z.array(OrderItemResponseSchema).meta({
    description: "Line items purchased in this order",
  }),
  emailLogs: z.array(EmailLogResponseSchema).meta({
    description: "Notification emails queued or sent for this order",
  }),
}).meta({
  id: "OrderDetailsResponse",
  title: "OrderDetailsResponse",
  description: "Full order payload including line items and email logs",
});
export type OrderDetailsResponse = z.infer<typeof OrderDetailsResponseSchema>;
