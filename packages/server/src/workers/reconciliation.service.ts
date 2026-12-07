import { InjectQueue } from '@nestjs/bullmq';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { and, eq, lte } from 'drizzle-orm';
import { emailLogsTable, ordersTable } from 'shared/db';
import { DRIZZLE_DB, type DrizzleDb } from '../database/database.constants';
import {
  ORDER_EMAIL_QUEUE,
  type OrderEmailJobPayload,
  type OrderExpirationJobPayload,
} from '../queues/queues.constants';
import { OrderExpirationProcessor } from './order-expiration.processor';

const BATCH_LIMIT = 50;

@Injectable()
export class ReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReconciliationService.name);
  private readonly intervalMs = Number(
    process.env.RECONCILE_INTERVAL_MS ?? 30_000,
  );
  private readonly stuckEmailAgeMs = Number(
    process.env.STUCK_EMAIL_AGE_MS ?? 30_000,
  );
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    @InjectQueue(ORDER_EMAIL_QUEUE)
    private readonly emailQueue: Queue<OrderEmailJobPayload>,
    private readonly expirationProcessor: OrderExpirationProcessor,
  ) {}

  onModuleInit(): void {
    void this.runSweep();
    this.timer = setInterval(() => void this.runSweep(), this.intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runSweep(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      await this.sweepOverdueOrders();
      await this.sweepStuckEmails();
    } catch (err) {
      this.logger.warn(
        `Reconciliation sweep failed: ${(err as Error).message}`,
      );
    } finally {
      this.isRunning = false;
    }
  }

  private async sweepOverdueOrders(): Promise<void> {
    const overdue = await this.db
      .select({ id: ordersTable.id })
      .from(ordersTable)
      .where(
        and(
          eq(ordersTable.orderStatus, 'PENDING'),
          lte(ordersTable.expiresAt, new Date()),
        ),
      )
      .limit(BATCH_LIMIT);

    for (const row of overdue) {
      try {
        await this.expirationProcessor.process({
          data: { orderId: row.id },
        } as Job<OrderExpirationJobPayload>);
      } catch (err) {
        this.logger.warn(
          `Failed to reconcile expired order ${row.id}: ${(err as Error).message}`,
        );
      }
    }
  }

  private async sweepStuckEmails(): Promise<void> {
    const cutoff = new Date(Date.now() - this.stuckEmailAgeMs);
    const stuck = await this.db
      .select({ id: emailLogsTable.id, orderId: emailLogsTable.orderId })
      .from(emailLogsTable)
      .where(
        and(
          eq(emailLogsTable.status, 'QUEUED'),
          eq(emailLogsTable.attempts, 0),
          lte(emailLogsTable.createdAt, cutoff),
        ),
      )
      .limit(BATCH_LIMIT);

    for (const log of stuck) {
      try {
        await this.emailQueue.add(
          'send-confirmation',
          { orderId: log.orderId, emailLogId: log.id },
          {
            jobId: `email-${log.id}`,
            attempts: 5,
            backoff: { type: 'exponential', delay: 2_000 },
          },
        );
      } catch (err) {
        this.logger.warn(
          `Failed to re-enqueue email log ${log.id}: ${(err as Error).message}`,
        );
      }
    }
  }
}
