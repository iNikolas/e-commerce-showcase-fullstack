import { describe, expect, it } from 'vitest';
import {
  calculateOrderPricing,
  formatMinorCurrency,
  getUnitPriceForCurrency,
} from 'shared/pricing';

describe('calculateOrderPricing', () => {
  it('calculates GB standard VAT (20%) with no coupon', () => {
    const result = calculateOrderPricing({
      deliveryCountry: 'GB',
      items: [
        {
          productId: 'prod_desk_1',
          unitPriceMinor: 45_000,
          quantity: 2,
          category: 'furniture',
        },
      ],
    });

    expect(result).toEqual({
      lines: [
        {
          productId: 'prod_desk_1',
          unitPriceMinor: 45_000,
          quantity: 2,
          lineSubtotalMinor: 90_000,
          lineDiscountMinor: 0,
        },
      ],
      subtotalMinor: 90_000,
      discountMinor: 0,
      taxableMinor: 90_000,
      vatRatePercent: 20,
      vatMinor: 18_000,
      totalMinor: 108_000,
      appliedCouponCode: null,
    });
  });

  it('applies a global (null-category) coupon before IE standard VAT (23%)', () => {
    const result = calculateOrderPricing({
      deliveryCountry: 'IE',
      items: [
        {
          productId: 'prod_desk_1',
          unitPriceMinor: 52_000,
          quantity: 1,
          category: 'furniture',
        },
        {
          productId: 'prod_monitor_1',
          unitPriceMinor: 44_000,
          quantity: 2,
          category: 'electronics',
        },
      ],
      coupon: {
        code: 'WELCOME10',
        discountPercentage: 10,
        category: null,
        expired: false,
      },
    });

    expect(result.subtotalMinor).toBe(140_000);
    expect(result.discountMinor).toBe(14_000);
    expect(result.taxableMinor).toBe(126_000);
    expect(result.vatRatePercent).toBe(23);
    expect(result.vatMinor).toBe(28_980);
    expect(result.totalMinor).toBe(154_980);
    expect(result.appliedCouponCode).toBe('WELCOME10');
  });

  it('applies a category-scoped coupon only to matching items', () => {
    const result = calculateOrderPricing({
      deliveryCountry: 'GB',
      items: [
        {
          productId: 'prod_desk_1',
          unitPriceMinor: 45_000,
          quantity: 1,
          category: 'furniture',
        },
        {
          productId: 'prod_monitor_1',
          unitPriceMinor: 38_000,
          quantity: 1,
          category: 'electronics',
        },
        {
          productId: 'prod_notebook_1',
          unitPriceMinor: 1_500,
          quantity: 1,
          category: null,
        },
      ],
      coupon: {
        code: 'FURNITURE15',
        discountPercentage: 15,
        category: 'furniture',
        expired: false,
      },
    });

    expect(result.lines.map((l) => l.lineDiscountMinor)).toEqual([6_750, 0, 0]);
    expect(result.subtotalMinor).toBe(84_500);
    expect(result.discountMinor).toBe(6_750);
    expect(result.taxableMinor).toBe(77_750);
    expect(result.vatMinor).toBe(15_550);
    expect(result.totalMinor).toBe(93_300);
  });

  it('rounds discounts and VAT cleanly in integer minor units including .5 ties', () => {
    const result = calculateOrderPricing({
      deliveryCountry: 'IE',
      items: [
        {
          productId: 'prod_odd',
          unitPriceMinor: 333,
          quantity: 1,
          category: 'furniture',
        },
      ],
      coupon: {
        code: 'FURNITURE15',
        discountPercentage: 15,
        category: 'furniture',
        expired: false,
      },
    });

    // 333 * 15% = 49.95 -> 50; taxable = 283; 283 * 23% = 65.09 -> 65
    expect(result.discountMinor).toBe(50);
    expect(result.taxableMinor).toBe(283);
    expect(result.vatMinor).toBe(65);
    expect(result.totalMinor).toBe(348);

    const halfTie = calculateOrderPricing({
      deliveryCountry: 'GB',
      items: [
        {
          productId: 'prod_tie',
          unitPriceMinor: 105,
          quantity: 1,
          category: 'furniture',
        },
      ],
      coupon: {
        code: 'TEN',
        discountPercentage: 10,
        category: null,
        expired: false,
      },
    });

    // 105 * 10% = 10.5 -> 11; taxable = 94; 94 * 20% = 18.8 -> 19
    expect(halfTie.discountMinor).toBe(11);
    expect(halfTie.taxableMinor).toBe(94);
    expect(halfTie.vatMinor).toBe(19);
    expect(halfTie.totalMinor).toBe(113);
  });

  it('accepts an eligible low-price item even when its discount rounds down to 0 minor units', () => {
    const result = calculateOrderPricing({
      deliveryCountry: 'GB',
      items: [
        {
          productId: 'prod_penny',
          unitPriceMinor: 1,
          quantity: 1,
          category: 'furniture',
        },
      ],
      coupon: {
        code: 'FURNITURE15',
        discountPercentage: 15,
        category: 'furniture',
        expired: false,
      },
    });

    expect(result.discountMinor).toBe(0);
    expect(result.appliedCouponCode).toBe('FURNITURE15');
    expect(result.totalMinor).toBe(1);
  });

  it('supports a 100% discount coupon yielding zero VAT and zero total', () => {
    const result = calculateOrderPricing({
      deliveryCountry: 'GB',
      items: [
        {
          productId: 'prod_desk_1',
          unitPriceMinor: 45_000,
          quantity: 1,
          category: 'furniture',
        },
      ],
      coupon: {
        code: 'FREE100',
        discountPercentage: 100,
        category: null,
        expired: false,
      },
    });

    expect(result.discountMinor).toBe(45_000);
    expect(result.taxableMinor).toBe(0);
    expect(result.vatMinor).toBe(0);
    expect(result.totalMinor).toBe(0);
  });

  it('rejects expired coupons', () => {
    expect(() =>
      calculateOrderPricing({
        deliveryCountry: 'GB',
        items: [
          {
            productId: 'prod_desk_1',
            unitPriceMinor: 45_000,
            quantity: 1,
            category: 'furniture',
          },
        ],
        coupon: {
          code: 'OLD10',
          discountPercentage: 10,
          category: null,
          expired: true,
        },
      }),
    ).toThrow('Coupon "OLD10" has expired');
  });

  it('rejects a category-scoped coupon when no cart items match (including uncategorized items)', () => {
    expect(() =>
      calculateOrderPricing({
        deliveryCountry: 'IE',
        items: [
          {
            productId: 'prod_desk_1',
            unitPriceMinor: 52_000,
            quantity: 1,
            category: 'furniture',
          },
          {
            productId: 'prod_notebook_1',
            unitPriceMinor: 1_800,
            quantity: 1,
            category: null,
          },
        ],
        coupon: {
          code: 'TECH20',
          discountPercentage: 20,
          category: 'electronics',
          expired: false,
        },
      }),
    ).toThrow('Coupon "TECH20" is not eligible for any items in this order');
  });
});

describe('getUnitPriceForCurrency', () => {
  it('returns matching currency price or null when unavailable', () => {
    const ukOnly = { gbpMinor: 3_500, eurMinor: null };
    expect(getUnitPriceForCurrency(ukOnly, 'GBP')).toBe(3_500);
    expect(getUnitPriceForCurrency(ukOnly, 'EUR')).toBeNull();
  });
});

describe('formatMinorCurrency', () => {
  it('formats GBP and EUR minor units accurately', () => {
    expect(formatMinorCurrency(45_000, 'GBP')).toBe('£450.00');
    expect(formatMinorCurrency(0, 'GBP')).toBe('£0.00');
    expect(formatMinorCurrency(1_234, 'GBP')).toBe('£12.34');
    expect(formatMinorCurrency(52_000, 'EUR')).toBe('€520.00');
    expect(formatMinorCurrency(99, 'EUR')).toBe('€0.99');
  });
});
