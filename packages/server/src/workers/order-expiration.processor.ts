import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  customersTable,
  orderItemsTable,
  ordersTable,
  productsTable,
} from 'shared/db';
import { DRIZZLE_DB, type DrizzleDb } from '../database/database.constants';
import {
  ORDER_EXPIRATION_QUEUE,
  type OrderExpirationJobPayload,
} from '../queues/queues.constants';

@Processor(ORDER_EXPIRATION_QUEUE)
export class OrderExpirationProcessor extends WorkerHost {
  private readonly logger = new Logger(OrderExpirationProcessor.name);

  constructor(@Inject(DRIZZLE_DB) private readonly db: DrizzleDb) {
    super();
  }

  async process(job: Job<OrderExpirationJobPayload>): Promise<void> {
    const { orderId } = job.data;

    const expired = await this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId))
        .for('update');

      if (!order) {
        this.logger.warn(`Order ${orderId} not found during expiration check`);
        return false;
      }

      // Safe no-op if already paid, refunded, or expired
      if (
        order.paymentStatus !== 'PENDING' &&
        order.paymentStatus !== 'FAILED'
      ) {
        return false;
      }

      const items = await tx
        .select()
        .from(orderItemsTable)
        .where(eq(orderItemsTable.orderId, orderId));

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
          orderStatus: 'CANCELLED',
          paymentStatus: 'EXPIRED',
          updatedAt: new Date(),
        })
        .where(eq(ordersTable.id, orderId));

      await tx
        .update(customersTable)
        .set({
          abandonedOrdersCount: sql`${customersTable.abandonedOrdersCount} + 1`,
        })
        .where(eq(customersTable.id, order.customerId));

      return true;
    });

    if (expired) {
      this.logger.log(`Order ${orderId} expired; stock restored`);
    }
  }
}
