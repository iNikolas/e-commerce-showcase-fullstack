import 'reflect-metadata';
import { getQueueToken } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ParseUUIDPipe,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  CreateOrderSchema,
  CustomerLookupQuerySchema,
  CustomerResponseSchema,
  OrderDetailsResponseSchema,
  OrderSummaryResponseSchema,
  ProductResponseSchema,
  SimulatePaymentSchema,
} from 'shared/schemas';
import { CustomersController } from './customers/customers.controller';
import { CustomersService } from './customers/customers.service';
import { DRIZZLE_DB } from './database/database.constants';
import { OrdersController } from './orders/orders.controller';
import { OrdersService } from './orders/orders.service';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';
import {
  ORDER_EMAIL_QUEUE,
  ORDER_EXPIRATION_QUEUE,
} from './queues/queues.constants';
import { createTestDb, type TestDbContext } from './test/pglite.helper';

describe('Controllers & Validation Pipes Integration (NestJS DI + PGlite)', () => {
  let ctx: TestDbContext;
  let productsController: ProductsController;
  let customersController: CustomersController;
  let ordersController: OrdersController;
  const schemaPipe = new StandardSchemaValidationPipe();
  const uuidPipe = new ParseUUIDPipe();

  beforeAll(async () => {
    ctx = await createTestDb();

    const mockQueue = {
      add: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(1),
    };

    const moduleRef = await Test.createTestingModule({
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

    productsController = moduleRef.get(ProductsController);
    customersController = moduleRef.get(CustomersController);
    ordersController = moduleRef.get(OrdersController);
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();
  });

  it('ProductsController.findAll returns schema-valid catalog items', async () => {
    const products = await productsController.findAll();
    expect(products).toHaveLength(5);
    for (const item of products) {
      expect(ProductResponseSchema.safeParse(item).success).toBe(true);
    }
  });

  it('CustomersController.lookup validates query via StandardSchemaValidationPipe and handles found/missing', async () => {
    await expect(
      schemaPipe.transform(
        { email: 'not-valid' },
        { type: 'query', metatype: Object, schema: CustomerLookupQuerySchema },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      customersController.lookup({ email: 'missing@example.com' }),
    ).rejects.toThrow(NotFoundException);

    const parsedQuery = await schemaPipe.transform(
      { email: 'alice@example.co.uk' },
      { type: 'query', metatype: Object, schema: CustomerLookupQuerySchema },
    );
    expect(parsedQuery).toEqual({
      email: 'alice@example.co.uk',
    });

    const customer = await customersController.lookup({
      email: 'alice@example.co.uk',
    });
    expect(CustomerResponseSchema.safeParse(customer).success).toBe(true);
    expect(customer.id).toBe('cust_uk_1');
  });

  it('OrdersController validates payloads/UUIDs and executes create -> list -> detail -> pay -> refund', async () => {
    await expect(
      uuidPipe.transform('not-a-uuid', { type: 'param', data: 'id' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      schemaPipe.transform(
        { customerEmail: 'bad', items: [] },
        { type: 'body', metatype: Object, schema: CreateOrderSchema },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      schemaPipe.transform(
        { outcome: 'INVALID' },
        { type: 'body', metatype: Object, schema: SimulatePaymentSchema },
      ),
    ).rejects.toThrow(BadRequestException);

    const validatedCreateBody = (await schemaPipe.transform(
      {
        customerEmail: 'liam@example.ie',
        items: [{ productId: 'prod_monitor_1', quantity: 1 }],
        couponCode: '  TECH20  ',
      },
      { type: 'body', metatype: Object, schema: CreateOrderSchema },
    )) as Parameters<OrdersController['create']>[0];
    expect(validatedCreateBody.couponCode).toBe('TECH20');

    const created = await ordersController.create(validatedCreateBody);
    expect(OrderDetailsResponseSchema.safeParse(created).success).toBe(true);
    expect(created.orderStatus).toBe('PENDING');

    const list = await ordersController.findAll();
    expect(list).toHaveLength(1);
    expect(OrderSummaryResponseSchema.safeParse(list[0]).success).toBe(true);

    const validId = await uuidPipe.transform(created.id, {
      type: 'param',
      data: 'id',
    });
    expect(validId).toBe(created.id);
    const orderId = validId as string;

    const fetched = await ordersController.findOne(orderId);
    expect(fetched.id).toBe(created.id);

    await expect(ordersController.refund(orderId)).rejects.toThrow(
      ConflictException,
    );

    const failed = await ordersController.simulatePayment(orderId, {
      outcome: 'FAILURE',
    });
    expect(failed.paymentStatus).toBe('FAILED');

    const paid = await ordersController.simulatePayment(orderId, {
      outcome: 'SUCCESS',
    });
    expect(OrderDetailsResponseSchema.parse(paid).paymentStatus).toBe('PAID');

    await expect(
      ordersController.simulatePayment(orderId, { outcome: 'SUCCESS' }),
    ).rejects.toThrow(ConflictException);

    const refunded = await ordersController.refund(orderId);
    expect(OrderDetailsResponseSchema.parse(refunded).paymentStatus).toBe(
      'REFUNDED',
    );
  });
});
