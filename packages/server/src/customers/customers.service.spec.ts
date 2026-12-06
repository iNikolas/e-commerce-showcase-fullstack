import { NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbContext } from '../test/pglite.helper';
import { CustomersService } from './customers.service';

describe('CustomersService (PGlite Integration)', () => {
  let ctx: TestDbContext;
  let service: CustomersService;

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();
    service = new CustomersService(ctx.db);
  });

  it('finds a customer case-insensitively with trimmed email and returns profile + coupons', async () => {
    const customer = await service.findByEmail('  ALICE@Example.co.uk  ');

    expect(customer).toMatchObject({
      id: 'cust_uk_1',
      name: 'Alice Thompson',
      email: 'alice@example.co.uk',
      deliveryCountry: 'GB',
      orderCurrency: 'GBP',
      completedOrdersCount: 2,
      abandonedOrdersCount: 0,
    });
    expect(customer.discountCoupons).toHaveLength(2);
    expect(customer.discountCoupons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'FURNITURE15',
          expired: false,
          discountPercentage: 15,
          category: 'furniture',
        }),
        expect.objectContaining({
          code: 'OLD10',
          expired: true,
          discountPercentage: 10,
          category: null,
        }),
      ]),
    );
  });

  it('throws NotFoundException when email does not exist', async () => {
    await expect(service.findByEmail('unknown@example.com')).rejects.toThrow(
      NotFoundException,
    );
  });
});
