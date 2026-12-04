import { Queue } from "bullmq";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import path from "node:path";
import { Pool } from "pg";
import {
  customersTable,
  dbSchema,
  discountCouponsTable,
  emailLogsTable,
  orderItemsTable,
  ordersTable,
  productsTable,
} from "shared/db";

config({ path: path.resolve(__dirname, "../../../.env") });

config({ path: path.resolve(__dirname, "../../../.env") });

const DATABASE_URL = process.env.E2E_DATABASE_URL;
const REDIS_HOST = process.env.REDIS_HOST ?? "localhost";
const REDIS_PORT = Number(process.env.REDIS_PORT ?? 6379);
const E2E_REDIS_DB = Number(process.env.E2E_REDIS_DB ?? 1);

if (!DATABASE_URL) {
  throw new Error(
    "Refusing to run E2E: E2E_DATABASE_URL must be set in root .env",
  );
}

if (DATABASE_URL === process.env.DATABASE_URL) {
  throw new Error(
    "Refusing to run E2E: E2E_DATABASE_URL must point to a different database than DATABASE_URL",
  );
}

if (!new URL(DATABASE_URL).pathname.toLowerCase().includes("test")) {
  throw new Error(
    `Refusing to run E2E: database name in E2E_DATABASE_URL must contain "test" (got "${new URL(DATABASE_URL).pathname}")`,
  );
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  allowExitOnIdle: true,
});
export const e2eDb = drizzle(pool, { schema: dbSchema });

export async function closeE2eDb(): Promise<void> {
  await pool.end();
}

export async function drainQueues(): Promise<void> {
  const connection = { host: REDIS_HOST, port: REDIS_PORT, db: E2E_REDIS_DB };
  const queues = [
    new Queue("order-expiration", { connection }),
    new Queue("order-email", { connection }),
  ];

  try {
    for (const queue of queues) {
      await queue.drain(true);
      await queue.clean(0, 1_000, "completed");
      await queue.clean(0, 1_000, "failed");
    }
  } finally {
    await Promise.all(queues.map((q) => q.close()));
  }
}

export async function resetAndSeedDb(): Promise<void> {
  await drainQueues();

  await e2eDb.delete(emailLogsTable);
  await e2eDb.delete(orderItemsTable);
  await e2eDb.delete(ordersTable);
  await e2eDb.delete(discountCouponsTable);
  await e2eDb.delete(productsTable);
  await e2eDb.delete(customersTable);

  await e2eDb.insert(customersTable).values([
    {
      id: "cust_uk_1",
      name: "Alice Thompson",
      email: "alice@example.co.uk",
      deliveryCountry: "GB",
      orderCurrency: "GBP",
      completedOrdersCount: 2,
      abandonedOrdersCount: 0,
    },
    {
      id: "cust_ie_1",
      name: "Liam O'Connor",
      email: "liam@example.ie",
      deliveryCountry: "IE",
      orderCurrency: "EUR",
      completedOrdersCount: 1,
      abandonedOrdersCount: 1,
    },
  ]);

  await e2eDb.insert(discountCouponsTable).values([
    {
      customerId: "cust_uk_1",
      code: "FURNITURE15",
      expired: false,
      discountPercentage: 15,
      category: "furniture",
    },
    {
      customerId: "cust_uk_1",
      code: "OLD10",
      expired: true,
      discountPercentage: 10,
      category: null,
    },
    {
      customerId: "cust_ie_1",
      code: "WELCOME10",
      expired: false,
      discountPercentage: 10,
      category: null,
    },
    {
      customerId: "cust_ie_1",
      code: "TECH20",
      expired: false,
      discountPercentage: 20,
      category: "electronics",
    },
  ]);

  await e2eDb.insert(productsTable).values([
    {
      id: "prod_desk_1",
      name: "Standing Desk Pro",
      shortDescription: "Height-adjustable solid oak desk (140x70cm).",
      inStock: 5,
      allowSellingWhenOutOfStock: false,
      category: "furniture",
      gbpMinor: 45_000,
      eurMinor: 52_000,
    },
    {
      id: "prod_chair_1",
      name: "Ergonomic Mesh Chair",
      shortDescription: "Lumbar support office chair with adjustable armrests.",
      inStock: 0,
      allowSellingWhenOutOfStock: true,
      category: "furniture",
      gbpMinor: 29_900,
      eurMinor: 34_900,
    },
    {
      id: "prod_monitor_1",
      name: "27-inch 4K IPS Monitor",
      shortDescription: "USB-C 65W power delivery, factory calibrated.",
      inStock: 2,
      allowSellingWhenOutOfStock: false,
      category: "electronics",
      gbpMinor: 38_000,
      eurMinor: 44_000,
    },
    {
      id: "prod_uk_plug_1",
      name: "UK Smart Power Strip",
      shortDescription: "4-way Type-G surge protector (UK market only).",
      inStock: 10,
      allowSellingWhenOutOfStock: false,
      category: "electronics",
      gbpMinor: 3_500,
      eurMinor: null,
    },
    {
      id: "prod_notebook_1",
      name: "Hardcover Dot Notebook",
      shortDescription: "A5 120gsm paper notebook (uncategorized item).",
      inStock: 0,
      allowSellingWhenOutOfStock: false,
      category: null,
      gbpMinor: 1_500,
      eurMinor: 1_800,
    },
  ]);
}
