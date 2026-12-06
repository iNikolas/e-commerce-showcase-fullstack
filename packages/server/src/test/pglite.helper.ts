import { PGlite } from '@electric-sql/pglite';
import { pushSchema } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/pglite';
import * as fullSchema from 'shared/db';
import {
  customersTable,
  dbSchema,
  discountCouponsTable,
  emailLogsTable,
  orderItemsTable,
  ordersTable,
  productsTable,
} from 'shared/db';
import type { DrizzleDb } from '../database/database.constants';

export interface TestDbContext {
  db: DrizzleDb;
  pgLite: PGlite;
  resetAndSeed: () => Promise<void>;
  close: () => Promise<void>;
}

export async function createTestDb(): Promise<TestDbContext> {
  const pgLite = new PGlite();
  const syncDb = drizzle(pgLite);

  const { apply } = await pushSchema(fullSchema, syncDb as never);
  await apply();

  const db = drizzle(pgLite, { schema: dbSchema }) as unknown as DrizzleDb;

  async function resetAndSeed() {
    await db.delete(emailLogsTable);
    await db.delete(orderItemsTable);
    await db.delete(ordersTable);
    await db.delete(discountCouponsTable);
    await db.delete(productsTable);
    await db.delete(customersTable);

    await db.insert(customersTable).values([
      {
        id: 'cust_uk_1',
        name: 'Alice Thompson',
        email: 'alice@example.co.uk',
        deliveryCountry: 'GB',
        orderCurrency: 'GBP',
        completedOrdersCount: 2,
        abandonedOrdersCount: 0,
      },
      {
        id: 'cust_ie_1',
        name: "Liam O'Connor",
        email: 'liam@example.ie',
        deliveryCountry: 'IE',
        orderCurrency: 'EUR',
        completedOrdersCount: 1,
        abandonedOrdersCount: 1,
      },
    ]);

    await db.insert(discountCouponsTable).values([
      {
        customerId: 'cust_uk_1',
        code: 'FURNITURE15',
        expired: false,
        discountPercentage: 15,
        category: 'furniture',
      },
      {
        customerId: 'cust_uk_1',
        code: 'OLD10',
        expired: true,
        discountPercentage: 10,
        category: null,
      },
      {
        customerId: 'cust_ie_1',
        code: 'WELCOME10',
        expired: false,
        discountPercentage: 10,
        category: null,
      },
      {
        customerId: 'cust_ie_1',
        code: 'TECH20',
        expired: false,
        discountPercentage: 20,
        category: 'electronics',
      },
    ]);

    await db.insert(productsTable).values([
      {
        id: 'prod_desk_1',
        name: 'Standing Desk Pro',
        shortDescription: 'Oak desk',
        inStock: 5,
        allowSellingWhenOutOfStock: false,
        category: 'furniture',
        gbpMinor: 45_000,
        eurMinor: 52_000,
      },
      {
        id: 'prod_chair_1',
        name: 'Ergonomic Mesh Chair',
        shortDescription: 'Backorderable chair',
        inStock: 0,
        allowSellingWhenOutOfStock: true,
        category: 'furniture',
        gbpMinor: 29_900,
        eurMinor: 34_900,
      },
      {
        id: 'prod_monitor_1',
        name: '27-inch 4K IPS Monitor',
        shortDescription: '4K USB-C display',
        inStock: 2,
        allowSellingWhenOutOfStock: false,
        category: 'electronics',
        gbpMinor: 38_000,
        eurMinor: 44_000,
      },
      {
        id: 'prod_uk_plug_1',
        name: 'UK Smart Power Strip',
        shortDescription: 'GBP-only product',
        inStock: 10,
        allowSellingWhenOutOfStock: false,
        category: 'electronics',
        gbpMinor: 3_500,
        eurMinor: null,
      },
      {
        id: 'prod_notebook_1',
        name: 'Hardcover Dot Notebook',
        shortDescription: 'Uncategorized out-of-stock item',
        inStock: 0,
        allowSellingWhenOutOfStock: false,
        category: null,
        gbpMinor: 1_500,
        eurMinor: 1_800,
      },
    ]);
  }

  return {
    db,
    pgLite,
    resetAndSeed,
    close: () => pgLite.close(),
  };
}
