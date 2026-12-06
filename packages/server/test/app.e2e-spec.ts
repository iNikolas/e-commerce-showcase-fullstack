import 'reflect-metadata';
import { getQueueToken } from '@nestjs/bullmq';
import {
  type INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomersController } from '../src/customers/customers.controller';
import { CustomersService } from '../src/customers/customers.service';
import { DRIZZLE_DB } from '../src/database/database.constants';
import { OrdersController } from '../src/orders/orders.controller';
import { OrdersService } from '../src/orders/orders.service';
import { ProductsController } from '../src/products/products.controller';
import { ProductsService } from '../src/products/products.service';
import {
  ORDER_EMAIL_QUEUE,
  ORDER_EXPIRATION_QUEUE,
} from '../src/queues/queues.constants';
import { createTestDb, type TestDbContext } from '../src/test/pglite.helper';

describe('Fena Orders API (e2e)', () => {
  let ctx: TestDbContext;
  let app: INestApplication<App>;

  beforeAll(async () => {
    ctx = await createTestDb();

    const mockQueue = {
      add: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(1),
    };

    const moduleFixture = await Test.createTestingModule({
      controllers: [ProductsController, CustomersController, OrdersController],
      providers: [
        ProductsService,
        CustomersService,
        OrdersService,
        { provide: DRIZZLE_DB, useValue: ctx.db },
        { provide: getQueueToken(ORDER_EXPIRATION_QUEUE), useValue: mockQueue },
        { provide: getQueueToken(ORDER_EMAIL_QUEUE), useValue: mockQueue },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();
  });

  it('validates HTTP route params and payloads via ParseUUIDPipe and StandardSchemaValidationPipe', async () => {
    await request(app.getHttpServer()).get('/orders/not-a-uuid').expect(400);

    await request(app.getHttpServer())
      .post('/orders')
      .send({ customerEmail: 'not-an-email', items: [] })
      .expect(400);

    await request(app.getHttpServer())
      .post('/orders/00000000-0000-4000-8000-000000000000/pay')
      .send({ outcome: 'INVALID' })
      .expect(400);
  });

  it('completes the full order API flow from lookup and creation to payment and refund', async () => {
    const customerRes = await request(app.getHttpServer())
      .get('/customers/lookup?email=alice@example.co.uk')
      .expect(200);
    expect(customerRes.body.orderCurrency).toBe('GBP');

    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .send({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 1 }],
        couponCode: 'FURNITURE15',
      })
      .expect(201);

    const orderId = createRes.body.id as string;

    const payRes = await request(app.getHttpServer())
      .post(`/orders/${orderId}/pay`)
      .send({ outcome: 'SUCCESS' })
      .expect(200);
    expect(payRes.body.orderStatus).toBe('CONFIRMED');
    expect(payRes.body.paymentStatus).toBe('PAID');

    const refundRes = await request(app.getHttpServer())
      .post(`/orders/${orderId}/refund`)
      .expect(200);
    expect(refundRes.body.orderStatus).toBe('REFUNDED');
    expect(refundRes.body.paymentStatus).toBe('REFUNDED');
  });
});
