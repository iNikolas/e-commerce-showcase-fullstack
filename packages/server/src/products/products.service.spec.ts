import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbContext } from '../test/pglite.helper';
import { ProductsService } from './products.service';

describe('ProductsService (PGlite Integration)', () => {
  let ctx: TestDbContext;
  let service: ProductsService;

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.resetAndSeed();
    service = new ProductsService(ctx.db);
  });

  it('lists all products sorted alphabetically by name with priceList and stock flags', async () => {
    const products = await service.findAll();

    expect(products.map((p) => p.name)).toEqual([
      '27-inch 4K IPS Monitor',
      'Ergonomic Mesh Chair',
      'Hardcover Dot Notebook',
      'Standing Desk Pro',
      'UK Smart Power Strip',
    ]);

    const ukPlug = products.find((p) => p.id === 'prod_uk_plug_1');
    expect(ukPlug).toEqual({
      id: 'prod_uk_plug_1',
      name: 'UK Smart Power Strip',
      shortDescription: 'GBP-only product',
      inStock: 10,
      allowSellingWhenOutOfStock: false,
      category: 'electronics',
      priceList: {
        gbpMinor: 3_500,
        eurMinor: null,
      },
    });

    const chair = products.find((p) => p.id === 'prod_chair_1');
    expect(chair?.inStock).toBe(0);
    expect(chair?.allowSellingWhenOutOfStock).toBe(true);
  });
});
