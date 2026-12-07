import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  customersTable,
  emailLogsTable,
  orderItemsTable,
  ordersTable,
  productsTable,
} from 'shared/db';
import { calculateOrderPricing, getUnitPriceForCurrency } from 'shared/pricing';
import type {
  CreateOrderInput,
  OrderDetailsResponse,
  OrderSummaryResponse,
  SimulatePaymentInput,
} from 'shared/schemas';
import { env } from '../config/env';
import { DRIZZLE_DB, type DrizzleDb } from '../database/database.constants';
import {
  ORDER_EMAIL_QUEUE,
  ORDER_EXPIRATION_QUEUE,
  type OrderEmailJobPayload,
  type OrderExpirationJobPayload,
} from '../queues/queues.constants';

function isIdempotencyConflict(err: unknown): boolean {
  const e = err as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = e?.code ?? e?.cause?.code;
  const constraint = e?.constraint ?? e?.cause?.constraint;
  return (
    code === '23505' && (!constraint || constraint.includes('idempotency'))
  );
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    @InjectQueue(ORDER_EXPIRATION_QUEUE)
    private readonly expirationQueue: Queue<OrderExpirationJobPayload>,
    @InjectQueue(ORDER_EMAIL_QUEUE)
    private readonly emailQueue: Queue<OrderEmailJobPayload>,
  ) {}

  async create(
    input: CreateOrderInput,
    idempotencyKey?: string,
  ): Promise<OrderDetailsResponse> {
    const normalizedKey = idempotencyKey?.trim() || null;
    if (normalizedKey && normalizedKey.length > 128) {
      throw new BadRequestException(
        'Idempotency-Key must be at most 128 characters',
      );
    }

    if (normalizedKey) {
      const [existing] = await this.db
        .select({ id: ordersTable.id })
        .from(ordersTable)
        .where(eq(ordersTable.idempotencyKey, normalizedKey));
      if (existing) {
        return this.findOne(existing.id);
      }
    }

    const normalizedEmail = input.customerEmail.trim().toLowerCase();

    // Merge duplicate productIds in the same cart
    const quantityByProductId = new Map<string, number>();
    for (const item of input.items) {
      quantityByProductId.set(
        item.productId,
        (quantityByProductId.get(item.productId) ?? 0) + item.quantity,
      );
    }

    // Sort IDs to acquire FOR UPDATE locks in a deterministic order (prevents deadlocks)
    const sortedProductIds = Array.from(quantityByProductId.keys()).sort();

    let orderId: string;
    try {
      orderId = await this.db.transaction(async (tx) => {
        const customer = await tx.query.customersTable.findFirst({
          where: eq(sql`lower(${customersTable.email})`, normalizedEmail),
          with: { discountCoupons: true },
        });

        if (!customer) {
          throw new NotFoundException(
            `Customer with email "${input.customerEmail}" does not exist`,
          );
        }

        // Validate optional coupon
        let appliedCoupon: (typeof customer.discountCoupons)[number] | null =
          null;
        if (input.couponCode) {
          const normalizedCode = input.couponCode.trim().toUpperCase();
          appliedCoupon =
            customer.discountCoupons.find(
              (c) => c.code.toUpperCase() === normalizedCode,
            ) ?? null;

          if (!appliedCoupon) {
            throw new BadRequestException(
              `Coupon "${input.couponCode}" is not available for this customer`,
            );
          }

          if (appliedCoupon.expired) {
            throw new BadRequestException(
              `Coupon "${appliedCoupon.code}" has expired`,
            );
          }
        }

        // Lock product rows before checking and deducting stock
        const products = await tx
          .select()
          .from(productsTable)
          .where(inArray(productsTable.id, sortedProductIds))
          .orderBy(asc(productsTable.id))
          .for('update');

        if (products.length !== sortedProductIds.length) {
          const foundIds = new Set(products.map((p) => p.id));
          const missingIds = sortedProductIds.filter((id) => !foundIds.has(id));
          throw new NotFoundException(
            `Products not found: ${missingIds.join(', ')}`,
          );
        }

        const productById = new Map(products.map((p) => [p.id, p]));

        const pricingInputs = sortedProductIds.map((productId) => {
          const product = productById.get(productId)!;
          const quantity = quantityByProductId.get(productId)!;

          const unitPriceMinor = getUnitPriceForCurrency(
            { gbpMinor: product.gbpMinor, eurMinor: product.eurMinor },
            customer.orderCurrency,
          );

          if (unitPriceMinor === null) {
            throw new BadRequestException(
              `Product "${product.name}" is not available in ${customer.orderCurrency}`,
            );
          }

          if (
            !product.allowSellingWhenOutOfStock &&
            product.inStock < quantity
          ) {
            throw new BadRequestException(
              `Insufficient stock for "${product.name}" (available: ${product.inStock}, requested: ${quantity})`,
            );
          }

          return {
            productId: product.id,
            unitPriceMinor,
            quantity,
            category: product.category,
          };
        });

        let breakdown: ReturnType<typeof calculateOrderPricing>;
        try {
          breakdown = calculateOrderPricing({
            items: pricingInputs,
            deliveryCountry: customer.deliveryCountry,
            coupon: appliedCoupon,
          });
        } catch (err) {
          throw new BadRequestException(
            err instanceof Error ? err.message : 'Invalid pricing calculation',
          );
        }

        // Reserve stock
        for (const productId of sortedProductIds) {
          const quantity = quantityByProductId.get(productId)!;
          await tx
            .update(productsTable)
            .set({ inStock: sql`${productsTable.inStock} - ${quantity}` })
            .where(eq(productsTable.id, productId));
        }

        const now = new Date();
        const expiresAt = new Date(now.getTime() + env.orderExpirationMs);

        const [order] = await tx
          .insert(ordersTable)
          .values({
            customerId: customer.id,
            deliveryCountry: customer.deliveryCountry,
            currency: customer.orderCurrency,
            appliedCouponCode: breakdown.appliedCouponCode,
            subtotalMinor: breakdown.subtotalMinor,
            discountMinor: breakdown.discountMinor,
            vatRatePercent: breakdown.vatRatePercent,
            vatMinor: breakdown.vatMinor,
            totalMinor: breakdown.totalMinor,
            orderStatus: 'PENDING',
            paymentStatus: 'PENDING',
            expiresAt,
            createdAt: now,
            updatedAt: now,
            idempotencyKey: normalizedKey,
          })
          .returning({ id: ordersTable.id });

        await tx.insert(orderItemsTable).values(
          breakdown.lines.map((line) => {
            const product = productById.get(line.productId)!;
            return {
              orderId: order.id,
              productId: product.id,
              productNameSnapshot: product.name,
              categorySnapshot: product.category,
              unitPriceMinorSnapshot: line.unitPriceMinor,
              quantity: line.quantity,
              lineSubtotalMinor: line.lineSubtotalMinor,
              lineDiscountMinor: line.lineDiscountMinor,
            };
          }),
        );

        return order.id;
      });
    } catch (err) {
      if (normalizedKey && isIdempotencyConflict(err)) {
        const [existing] = await this.db
          .select({ id: ordersTable.id })
          .from(ordersTable)
          .where(eq(ordersTable.idempotencyKey, normalizedKey));
        if (existing) {
          return this.findOne(existing.id);
        }
      }
      throw err;
    }

    // Schedule delayed expiration independently of browser/API lifecycle;
    // a transient Redis error must not fail a committed order (reconciliation sweep handles it)
    try {
      await this.expirationQueue.add(
        'expire-order',
        { orderId },
        {
          jobId: `expire-${orderId}`,
          delay: env.orderExpirationMs,
          removeOnComplete: true,
        },
      );
    } catch (err) {
      this.logger.warn(
        `Failed to enqueue expiration for order ${orderId}; reconciliation sweep will handle it: ${String(err)}`,
      );
    }

    return this.findOne(orderId);
  }

  async findAll(): Promise<OrderSummaryResponse[]> {
    const orders = await this.db.query.ordersTable.findMany({
      with: { customer: true },
      orderBy: [desc(ordersTable.createdAt)],
    });

    return orders.map((order) => ({
      id: order.id,
      customerId: order.customerId,
      customerEmail: order.customer.email,
      customerName: order.customer.name,
      deliveryCountry: order.deliveryCountry,
      currency: order.currency,
      appliedCouponCode: order.appliedCouponCode,
      subtotalMinor: order.subtotalMinor,
      discountMinor: order.discountMinor,
      vatRatePercent: order.vatRatePercent,
      vatMinor: order.vatMinor,
      totalMinor: order.totalMinor,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      expiresAt: order.expiresAt.toISOString(),
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    }));
  }

  async findOne(id: string): Promise<OrderDetailsResponse> {
    const order = await this.db.query.ordersTable.findFirst({
      where: eq(ordersTable.id, id),
      with: {
        customer: true,
        items: true,
        emailLogs: {
          orderBy: [desc(emailLogsTable.createdAt)],
        },
      },
    });

    if (!order) {
      throw new NotFoundException(`Order "${id}" not found`);
    }

    return {
      id: order.id,
      customerId: order.customerId,
      customerEmail: order.customer.email,
      customerName: order.customer.name,
      deliveryCountry: order.deliveryCountry,
      currency: order.currency,
      appliedCouponCode: order.appliedCouponCode,
      subtotalMinor: order.subtotalMinor,
      discountMinor: order.discountMinor,
      vatRatePercent: order.vatRatePercent,
      vatMinor: order.vatMinor,
      totalMinor: order.totalMinor,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      expiresAt: order.expiresAt.toISOString(),
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.productNameSnapshot,
        category: item.categorySnapshot,
        unitPriceMinor: item.unitPriceMinorSnapshot,
        quantity: item.quantity,
        lineSubtotalMinor: item.lineSubtotalMinor,
        lineDiscountMinor: item.lineDiscountMinor,
      })),
      emailLogs: order.emailLogs.map((log) => ({
        id: log.id,
        orderId: log.orderId,
        recipientEmail: log.recipientEmail,
        status: log.status,
        attempts: log.attempts,
        lastError: log.lastError,
        createdAt: log.createdAt.toISOString(),
        sentAt: log.sentAt ? log.sentAt.toISOString() : null,
      })),
    };
  }

  async simulatePayment(
    id: string,
    input: SimulatePaymentInput,
  ): Promise<OrderDetailsResponse> {
    const emailJob = await this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, id))
        .for('update');

      if (!order) {
        throw new NotFoundException(`Order "${id}" not found`);
      }

      if (order.paymentStatus === 'PAID') {
        throw new ConflictException('Order has already been paid');
      }

      if (order.paymentStatus === 'REFUNDED') {
        throw new ConflictException('Order has already been refunded');
      }

      if (
        order.paymentStatus === 'EXPIRED' ||
        order.orderStatus === 'CANCELLED'
      ) {
        throw new ConflictException('Order has expired and cannot be paid');
      }

      if (order.expiresAt.getTime() <= Date.now()) {
        throw new ConflictException(
          'Order payment window has elapsed and can no longer be paid',
        );
      }

      const now = new Date();

      if (input.outcome === 'FAILURE') {
        await tx
          .update(ordersTable)
          .set({ paymentStatus: 'FAILED', updatedAt: now })
          .where(eq(ordersTable.id, id));
        return null;
      }

      // SUCCESS path
      await tx
        .update(ordersTable)
        .set({
          orderStatus: 'CONFIRMED',
          paymentStatus: 'PAID',
          updatedAt: now,
        })
        .where(eq(ordersTable.id, id));

      await tx
        .update(customersTable)
        .set({
          completedOrdersCount: sql`${customersTable.completedOrdersCount} + 1`,
        })
        .where(eq(customersTable.id, order.customerId));

      const [customer] = await tx
        .select({ email: customersTable.email })
        .from(customersTable)
        .where(eq(customersTable.id, order.customerId));

      const [emailLog] = await tx
        .insert(emailLogsTable)
        .values({
          orderId: order.id,
          recipientEmail: customer.email,
          status: 'QUEUED',
          attempts: 0,
        })
        .returning({ id: emailLogsTable.id });

      return { orderId: order.id, emailLogId: emailLog.id };
    });

    if (emailJob) {
      // Best-effort removal of the pending expiration timer
      try {
        await this.expirationQueue.remove(`expire-${id}`);
      } catch (err) {
        this.logger.warn(
          `Could not remove expiration job for paid order ${id}: ${String(err)}`,
        );
      }

      // Enqueue confirmation email asynchronously; failure must never affect payment
      try {
        await this.emailQueue.add('send-confirmation', emailJob, {
          jobId: `email-${emailJob.emailLogId}`,
        });
      } catch (err) {
        this.logger.error(
          `Failed to enqueue confirmation email for order ${id}: ${String(err)}`,
        );
      }
    }

    return this.findOne(id);
  }

  async refund(id: string): Promise<OrderDetailsResponse> {
    await this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, id))
        .for('update');

      if (!order) {
        throw new NotFoundException(`Order "${id}" not found`);
      }

      if (order.paymentStatus === 'REFUNDED') {
        throw new ConflictException('Order has already been refunded');
      }

      if (order.paymentStatus !== 'PAID') {
        throw new ConflictException(
          `Only paid orders can be refunded (current status: ${order.paymentStatus})`,
        );
      }

      const items = await tx
        .select()
        .from(orderItemsTable)
        .where(eq(orderItemsTable.orderId, id));

      const sortedProductIds = Array.from(
        new Set(items.map((i) => i.productId)),
      ).sort();

      if (sortedProductIds.length > 0) {
        await tx
          .select()
          .from(productsTable)
          .where(inArray(productsTable.id, sortedProductIds))
          .orderBy(asc(productsTable.id))
          .for('update');

        for (const item of items) {
          await tx
            .update(productsTable)
            .set({ inStock: sql`${productsTable.inStock} + ${item.quantity}` })
            .where(eq(productsTable.id, item.productId));
        }
      }

      await tx
        .update(ordersTable)
        .set({
          orderStatus: 'REFUNDED',
          paymentStatus: 'REFUNDED',
          updatedAt: new Date(),
        })
        .where(eq(ordersTable.id, id));
    });

    return this.findOne(id);
  }
}
