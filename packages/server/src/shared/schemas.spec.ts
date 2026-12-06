import { describe, expect, it } from 'vitest';
import {
  CreateOrderSchema,
  CustomerLookupQuerySchema,
  SimulatePaymentSchema,
} from 'shared/schemas';

describe('Shared Zod Request Schemas', () => {
  describe('CreateOrderSchema', () => {
    it('accepts a valid order payload with optional or nullable couponCode', () => {
      const valid = CreateOrderSchema.parse({
        customerEmail: 'alice@example.co.uk',
        items: [{ productId: 'prod_desk_1', quantity: 2 }],
        couponCode: '  FURNITURE15  ',
      });

      expect(valid.couponCode).toBe('FURNITURE15');

      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 1 }],
          couponCode: null,
        }).success,
      ).toBe(true);
    });

    it('rejects invalid email, empty items, non-positive or fractional quantities, and blank coupon', () => {
      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'not-an-email',
          items: [{ productId: 'prod_desk_1', quantity: 1 }],
        }).success,
      ).toBe(false);

      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'alice@example.co.uk',
          items: [],
        }).success,
      ).toBe(false);

      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 0 }],
        }).success,
      ).toBe(false);

      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 1.5 }],
        }).success,
      ).toBe(false);

      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: '', quantity: 1 }],
        }).success,
      ).toBe(false);

      expect(
        CreateOrderSchema.safeParse({
          customerEmail: 'alice@example.co.uk',
          items: [{ productId: 'prod_desk_1', quantity: 1 }],
          couponCode: '   ',
        }).success,
      ).toBe(false);
    });
  });

  describe('SimulatePaymentSchema', () => {
    it('accepts SUCCESS and FAILURE outcomes and rejects unknown values', () => {
      expect(
        SimulatePaymentSchema.safeParse({ outcome: 'SUCCESS' }).success,
      ).toBe(true);
      expect(
        SimulatePaymentSchema.safeParse({ outcome: 'FAILURE' }).success,
      ).toBe(true);
      expect(
        SimulatePaymentSchema.safeParse({ outcome: 'PENDING' }).success,
      ).toBe(false);
    });
  });

  describe('CustomerLookupQuerySchema', () => {
    it('validates email query parameter', () => {
      expect(
        CustomerLookupQuerySchema.safeParse({ email: 'liam@example.ie' })
          .success,
      ).toBe(true);
      expect(
        CustomerLookupQuerySchema.safeParse({ email: 'invalid' }).success,
      ).toBe(false);
    });
  });
});
