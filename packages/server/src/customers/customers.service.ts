import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { customersTable } from 'shared/db';
import type { CustomerResponse } from 'shared/schemas';
import { DRIZZLE_DB, type DrizzleDb } from '../database/database.constants';

@Injectable()
export class CustomersService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: DrizzleDb) {}

  async findByEmail(email: string): Promise<CustomerResponse> {
    const normalizedEmail = email.trim().toLowerCase();

    const customer = await this.db.query.customersTable.findFirst({
      where: eq(sql`lower(${customersTable.email})`, normalizedEmail),
      with: {
        discountCoupons: true,
      },
    });

    if (!customer) {
      throw new NotFoundException(`Customer with email "${email}" not found`);
    }

    return {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      deliveryCountry: customer.deliveryCountry,
      orderCurrency: customer.orderCurrency,
      completedOrdersCount: customer.completedOrdersCount,
      abandonedOrdersCount: customer.abandonedOrdersCount,
      discountCoupons: customer.discountCoupons.map((coupon) => ({
        id: coupon.id,
        code: coupon.code,
        expired: coupon.expired,
        discountPercentage: coupon.discountPercentage,
        category: coupon.category,
      })),
    };
  }
}
