import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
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

describe("useCheckoutStore — idempotencyKey rotation", () => {
  beforeEach(() => {
    useCheckoutStore.setState({
      customer: null,
      quantities: {},
      couponCode: null,
    });
    useCheckoutStore.getState().clearDraft();
  });

  it("keeps the same idempotencyKey across reads when the draft does not change", () => {
    const k1 = useCheckoutStore.getState().idempotencyKey;
    const k2 = useCheckoutStore.getState().idempotencyKey;

    expect(k1.length).toBeGreaterThan(0);
    expect(k2).toBe(k1);
  });

  it("rotates idempotencyKey on every draft mutation", () => {
    const keys: string[] = [useCheckoutStore.getState().idempotencyKey];

    useCheckoutStore.getState().setCustomer(ALICE);
    keys.push(useCheckoutStore.getState().idempotencyKey);

    useCheckoutStore.getState().incrementItem("prod_desk_1");
    keys.push(useCheckoutStore.getState().idempotencyKey);

    useCheckoutStore.getState().setQuantity("prod_desk_1", 3);
    keys.push(useCheckoutStore.getState().idempotencyKey);

    useCheckoutStore.getState().decrementItem("prod_desk_1");
    keys.push(useCheckoutStore.getState().idempotencyKey);

    useCheckoutStore.getState().setCouponCode("FURNITURE15");
    keys.push(useCheckoutStore.getState().idempotencyKey);

    useCheckoutStore.getState().clearDraft();
    keys.push(useCheckoutStore.getState().idempotencyKey);

    expect(new Set(keys).size).toBe(keys.length);
    // clearDraft clears cart and coupon while keeping selected customer
    expect(useCheckoutStore.getState().customer).toEqual(ALICE);
    expect(useCheckoutStore.getState().quantities).toEqual({});
    expect(useCheckoutStore.getState().couponCode).toBeNull();
  });
});

describe("useCheckoutStore — sessionStorage persistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("persists and rehydrates draft fields including idempotencyKey", async () => {
    const backing = new Map<string, string>();
    const sessionStorageMock: Storage = {
      get length() {
        return backing.size;
      },
      clear: () => backing.clear(),
      getItem: (key) => backing.get(key) ?? null,
      key: (i) => Array.from(backing.keys())[i] ?? null,
      removeItem: (key) => {
        backing.delete(key);
      },
      setItem: (key, value) => {
        backing.set(key, value);
      },
    };

    vi.stubGlobal("window", { sessionStorage: sessionStorageMock });
    vi.resetModules();

    const { useCheckoutStore: firstLoad } = await import("./checkout.store");
    firstLoad.getState().setCustomer(ALICE);
    firstLoad.getState().incrementItem("prod_desk_1");
    firstLoad.getState().setCouponCode("FURNITURE15");
    const savedKey = firstLoad.getState().idempotencyKey;

    // Simulate full page reload by re-importing module against same sessionStorage
    vi.resetModules();
    const { useCheckoutStore: reloaded } = await import("./checkout.store");

    expect(reloaded.getState().customer?.email).toBe("alice@example.co.uk");
    expect(reloaded.getState().quantities).toEqual({ prod_desk_1: 1 });
    expect(reloaded.getState().couponCode).toBe("FURNITURE15");
    expect(reloaded.getState().idempotencyKey).toBe(savedKey);
  });
});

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
