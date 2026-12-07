import { relations } from "drizzle-orm";
import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import {
  CURRENCIES,
  DELIVERY_COUNTRIES,
  EMAIL_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PRODUCT_CATEGORIES,
} from "../schemas/enums";

export const deliveryCountryEnum = pgEnum(
  "delivery_country",
  DELIVERY_COUNTRIES,
);
export const currencyEnum = pgEnum("currency", CURRENCIES);
export const productCategoryEnum = pgEnum(
  "product_category",
  PRODUCT_CATEGORIES,
);
export const orderStatusEnum = pgEnum("order_status", ORDER_STATUSES);
export const paymentStatusEnum = pgEnum("payment_status", PAYMENT_STATUSES);
export const emailStatusEnum = pgEnum("email_status", EMAIL_STATUSES);

export const customersTable = pgTable("customers", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  deliveryCountry: deliveryCountryEnum("delivery_country").notNull(),
  orderCurrency: currencyEnum("order_currency").notNull(),
  completedOrdersCount: integer("completed_orders_count").notNull().default(0),
  abandonedOrdersCount: integer("abandoned_orders_count").notNull().default(0),
});

export const discountCouponsTable = pgTable(
  "discount_coupons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: varchar("customer_id", { length: 64 })
      .notNull()
      .references(() => customersTable.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 64 }).notNull(),
    expired: boolean("expired").notNull().default(false),
    discountPercentage: integer("discount_percentage").notNull(),
    category: productCategoryEnum("category"),
  },
  (table) => [
    unique("unique_customer_coupon_code").on(table.customerId, table.code),
  ],
);

export const productsTable = pgTable("products", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  shortDescription: text("short_description").notNull(),
  inStock: integer("in_stock").notNull().default(0),
  allowSellingWhenOutOfStock: boolean("allow_selling_when_out_of_stock")
    .notNull()
    .default(false),
  category: productCategoryEnum("category"),
  gbpMinor: integer("gbp_minor"),
  eurMinor: integer("eur_minor"),
});

export const ordersTable = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: varchar("customer_id", { length: 64 })
    .notNull()
    .references(() => customersTable.id),
  deliveryCountry: deliveryCountryEnum("delivery_country").notNull(),
  currency: currencyEnum("currency").notNull(),
  appliedCouponCode: varchar("applied_coupon_code", { length: 64 }),
  subtotalMinor: integer("subtotal_minor").notNull(),
  discountMinor: integer("discount_minor").notNull().default(0),
  vatRatePercent: integer("vat_rate_percent").notNull(),
  vatMinor: integer("vat_minor").notNull(),
  totalMinor: integer("total_minor").notNull(),
  orderStatus: orderStatusEnum("order_status").notNull().default("PENDING"),
  paymentStatus: paymentStatusEnum("payment_status")
    .notNull()
    .default("PENDING"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  idempotencyKey: varchar("idempotency_key", { length: 128 }).unique(),
});

export const orderItemsTable = pgTable("order_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => ordersTable.id, { onDelete: "cascade" }),
  productId: varchar("product_id", { length: 64 })
    .notNull()
    .references(() => productsTable.id),
  productNameSnapshot: varchar("product_name_snapshot", {
    length: 255,
  }).notNull(),
  categorySnapshot: productCategoryEnum("category_snapshot"),
  unitPriceMinorSnapshot: integer("unit_price_minor_snapshot").notNull(),
  quantity: integer("quantity").notNull(),
  lineSubtotalMinor: integer("line_subtotal_minor").notNull(),
  lineDiscountMinor: integer("line_discount_minor").notNull().default(0),
});

export const emailLogsTable = pgTable("email_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => ordersTable.id, { onDelete: "cascade" }),
  recipientEmail: varchar("recipient_email", { length: 255 }).notNull(),
  status: emailStatusEnum("status").notNull().default("QUEUED"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});

export const customersRelations = relations(customersTable, ({ many }) => ({
  discountCoupons: many(discountCouponsTable),
  orders: many(ordersTable),
}));

export const discountCouponsRelations = relations(
  discountCouponsTable,
  ({ one }) => ({
    customer: one(customersTable, {
      fields: [discountCouponsTable.customerId],
      references: [customersTable.id],
    }),
  }),
);

export const ordersRelations = relations(ordersTable, ({ one, many }) => ({
  customer: one(customersTable, {
    fields: [ordersTable.customerId],
    references: [customersTable.id],
  }),
  items: many(orderItemsTable),
  emailLogs: many(emailLogsTable),
}));

export const orderItemsRelations = relations(orderItemsTable, ({ one }) => ({
  order: one(ordersTable, {
    fields: [orderItemsTable.orderId],
    references: [ordersTable.id],
  }),
  product: one(productsTable, {
    fields: [orderItemsTable.productId],
    references: [productsTable.id],
  }),
}));

export const emailLogsRelations = relations(emailLogsTable, ({ one }) => ({
  order: one(ordersTable, {
    fields: [emailLogsTable.orderId],
    references: [ordersTable.id],
  }),
}));

export const dbSchema = {
  customersTable,
  discountCouponsTable,
  productsTable,
  ordersTable,
  orderItemsTable,
  emailLogsTable,
  customersRelations,
  discountCouponsRelations,
  ordersRelations,
  orderItemsRelations,
  emailLogsRelations,
} as const;
