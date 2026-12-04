import { Inject, Injectable } from '@nestjs/common';
import { asc } from 'drizzle-orm';
import { productsTable } from 'shared/db';
import type { ProductResponse } from 'shared/schemas';
import { DRIZZLE_DB, type DrizzleDb } from '../database/database.constants';

@Injectable()
export class ProductsService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: DrizzleDb) {}

  async findAll(): Promise<ProductResponse[]> {
    const rows = await this.db
      .select()
      .from(productsTable)
      .orderBy(asc(productsTable.name));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      shortDescription: row.shortDescription,
      inStock: row.inStock,
      allowSellingWhenOutOfStock: row.allowSellingWhenOutOfStock,
      category: row.category,
      priceList: {
        gbpMinor: row.gbpMinor,
        eurMinor: row.eurMinor,
      },
    }));
  }
}
