import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { customersTable, ordersTable, productsTable } from 'shared/db';
import type {
  OrderEmailJobPayload,
  OrderExpirationJobPayload,
} from '../queues/queues.constants';
import { createTestDb, type TestDbContext } from '../test/pglite.helper';
import { OrdersService } from './orders.service';

describe('OrdersService (PGlite Integration)', () => {
  let ctx: TestDbContext;
  let service: OrdersService;
  let expirationQueue: {
    add: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  };
  let emailQueue: {
    add: ReturnType<typeof vi.fn>;
  };

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();

    expirationQueue = {
      add: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(1),
    };
    emailQueue = {
      add: vi.fn().mockResolvedValue({}),
    };

    service = new OrdersService(
      ctx.db,
      expirationQueue as unknown as Queue<OrderExpirationJobPayload>,
      emailQueue as unknown as Queue<OrderEmailJobPayload>,
    );
  });

  describe('create', () => {
    it('creates an order, deducts stock, applies coupon + VAT, and schedules expiration', async () => {
      const order = await service.create({
        customerEmail: 'Alice@example.co.uk', // case-insensitive
        items: [
          { productId: 'prod_desk_1', quantity: 2 },
          { productId: 'prod_uk_plug_1', quantity: 1 },
        ],
        couponCode: 'FURNITURE15',
      });

      // Desk: 2 * 45000 = 90000 (15% off = 13500); Plug: 3500 (0% off)
      // Subtotal = 93500, Discount = 13500, Taxable = 80000, GB VAT 20% = 16000, Total = 96000
      expect(order.orderStatus).toBe('PENDING');
      expect(order.paymentStatus).toBe('PENDING');
      expect(order.currency).toBe('GBP');
      expect(order.subtotalMinor).toBe(93_500);
      expect(order.discountMinor).toBe(13_500);
      expect(order.vatMinor).toBe(16_000);
      expect(order.totalMinor).toBe(96_000);
      expect(order.items).toHaveLength(2);

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(desk.inStock).toBe(3);

      expect(expirationQueue.add).toHaveBeenCalledWith(
        'expire-order',
        { orderId: order.id },
        expect.objectContaining({ jobId: `expire-${order.id}` }),
      );
    });

    it('rejects unknown customer emails with 404', async () => {
      await expect(
        service.create({
          customerEmail: 'ghost@example.com',
          items: [{ productId: 'prod_desk_1', quantity: 1 }],
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects products missing a price in the customer currency', async () => {
      await expect(
        service.create({
          customerEmail: 'liam@example.ie', // EUR
          items: [{ productId: 'prod_uk_plug_1', quantity: 1 }], // GBP-only
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects insufficient stock when allowSellingWhenOutOfStock is false and rolls back', async () => {
      await expect(
        service.create({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 99 }],
        }),
      ).rejects.toThrow(BadRequestException);

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(desk.inStock).toBe(5);
      expect(expirationQueue.add).not.toHaveBeenCalled();
    });

    it('allows ordering when inStock is 0 if allowSellingWhenOutOfStock is true', async () => {
      const order = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_chair_1', quantity: 2 }],
      });

      expect(order.subtotalMinor).toBe(59_800);
      const [chair] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_chair_1'));
      expect(chair.inStock).toBe(-2);
    });

    it('merges duplicate productIds in the same order and enforces combined stock limit', async () => {
      await expect(
        service.create({
          customerEmail: 'alice@example.co.uk',
          items: [
            { productId: 'prod_desk_1', quantity: 3 },
            { productId: 'prod_desk_1', quantity: 3 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      const merged = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [
          { productId: 'prod_desk_1', quantity: 2 },
          { productId: 'prod_desk_1', quantity: 1 },
        ],
      });

      expect(merged.items).toHaveLength(1);
      expect(merged.items[0].quantity).toBe(3);

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(desk.inStock).toBe(2);
    });

    it('rejects non-existent productId with 404 and rolls back valid items', async () => {
      await expect(
        service.create({
          customerEmail: 'alice@example.co.uk',
          items: [
            { productId: 'prod_desk_1', quantity: 1 },
            { productId: 'prod_does_not_exist', quantity: 1 },
          ],
        }),
      ).rejects.toThrow(NotFoundException);

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      expect(desk.inStock).toBe(5);
      expect(expirationQueue.add).not.toHaveBeenCalled();
    });

    it('rejects coupons belonging to another customer, expired coupons, and category mismatches; normalizes valid coupon code', async () => {
      await expect(
        service.create({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 1 }],
          couponCode: 'WELCOME10', // Liam's coupon
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 1 }],
          couponCode: 'OLD10', // expired
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_uk_plug_1', quantity: 1 }], // electronics only
          couponCode: 'FURNITURE15',
        }),
      ).rejects.toThrow(BadRequestException);

      const created = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
        couponCode: '  furniture15  ',
      });
      expect(created.appliedCouponCode).toBe('FURNITURE15');
      expect(created.discountMinor).toBe(6_750);
    });

    it('preserves immutable product snapshots when catalog product is updated later', async () => {
      const created = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });

      await ctx.db
        .update(productsTable)
        .set({
          name: 'Renamed Desk V2',
          gbpMinor: 99_900,
          category: 'electronics',
        })
        .where(eq(productsTable.id, 'prod_desk_1'));

      const reloaded = await service.findOne(created.id);
      expect(reloaded.items[0].productName).toBe('Standing Desk Pro');
      expect(reloaded.items[0].unitPriceMinor).toBe(45_000);
      expect(reloaded.items[0].category).toBe('furniture');
      expect(reloaded.totalMinor).toBe(54_000);
    });
  });

  describe('findAll and findOne', () => {
    it('lists orders newest-first and throws 404 for unknown order id', async () => {
      expect(await service.findAll()).toEqual([]);

      const first = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      const second = await service.create({
        customerEmail: 'liam@example.ie',
        items: [{ productId: 'prod_monitor_1', quantity: 1 }],
      });

      const list = await service.findAll();
      expect(list.map((o) => o.id)).toEqual([second.id, first.id]);
      expect(list[0].customerEmail).toBe('liam@example.ie');
      expect(list[0].currency).toBe('EUR');

      await expect(
        service.findOne('00000000-0000-4000-8000-000000000000'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('simulatePayment', () => {
    it('allows retrying after a FAILED attempt and completes on SUCCESS', async () => {
      const created = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });

      const failed = await service.simulatePayment(created.id, {
        outcome: 'FAILURE',
      });
      expect(failed.paymentStatus).toBe('FAILED');
      expect(failed.orderStatus).toBe('PENDING');
      expect(emailQueue.add).not.toHaveBeenCalled();

      const paid = await service.simulatePayment(created.id, {
        outcome: 'SUCCESS',
      });
      expect(paid.paymentStatus).toBe('PAID');
      expect(paid.orderStatus).toBe('CONFIRMED');
      expect(paid.emailLogs).toHaveLength(1);
      expect(paid.emailLogs[0].status).toBe('QUEUED');

      const [customer] = await ctx.db
        .select()
        .from(customersTable)
        .where(eq(customersTable.id, 'cust_uk_1'));
      expect(customer.completedOrdersCount).toBe(3);

      expect(expirationQueue.remove).toHaveBeenCalledWith(
        `expire-${created.id}`,
      );
      expect(emailQueue.add).toHaveBeenCalledTimes(1);
    });

    it('completes payment even if enqueueing the confirmation email throws', async () => {
      emailQueue.add.mockRejectedValueOnce(new Error('Redis temporarily down'));

      const created = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });

      const paid = await service.simulatePayment(created.id, {
        outcome: 'SUCCESS',
      });
      expect(paid.paymentStatus).toBe('PAID');
      expect(paid.orderStatus).toBe('CONFIRMED');
    });

    it('rejects double payment and payment after expiresAt has passed', async () => {
      const order1 = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await service.simulatePayment(order1.id, { outcome: 'SUCCESS' });

      await expect(
        service.simulatePayment(order1.id, { outcome: 'SUCCESS' }),
      ).rejects.toThrow(ConflictException);

      const order2 = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await ctx.db
        .update(ordersTable)
        .set({ expiresAt: new Date(Date.now() - 1_000) })
        .where(eq(ordersTable.id, order2.id));

      await expect(
        service.simulatePayment(order2.id, { outcome: 'SUCCESS' }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects payment on EXPIRED/CANCELLED and REFUNDED orders, throws 404 when missing, and tolerates expirationQueue.remove error', async () => {
      await expect(
        service.simulatePayment('00000000-0000-4000-8000-000000000000', {
          outcome: 'SUCCESS',
        }),
      ).rejects.toThrow(NotFoundException);

      const expiredOrder = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await ctx.db
        .update(ordersTable)
        .set({ orderStatus: 'CANCELLED', paymentStatus: 'EXPIRED' })
        .where(eq(ordersTable.id, expiredOrder.id));

      await expect(
        service.simulatePayment(expiredOrder.id, { outcome: 'FAILURE' }),
      ).rejects.toThrow(ConflictException);

      const refundedOrder = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      await service.simulatePayment(refundedOrder.id, { outcome: 'SUCCESS' });
      await service.refund(refundedOrder.id);

      await expect(
        service.simulatePayment(refundedOrder.id, { outcome: 'SUCCESS' }),
      ).rejects.toThrow(ConflictException);

      expirationQueue.remove.mockRejectedValueOnce(new Error('Redis blip'));
      const resilientOrder = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });
      const paid = await service.simulatePayment(resilientOrder.id, {
        outcome: 'SUCCESS',
      });
      expect(paid.paymentStatus).toBe('PAID');
      expect(paid.orderStatus).toBe('CONFIRMED');
    });
  });

  describe('refund', () => {
    it('refunds a PAID multi-item order (including backorderable), restores all stock, and rejects double refund', async () => {
      const created = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [
          { productId: 'prod_desk_1', quantity: 2 },
          { productId: 'prod_chair_1', quantity: 3 },
        ],
      });
      await service.simulatePayment(created.id, { outcome: 'SUCCESS' });

      const refunded = await service.refund(created.id);
      expect(refunded.orderStatus).toBe('REFUNDED');
      expect(refunded.paymentStatus).toBe('REFUNDED');

      const [desk] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_desk_1'));
      const [chair] = await ctx.db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, 'prod_chair_1'));
      expect(desk.inStock).toBe(5);
      expect(chair.inStock).toBe(0);

      await expect(service.refund(created.id)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects refunding unpaid, failed, expired, or non-existent orders', async () => {
      await expect(
        service.refund('00000000-0000-4000-8000-000000000000'),
      ).rejects.toThrow(NotFoundException);

      const created = await service.create({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
      });

      await expect(service.refund(created.id)).rejects.toThrow(
        ConflictException,
      );

      await service.simulatePayment(created.id, { outcome: 'FAILURE' });
      await expect(service.refund(created.id)).rejects.toThrow(
        ConflictException,
      );

      await ctx.db
        .update(ordersTable)
        .set({ orderStatus: 'CANCELLED', paymentStatus: 'EXPIRED' })
        .where(eq(ordersTable.id, created.id));
      await expect(service.refund(created.id)).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
