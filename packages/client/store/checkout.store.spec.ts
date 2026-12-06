import { beforeEach, describe, expect, it } from "vitest";
import type { CustomerResponse } from "shared/schemas";
import { useCheckoutStore } from "./checkout.store";

const ALICE: CustomerResponse = {
  id: "cust_uk_1",
  name: "Alice Thompson",
  email: "alice@example.co.uk",
  deliveryCountry: "GB",
  orderCurrency: "GBP",
  completedOrdersCount: 2,
  abandonedOrdersCount: 0,
  discountCoupons: [
    {
      id: "c1",
      code: "FURNITURE15",
      expired: false,
      discountPercentage: 15,
      category: "furniture",
    },
  ],
};

const LIAM: CustomerResponse = {
  id: "cust_ie_1",
  name: "Liam O'Connor",
  email: "liam@example.ie",
  deliveryCountry: "IE",
  orderCurrency: "EUR",
  completedOrdersCount: 1,
  abandonedOrdersCount: 1,
  discountCoupons: [
    {
      id: "c2",
      code: "WELCOME10",
      expired: false,
      discountPercentage: 10,
      category: null,
    },
  ],
};

describe("useCheckoutStore", () => {
  beforeEach(() => {
    useCheckoutStore.setState({
      customer: null,
      quantities: {},
      couponCode: null,
    });
  });

  it("increments, decrements, sets, and removes product quantities cleanly", () => {
    const store = useCheckoutStore.getState();

    store.incrementItem("prod_desk_1");
    store.incrementItem("prod_desk_1");
    expect(useCheckoutStore.getState().quantities).toEqual({ prod_desk_1: 2 });

    store.decrementItem("prod_desk_1");
    expect(useCheckoutStore.getState().quantities).toEqual({ prod_desk_1: 1 });

    store.decrementItem("prod_desk_1");
    expect(useCheckoutStore.getState().quantities).toEqual({});

    store.setQuantity("prod_chair_1", 3);
    expect(useCheckoutStore.getState().quantities).toEqual({ prod_chair_1: 3 });

    store.setQuantity("prod_chair_1", 0);
    expect(useCheckoutStore.getState().quantities).toEqual({});
  });

  it("resets couponCode when switching customer while preserving cart quantities", () => {
    const store = useCheckoutStore.getState();
    store.setCustomer(ALICE);
    store.incrementItem("prod_desk_1");
    store.setCouponCode("FURNITURE15");

    expect(useCheckoutStore.getState().couponCode).toBe("FURNITURE15");

    store.setCustomer(LIAM);
    expect(useCheckoutStore.getState().customer?.id).toBe("cust_ie_1");
    expect(useCheckoutStore.getState().couponCode).toBeNull();
    expect(useCheckoutStore.getState().quantities).toEqual({ prod_desk_1: 1 });
  });

  it("clearDraft resets quantities and couponCode without clearing the selected customer", () => {
    const store = useCheckoutStore.getState();
    store.setCustomer(ALICE);
    store.incrementItem("prod_desk_1");
    store.setCouponCode("FURNITURE15");

    store.clearDraft();

    expect(useCheckoutStore.getState().customer?.id).toBe("cust_uk_1");
    expect(useCheckoutStore.getState().quantities).toEqual({});
    expect(useCheckoutStore.getState().couponCode).toBeNull();
  });
});
