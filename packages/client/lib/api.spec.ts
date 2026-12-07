import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { queryKeys } from "./query-keys";

describe("client API wrapper & queryKeys", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("normalizes customer query keys", () => {
    expect(queryKeys.customer("  ALICE@Example.co.uk ")).toEqual([
      "customer",
      "alice@example.co.uk",
    ]);
  });

  it("trims and encodes email in lookupCustomer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "cust_uk_1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock;

    await api.lookupCustomer("  alice+test@example.co.uk ");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(
      "/customers/lookup?email=alice%2Btest%40example.co.uk",
    );
  });

  it("sends JSON POST payloads for createOrder, simulatePayment, and refundOrder", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: "order-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    globalThis.fetch = fetchMock;

    await api.createOrder({
      customerEmail: "alice@example.co.uk",
      items: [{ productId: "prod_desk_1", quantity: 1 }],
      couponCode: "FURNITURE15",
    });
    await api.simulatePayment("order-1", { outcome: "SUCCESS" });
    await api.refundOrder("order-1");

    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [createUrl, createInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(createUrl).toContain("/orders");
    expect(createInit.method).toBe("POST");
    expect(new Headers(createInit.headers).get("content-type")).toBe(
      "application/json",
    );
    expect(JSON.parse(createInit.body as string)).toEqual({
      customerEmail: "alice@example.co.uk",
      items: [{ productId: "prod_desk_1", quantity: 1 }],
      couponCode: "FURNITURE15",
    });

    const [payUrl, payInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(payUrl).toContain("/orders/order-1/pay");
    expect(payInit.method).toBe("POST");
    expect(new Headers(payInit.headers).get("content-type")).toBe(
      "application/json",
    );
    expect(JSON.parse(payInit.body as string)).toEqual({ outcome: "SUCCESS" });

    const [refundUrl, refundInit] = fetchMock.mock.calls[2] as [
      string,
      RequestInit,
    ];
    expect(refundUrl).toContain("/orders/order-1/refund");
    expect(refundInit.method).toBe("POST");
    expect(refundInit.body).toBeUndefined();
  });

  it("forwards Idempotency-Key when passed to createOrder", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "ord-1" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );

    await api.createOrder(
      {
        customerEmail: "alice@example.co.uk",
        items: [{ productId: "prod_desk_1", quantity: 1 }],
      },
      "idem-key-42",
    );

    const headers = new Headers(fetchSpy.mock.calls[0][1]?.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("idempotency-key")).toBe("idem-key-42");
  });
});
