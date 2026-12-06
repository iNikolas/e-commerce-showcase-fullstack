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
