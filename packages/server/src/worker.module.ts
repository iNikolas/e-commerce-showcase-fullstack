import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { QueuesModule } from './queues/queues.module';
import { OrderEmailProcessor } from './workers/order-email.processor';
import { OrderExpirationProcessor } from './workers/order-expiration.processor';
import { ReconciliationService } from './workers/reconciliation.service';

@Module({
  imports: [DatabaseModule, QueuesModule],
  providers: [OrderExpirationProcessor, OrderEmailProcessor, ReconciliationService],
})
export class WorkerModule {}