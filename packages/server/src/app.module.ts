import { Module } from '@nestjs/common';
import { CustomersModule } from './customers/customers.module';
import { DatabaseModule } from './database/database.module';
import { OrdersModule } from './orders/orders.module';
import { ProductsModule } from './products/products.module';
import { QueuesModule } from './queues/queues.module';

@Module({
  imports: [
    DatabaseModule,
    QueuesModule,
    ProductsModule,
    CustomersModule,
    OrdersModule,
  ],
})
export class AppModule {}