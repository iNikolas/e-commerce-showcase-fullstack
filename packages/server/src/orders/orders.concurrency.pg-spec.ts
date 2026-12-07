import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { config } from 'dotenv';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import path from 'node:path';
import { Pool } from 'pg';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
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
import type {
  OrderEmailJobPayload,
  OrderExpirationJobPayload,
} from '../queues/queues.constants';
import { OrderExpirationProcessor } from '../workers/order-expiration.processor';
import { OrdersService } from './orders.service';

config({ path: path.resolve(__dirname, '../../../../.env') });

function getSafeTestDatabaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) {
    throw new Error(
      'Refusing to run concurrency tests: E2E_DATABASE_URL must be set in root .env',
    );
  }
  if (url === process.env.DATABASE_URL) {
    throw new Error(
      'Refusing to run concurrency tests: E2E_DATABASE_URL must differ from DATABASE_URL',
    );
  }
  if (!new URL(url).pathname.toLowerCase().includes('test')) {
    throw new Error(
      `Refusing to run concurrency tests: database name must contain "test" (got "${new URL(url).pathname}")`,
    );
  }
  return url;
}

describe('OrdersService Concurrency (PostgreSQL SELECT ... FOR UPDATE)', () => {
  let pool: Pool;
  let db: DrizzleDb;
  let service: OrdersService;
  let expirationQueue: {
    add: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  };
  let emailQueue: {
    add: ReturnType<typeof vi.fn>;
  };

  beforeAll(() => {
    pool = new Pool({
      connectionString: getSafeTestDatabaseUrl(),
      max: 20,
    });
    db = drizzle(pool, { schema: dbSchema }) as unknown as DrizzleDb;
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await db.delete(emailLogsTable);
    await db.delete(orderItemsTable);
    await db.delete(ordersTable);
    await db.delete(discountCouponsTable);
    await db.delete(productsTable);
    await db.delete(customersTable);

    await db.insert(customersTable).values({
      id: 'cust_uk_1',
      name: 'Alice Thompson',
      email: 'alice@example.co.uk',
      deliveryCountry: 'GB',
      orderCurrency: 'GBP',
      completedOrdersCount: 0,
      abandonedOrdersCount: 0,
    });

    await db.insert(productsTable).values([
      {
        id: 'prod_last_one',
        name: 'Limited Edition Desk',
        shortDescription: 'Only 1 unit in stock',
        inStock: 1,
        allowSellingWhenOutOfStock: false,
        category: 'furniture',
        gbpMinor: 45_000,
        eurMinor: 52_000,
      },
      {
        id: 'prod_five_units',
        name: '4K Monitor',
        shortDescription: '5 units in stock',
        inStock: 5,
        allowSellingWhenOutOfStock: false,
        category: 'electronics',
        gbpMinor: 38_000,
        eurMinor: 44_000,
      },
      {
        id: 'prod_lock_a',
        name: 'Lock Test Item A',
        shortDescription: 'Deadlock ordering test A',
        inStock: 10,
        allowSellingWhenOutOfStock: false,
        category: 'furniture',
        gbpMinor: 10_000,
        eurMinor: 12_000,
      },
      {
        id: 'prod_lock_b',
        name: 'Lock Test Item B',
        shortDescription: 'Deadlock ordering test B',
        inStock: 10,
        allowSellingWhenOutOfStock: false,
        category: 'electronics',
        gbpMinor: 15_000,
        eurMinor: 18_000,
      },
    ]);

    expirationQueue = {
      add: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(1),
    };
    emailQueue = {
      add: vi.fn().mockResolvedValue({}),
    };

    service = new OrdersService(
      db,
      expirationQueue as unknown as Queue<OrderExpirationJobPayload>,
      emailQueue as unknown as Queue<OrderEmailJobPayload>,
    );
  });

  it('prevents overselling when 10 simultaneous requests compete for the last item in stock', async () => {
    const attempts = Array.from({ length: 10 }, () =>
      service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_last_one', quantity: 1 }],
      }),
    );

    const results = await Promise.allSettled(attempts);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(BadRequestException);
      expect((failure.reason as Error).message).toContain('Insufficient stock');
    }

    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_last_one'));
    expect(product.inStock).toBe(0);

    const createdOrders = await db.select().from(ordersTable);
    expect(createdOrders).toHaveLength(1);
    expect(expirationQueue.add).toHaveBeenCalledTimes(1);
  });

  it('caps fulfilled orders cleanly under partial-stock multi-unit contention', async () => {
    // 5 units in stock; 6 concurrent requests each asking for 2 -> exactly 2 succeed, 1 unit remains
    const attempts = Array.from({ length: 6 }, () =>
      service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_five_units', quantity: 2 }],
      }),
    );

    const results = await Promise.allSettled(attempts);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(4);

    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_five_units'));
    expect(product.inStock).toBe(1);
  });

  it('avoids deadlocks when concurrent orders request the same products in opposite orders', async () => {
    const attempts = Array.from({ length: 10 }, (_, idx) =>
      service.create({
        customerEmail: 'alice@example.co.uk',
        items:
          idx % 2 === 0
            ? [
                { productId: 'prod_lock_a', quantity: 1 },
                { productId: 'prod_lock_b', quantity: 1 },
              ]
            : [
                { productId: 'prod_lock_b', quantity: 1 },
                { productId: 'prod_lock_a', quantity: 1 },
              ],
      }),
    );

    const results = await Promise.allSettled(attempts);
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(rejected).toHaveLength(0);

    const [itemA] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_lock_a'));
    const [itemB] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_lock_b'));

    expect(itemA.inStock).toBe(0);
    expect(itemB.inStock).toBe(0);
  });

  it('prevents double payment and double stock restoration under concurrent pay and refund requests', async () => {
    const order = await service.create({
      customerEmail: 'alice@example.co.uk',
      items: [{ productId: 'prod_five_units', quantity: 3 }],
    });

    // 5 concurrent SUCCESS payment calls -> exactly 1 wins
    const payResults = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        service.simulatePayment(order.id, { outcome: 'SUCCESS' }),
      ),
    );

    expect(payResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const payRejections = payResults.filter((r) => r.status === 'rejected');
    expect(payRejections).toHaveLength(4);
    for (const failure of payRejections) {
      expect(failure.reason).toBeInstanceOf(ConflictException);
    }

    const [customer] = await db
      .select()
      .from(customersTable)
      .where(eq(customersTable.id, 'cust_uk_1'));
    expect(customer.completedOrdersCount).toBe(1);

    const emailLogs = await db
      .select()
      .from(emailLogsTable)
      .where(eq(emailLogsTable.orderId, order.id));
    expect(emailLogs).toHaveLength(1);

    // 5 concurrent refund calls -> exactly 1 wins, stock restored from 2 back to 5 (never 8+)
    const refundResults = await Promise.allSettled(
      Array.from({ length: 5 }, () => service.refund(order.id)),
    );

    expect(refundResults.filter((r) => r.status === 'fulfilled')).toHaveLength(
      1,
    );
    const refundRejections = refundResults.filter(
      (r) => r.status === 'rejected',
    );
    expect(refundRejections).toHaveLength(4);
    for (const failure of refundRejections) {
      expect(failure.reason).toBeInstanceOf(ConflictException);
    }

    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_five_units'));
    expect(product.inStock).toBe(5);
  });

  it('serializes racing simulatePayment and OrderExpirationProcessor cleanly so only one wins', async () => {
    const expirationProcessor = new OrderExpirationProcessor(db);
    const order = await service.create({
      customerEmail: 'alice@example.co.uk',
      items: [{ productId: 'prod_five_units', quantity: 2 }],
    });

    const [payResult, expirationResult] = await Promise.allSettled([
      service.simulatePayment(order.id, { outcome: 'SUCCESS' }),
      expirationProcessor.process({
        data: { orderId: order.id },
      } as unknown as import('bullmq').Job<OrderExpirationJobPayload>),
    ]);

    expect(expirationResult.status).toBe('fulfilled');

    const finalOrder = await service.findOne(order.id);
    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_five_units'));
    const [customer] = await db
      .select()
      .from(customersTable)
      .where(eq(customersTable.id, 'cust_uk_1'));
    const emailLogs = await db
      .select()
      .from(emailLogsTable)
      .where(eq(emailLogsTable.orderId, order.id));

    if (payResult.status === 'fulfilled') {
      expect(finalOrder.orderStatus).toBe('CONFIRMED');
      expect(finalOrder.paymentStatus).toBe('PAID');
      expect(product.inStock).toBe(3);
      expect(customer.completedOrdersCount).toBe(1);
      expect(customer.abandonedOrdersCount).toBe(0);
      expect(emailLogs).toHaveLength(1);
    } else {
      expect(payResult.reason).toBeInstanceOf(ConflictException);
      expect(finalOrder.orderStatus).toBe('CANCELLED');
      expect(finalOrder.paymentStatus).toBe('EXPIRED');
      expect(product.inStock).toBe(5);
      expect(customer.completedOrdersCount).toBe(0);
      expect(customer.abandonedOrdersCount).toBe(1);
      expect(emailLogs).toHaveLength(0);
    }
  }); 
});
