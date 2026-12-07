import type {
  CreateOrderInput,
  CustomerResponse,
  OrderDetailsResponse,
  OrderSummaryResponse,
  ProductResponse,
  SimulatePaymentInput,
} from "shared/schemas";
import { fetchWithError } from "shared/utils";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export const api = {
  getProducts: () =>
    fetchWithError<ProductResponse[]>(`${API_BASE_URL}/products`),

  lookupCustomer: (email: string) =>
    fetchWithError<CustomerResponse>(
      `${API_BASE_URL}/customers/lookup?email=${encodeURIComponent(email.trim())}`,
    ),

  createOrder: (payload: CreateOrderInput, idempotencyKey?: string) =>
    fetchWithError<OrderDetailsResponse>(`${API_BASE_URL}/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
    }),

  getOrders: () =>
    fetchWithError<OrderSummaryResponse[]>(`${API_BASE_URL}/orders`),

  getOrder: (id: string) =>
    fetchWithError<OrderDetailsResponse>(`${API_BASE_URL}/orders/${id}`),

  simulatePayment: (id: string, input: SimulatePaymentInput) =>
    fetchWithError<OrderDetailsResponse>(`${API_BASE_URL}/orders/${id}/pay`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  refundOrder: (id: string) =>
    fetchWithError<OrderDetailsResponse>(
      `${API_BASE_URL}/orders/${id}/refund`,
      { method: "POST" },
    ),
};
