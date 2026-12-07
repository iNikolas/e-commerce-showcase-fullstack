import type { Job, Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  customersTable,
  emailLogsTable,
  orderItemsTable,
  ordersTable,
  productsTable,
} from 'shared/db';
import { env } from '../config/env';
import { OrdersService } from '../orders/orders.service';
import type {
  OrderEmailJobPayload,
  OrderExpirationJobPayload,
} from '../queues/queues.constants';
import { createTestDb, type TestDbContext } from '../test/pglite.helper';
import { OrderEmailProcessor } from './order-email.processor';
import { OrderExpirationProcessor } from './order-expiration.processor';
import { ReconciliationService } from './reconciliation.service';

describe('ReconciliationService', () => {
  let ctx: TestDbContext;
  let emailQueue: { add: ReturnType<typeof vi.fn> };
  let expirationProcessor: OrderExpirationProcessor;
  let reconciliation: ReconciliationService;

  async function seedOrder(overrides: {
    orderStatus?: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'REFUNDED';
    paymentStatus?: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';
    expiresAt: Date;
  }) {
    const now = new Date();
    const [order] = await ctx.db
      .insert(ordersTable)
      .values({
        customerId: 'cust_uk_1',
        deliveryCountry: 'GB',
        currency: 'GBP',
        appliedCouponCode: null,
        subtotalMinor: 45_000,
        discountMinor: 0,
        vatRatePercent: 20,
        vatMinor: 9_000,
        totalMinor: 54_000,
        orderStatus: overrides.orderStatus ?? 'PENDING',
        paymentStatus: overrides.paymentStatus ?? 'PENDING',
        expiresAt: overrides.expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return order;
  }

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();
    emailQueue = { add: vi.fn().mockResolvedValue(undefined) };
    expirationProcessor = new OrderExpirationProcessor(ctx.db);
    reconciliation = new ReconciliationService(
      ctx.db,
      emailQueue as unknown as Queue<OrderEmailJobPayload>,
      expirationProcessor,
    );
  });

  afterEach(() => {
    reconciliation.onModuleDestroy();
    vi.restoreAllMocks();
  });

  it('expires overdue PENDING orders and leaves future or CONFIRMED orders untouched', async () => {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 300_000);

    const overdue = await seedOrder({ expiresAt: past });
    await ctx.db.insert(orderItemsTable).values({
      orderId: overdue.id,
      productId: 'prod_desk_1',
      productNameSnapshot: 'Standing Desk Pro',
      categorySnapshot: 'furniture',
      unitPriceMinorSnapshot: 45_000,
      quantity: 2,
      lineSubtotalMinor: 90_000,
      lineDiscountMinor: 0,
    });
    await ctx.db
      .update(productsTable)
      .set({ inStock: 3 })
      .where(eq(productsTable.id, 'prod_desk_1'));

    const active = await seedOrder({ expiresAt: future });
    const confirmed = await seedOrder({
      orderStatus: 'CONFIRMED',
      paymentStatus: 'PAID',
      expiresAt: past,
    });

    await reconciliation.runSweep();

    const [overdueRow] = await ctx.db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, overdue.id));
    const [activeRow] = await ctx.db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, active.id));
    const [confirmedRow] = await ctx.db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, confirmed.id));
    const [desk] = await ctx.db
      .select({ inStock: productsTable.inStock })
      .from(productsTable)
      .where(eq(productsTable.id, 'prod_desk_1'));

    expect(overdueRow.orderStatus).toBe('CANCELLED');
    expect(overdueRow.paymentStatus).toBe('EXPIRED');
    expect(desk.inStock).toBe(5);
    expect(activeRow.orderStatus).toBe('PENDING');
    expect(confirmedRow.orderStatus).toBe('CONFIRMED');
  });

  it('re-enqueues only QUEUED emails with 0 attempts older than the cutoff', async () => {
    const order = await seedOrder({
      orderStatus: 'CONFIRMED',
      paymentStatus: 'PAID',
      expiresAt: new Date(Date.now() + 60_000),
    });

    const staleTime = new Date(Date.now() - 60_000);
    const freshTime = new Date(Date.now() - 5_000);

    const [stuckLog] = await ctx.db
      .insert(emailLogsTable)
      .values([
        {
          orderId: order.id,
          recipientEmail: 'alice@example.co.uk',
          status: 'QUEUED',
          attempts: 0,
          createdAt: staleTime,
        },
        {
          orderId: order.id,
          recipientEmail: 'alice@example.co.uk',
          status: 'QUEUED',
          attempts: 0,
          createdAt: freshTime,
        },
        {
          orderId: order.id,
          recipientEmail: 'alice@example.co.uk',
          status: 'QUEUED',
          attempts: 1,
          createdAt: staleTime,
        },
        {
          orderId: order.id,
          recipientEmail: 'alice@example.co.uk',
          status: 'SENT',
          attempts: 1,
          createdAt: staleTime,
        },
        {
          orderId: order.id,
          recipientEmail: 'alice@example.co.uk',
          status: 'FAILED',
          attempts: 5,
          createdAt: staleTime,
        },
      ])
      .returning();

    await reconciliation.runSweep();

    expect(emailQueue.add).toHaveBeenCalledTimes(1);
    expect(emailQueue.add).toHaveBeenCalledWith(
      'send-confirmation',
      { orderId: order.id, emailLogId: stuckLog.id },
      {
        jobId: `email-${stuckLog.id}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 2_000 },
      },
    );
  });

  it('continues processing remaining records if one item fails', async () => {
    const past = new Date(Date.now() - 60_000);
    const first = await seedOrder({ expiresAt: past });
    const second = await seedOrder({ expiresAt: past });

    const processSpy = vi
      .spyOn(expirationProcessor, 'process')
      .mockRejectedValueOnce(new Error('transient lock error'))
      .mockResolvedValueOnce(undefined);

    await expect(reconciliation.runSweep()).resolves.toBeUndefined();
    expect(processSpy).toHaveBeenCalledTimes(2);
    expect(
      processSpy.mock.calls.map(([job]) => job.data.orderId).sort(),
    ).toEqual([first.id, second.id].sort());
  });

  it('skips overlapping runSweep calls while a sweep is already running', async () => {
    const past = new Date(Date.now() - 60_000);
    await seedOrder({ expiresAt: past });

    let releaseFirst!: () => void;
    const processSpy = vi
      .spyOn(expirationProcessor, 'process')
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseFirst = resolve;
          }),
      );

    const firstSweep = reconciliation.runSweep();
    // Yield so the first sweep starts awaiting expirationProcessor.process
    await new Promise((r) => setTimeout(r, 10));
    await reconciliation.runSweep(); // Should no-op while isRunning === true

    releaseFirst();
    await firstSweep;

    expect(processSpy).toHaveBeenCalledTimes(1);
  });

  it('clears the scheduled interval on onModuleDestroy', () => {
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');
    vi.spyOn(reconciliation, 'runSweep').mockResolvedValue(undefined);

    reconciliation.onModuleInit();
    reconciliation.onModuleDestroy();

    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Background Workers (PGlite Integration)', () => {
  let ctx: TestDbContext;
  let ordersService: OrdersService;
  let expirationProcessor: OrderExpirationProcessor;
  let emailProcessor: OrderEmailProcessor;

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();

    const mockQueue = {
      add: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(1),
    };

    ordersService = new OrdersService(
      ctx.db,
      mockQueue as unknown as Queue<OrderExpirationJobPayload>,
      mockQueue as unknown as Queue<OrderEmailJobPayload>,
    );
    expirationProcessor = new OrderExpirationProcessor(ctx.db);
    emailProcessor = new OrderEmailProcessor(ctx.db);
  });

  afterEach(() => {
    env.simulateEmailFailureOnce = false;
  });

  describe('OrderExpirationProcessor', () => {
    it('expires an unpaid order, restores stock, increments abandonedOrdersCount, and is idempotent', async () => {
      const order = await ordersService.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 2 }],
      });

      const job = {
        data: { orderId: order.id },
      } as Job<OrderExpirationJobPayload>;

      await expirationProcessor.process(job);

      const updated = await ordersService.findOne(order.id);
      expect(updated.orderStatus).toBe('CANCELLED');
      expect(updated.paymentStatus).toBe('EXPIRED');

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(desk.inStock).toBe(5);

      const [customer] = await ctx.db
        .select()
        .from(customersTable)
        .where(eq(customersTable.id, 'cust_uk_1'));
      expect(customer.abandonedOrdersCount).toBe(1);

      // Re-running the same job must safely no-op (no double stock restore)
      await expirationProcessor.process(job);

      const [deskAfterRetry] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(deskAfterRetry.inStock).toBe(5);
    });

    it('does not expire an already PAID order', async () => {
      const order = await ordersService.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await ordersService.simulatePayment(order.id, { outcome: 'SUCCESS' });

      await expirationProcessor.process({
        data: { orderId: order.id },
      } as Job<OrderExpirationJobPayload>);

      const updated = await ordersService.findOne(order.id);
      expect(updated.orderStatus).toBe('CONFIRMED');
      expect(updated.paymentStatus).toBe('PAID');
    });

    it('expires an order in FAILED payment status and restores stock across multiple items', async () => {
      const order = await ordersService.create({
        customerEmail: 'alice@example.co.uk',
        items: [
          { productId: 'prod_desk_1', quantity: 2 },
          { productId: 'prod_monitor_1', quantity: 1 },
        ],
      });
      await ordersService.simulatePayment(order.id, { outcome: 'FAILURE' });

      await expirationProcessor.process({
        data: { orderId: order.id },
      } as Job<OrderExpirationJobPayload>);

      const updated = await ordersService.findOne(order.id);
      expect(updated.orderStatus).toBe('CANCELLED');
      expect(updated.paymentStatus).toBe('EXPIRED');

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      const [monitor] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_monitor_1'));
      expect(desk.inStock).toBe(5);
      expect(monitor.inStock).toBe(2);

      const [customer] = await ctx.db
        .select()
        .from(customersTable)
        .where(eq(customersTable.id, 'cust_uk_1'));
      expect(customer.abandonedOrdersCount).toBe(1);
    });

    it('safely no-ops on REFUNDED or non-existent orders without altering stock', async () => {
      const order = await ordersService.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await ordersService.simulatePayment(order.id, { outcome: 'SUCCESS' });
      await ordersService.refund(order.id);

      await expirationProcessor.process({
        data: { orderId: order.id },
      } as Job<OrderExpirationJobPayload>);

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(desk.inStock).toBe(5);

      await expect(
        expirationProcessor.process({
          data: { orderId: '00000000-0000-4000-8000-000000000000' },
        } as Job<OrderExpirationJobPayload>),
      ).resolves.toBeUndefined();
    });
  });

  describe('OrderEmailProcessor', () => {
    it('records transient failure without affecting paid order, then marks SENT on retry', async () => {
      env.simulateEmailFailureOnce = true;

      const order = await ordersService.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      const paid = await ordersService.simulatePayment(order.id, {
        outcome: 'SUCCESS',
      });
      const emailLogId = paid.emailLogs[0].id;

      // Attempt 1 -> fails transiently, keeps status QUEUED for BullMQ retry
      await expect(
        emailProcessor.process({
          data: { orderId: order.id, emailLogId },
          attemptsMade: 0,
          opts: { attempts: 5 },
        } as Job<OrderEmailJobPayload>),
      ).rejects.toThrow('Simulated transient SMTP timeout');

      const [afterFailLog] = await ctx.db
        .select()
        .from(emailLogsTable)
        .where(eq(emailLogsTable.id, emailLogId));
      expect(afterFailLog.status).toBe('QUEUED');
      expect(afterFailLog.attempts).toBe(1);
      expect(afterFailLog.lastError).toContain(
        'Simulated transient SMTP timeout',
      );

      // Paid order remains completely unaffected
      const [orderRow] = await ctx.db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, order.id));
      expect(orderRow.paymentStatus).toBe('PAID');

      // Attempt 2 -> succeeds
      await emailProcessor.process({
        data: { orderId: order.id, emailLogId },
        attemptsMade: 1,
        opts: { attempts: 5 },
      } as Job<OrderEmailJobPayload>);

      const [afterSuccessLog] = await ctx.db
        .select()
        .from(emailLogsTable)
        .where(eq(emailLogsTable.id, emailLogId));
      expect(afterSuccessLog.status).toBe('SENT');
      expect(afterSuccessLog.attempts).toBe(2);
      expect(afterSuccessLog.lastError).toBeNull();
      expect(afterSuccessLog.sentAt).not.toBeNull();
    });

    it('marks emailLog as FAILED when final retry attempt is exhausted', async () => {
      const order = await ordersService.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      const paid = await ordersService.simulatePayment(order.id, {
        outcome: 'SUCCESS',
      });
      const emailLogId = paid.emailLogs[0].id;

      // Simulate missing order on final attempt (attempt 5 of 5)
      await expect(
        emailProcessor.process({
          data: {
            orderId: '00000000-0000-4000-8000-000000000000',
            emailLogId,
          },
          attemptsMade: 4,
          opts: { attempts: 5 },
        } as Job<OrderEmailJobPayload>),
      ).rejects.toThrow('not found for email confirmation');

      const [failedLog] = await ctx.db
        .select()
        .from(emailLogsTable)
        .where(eq(emailLogsTable.id, emailLogId));
      expect(failedLog.status).toBe('FAILED');
      expect(failedLog.attempts).toBe(5);
      expect(failedLog.lastError).toContain('not found for email confirmation');
    });
  });
});
