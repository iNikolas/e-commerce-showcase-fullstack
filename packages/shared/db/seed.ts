import { config } from "dotenv";
import path from "path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  customersTable,
  dbSchema,
  discountCouponsTable,
  productsTable,
} from "./schema";

config({ path: path.resolve(__dirname, "../../../.env") });

const SEED_CUSTOMERS = [
  {
    id: "cust_uk_1",
    name: "Alice Thompson",
    email: "alice@example.co.uk",
    deliveryCountry: "GB" as const,
    orderCurrency: "GBP" as const,
    completedOrdersCount: 2,
    abandonedOrdersCount: 0,
    discountCoupons: [
      {
        code: "FURNITURE15",
        expired: false,
        discountPercentage: 15,
        category: "furniture" as const,
      },
      {
        code: "OLD10",
        expired: true,
        discountPercentage: 10,
        category: null,
      },
    ],
  },
  {
    id: "cust_ie_1",
    name: "Liam O'Connor",
    email: "liam@example.ie",
    deliveryCountry: "IE" as const,
    orderCurrency: "EUR" as const,
    completedOrdersCount: 1,
    abandonedOrdersCount: 1,
    discountCoupons: [
      {
        code: "WELCOME10",
        expired: false,
        discountPercentage: 10,
        category: null,
      },
      {
        code: "TECH20",
        expired: false,
        discountPercentage: 20,
        category: "electronics" as const,
      },
    ],
  },
];

const SEED_PRODUCTS = [
  {
    id: "prod_desk_1",
    name: "Standing Desk Pro",
    shortDescription: "Height-adjustable solid oak desk (140x70cm).",
    inStock: 5,
    allowSellingWhenOutOfStock: false,
    category: "furniture" as const,
    gbpMinor: 45000,
    eurMinor: 52000,
  },
  {
    id: "prod_chair_1",
    name: "Ergonomic Mesh Chair",
    shortDescription: "Lumbar support office chair with adjustable armrests.",
    inStock: 0,
    allowSellingWhenOutOfStock: true,
    category: "furniture" as const,
    gbpMinor: 29900,
    eurMinor: 34900,
  },
  {
    id: "prod_monitor_1",
    name: "27-inch 4K IPS Monitor",
    shortDescription: "USB-C 65W power delivery, factory calibrated.",
    inStock: 2,
    allowSellingWhenOutOfStock: false,
    category: "electronics" as const,
    gbpMinor: 38000,
    eurMinor: 44000,
  },
  {
    id: "prod_uk_plug_1",
    name: "UK Smart Power Strip",
    shortDescription: "4-way Type-G surge protector (UK market only).",
    inStock: 10,
    allowSellingWhenOutOfStock: false,
    category: "electronics" as const,
    gbpMinor: 3500,
    eurMinor: null,
  },
  {
    id: "prod_notebook_1",
    name: "Hardcover Dot Notebook",
    shortDescription: "A5 120gsm paper notebook (uncategorized item).",
    inStock: 0,
    allowSellingWhenOutOfStock: false,
    category: null,
    gbpMinor: 1500,
    eurMinor: 1800,
  },
];

async function seed() {
  if (!process.env.DATABASE_URL) {
    throw new Error("Missing DATABASE_URL in root .env");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema: dbSchema });

  try {
    console.log("Seeding customers and coupons...");
    for (const { discountCoupons, ...customer } of SEED_CUSTOMERS) {
      await db
        .insert(customersTable)
        .values(customer)
        .onConflictDoNothing({ target: customersTable.id });

      for (const coupon of discountCoupons) {
        await db
          .insert(discountCouponsTable)
          .values({
            customerId: customer.id,
            ...coupon,
          })
          .onConflictDoNothing();
      }
    }

    console.log("Seeding products...");
    for (const product of SEED_PRODUCTS) {
      await db
        .insert(productsTable)
        .values(product)
        .onConflictDoNothing({ target: productsTable.id });
    }

    console.log("Seed completed successfully.");
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
