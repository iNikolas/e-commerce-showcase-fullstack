import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { env } from '../config/env';
import { ORDER_EMAIL_QUEUE, ORDER_EXPIRATION_QUEUE } from './queues.constants';

@Global()
@Module({
  imports: [
    BullModule.forRoot({
      connection: {
        host: env.redisHost,
        port: env.redisPort,
        db: env.redisDb,
      },
    }),
    BullModule.registerQueue(
      { name: ORDER_EXPIRATION_QUEUE },
      {
        name: ORDER_EMAIL_QUEUE,
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 2_000 },
          removeOnComplete: 100,
          removeOnFail: false,
        },
      },
    ),
  ],
  exports: [BullModule],
})
export class QueuesModule {}
