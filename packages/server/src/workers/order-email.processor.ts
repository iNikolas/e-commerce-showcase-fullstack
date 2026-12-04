import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import { emailLogsTable, ordersTable } from 'shared/db';
import { formatMinorCurrency } from 'shared/pricing';
import { env } from '../config/env';
import { DRIZZLE_DB, type DrizzleDb } from '../database/database.constants';
import {
  ORDER_EMAIL_QUEUE,
  type OrderEmailJobPayload,
} from '../queues/queues.constants';

@Processor(ORDER_EMAIL_QUEUE)
export class OrderEmailProcessor extends WorkerHost {
  private readonly logger = new Logger(OrderEmailProcessor.name);

  constructor(@Inject(DRIZZLE_DB) private readonly db: DrizzleDb) {
    super();
  }

  async process(job: Job<OrderEmailJobPayload>): Promise<void> {
    const { orderId, emailLogId } = job.data;
    const attempt = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? 5;

    try {
      const order = await this.db.query.ordersTable.findFirst({
        where: eq(ordersTable.id, orderId),
        with: { customer: true, items: true },
      });

      if (!order) {
        throw new Error(`Order ${orderId} not found for email confirmation`);
      }

      // Optional transient failure simulation on attempt 1 to demonstrate retry resilience
      if (env.simulateEmailFailureOnce && attempt === 1) {
        throw new Error('Simulated transient SMTP timeout (attempt 1)');
      }

      // Simulate brief outbound SMTP latency
      await new Promise((resolve) => setTimeout(resolve, 150));

      const totalFormatted = formatMinorCurrency(
        order.totalMinor,
        order.currency,
      );

      this.logger.log(
        `[SIMULATED EMAIL SENT] To: ${order.customer.email} | Order: ${order.id} | ` +
          `Items: ${order.items.length} | Total: ${totalFormatted} (attempt ${attempt})`,
      );

      await this.db
        .update(emailLogsTable)
        .set({
          status: 'SENT',
          attempts: attempt,
          lastError: null,
          sentAt: new Date(),
        })
        .where(eq(emailLogsTable.id, emailLogId));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isFinalAttempt = attempt >= maxAttempts;

      await this.db
        .update(emailLogsTable)
        .set({
          status: isFinalAttempt ? 'FAILED' : 'QUEUED',
          attempts: attempt,
          lastError: message,
        })
        .where(eq(emailLogsTable.id, emailLogId));

      this.logger.warn(
        `Email attempt ${attempt}/${maxAttempts} failed for order ${orderId}: ${message}`,
      );

      // Rethrow so BullMQ schedules the next exponential-backoff retry
      throw err;
    }
  }
}
