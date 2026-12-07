import type { CustomerResponse } from "shared/schemas";
import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type StateStorage,
} from "zustand/middleware";

function newIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const noopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

interface CheckoutState {
  customer: CustomerResponse | null;
  quantities: Record<string, number>;
  couponCode: string | null;
  idempotencyKey: string;
  setCustomer: (customer: CustomerResponse | null) => void;
  incrementItem: (productId: string) => void;
  decrementItem: (productId: string) => void;
  setQuantity: (productId: string, quantity: number) => void;
  setCouponCode: (couponCode: string | null) => void;
  clearDraft: () => void;
}

export const useCheckoutStore = create<CheckoutState>()(
  persist(
    (set) => ({
      customer: null,
      quantities: {},
      couponCode: null,
      idempotencyKey: newIdempotencyKey(),

      setCustomer: (customer) =>
        set({
          customer,
          couponCode: null,
          idempotencyKey: newIdempotencyKey(),
        }),

      incrementItem: (productId) =>
        set((state) => ({
          quantities: {
            ...state.quantities,
            [productId]: (state.quantities[productId] ?? 0) + 1,
          },
          idempotencyKey: newIdempotencyKey(),
        })),

      decrementItem: (productId) =>
        set((state) => {
          const next = (state.quantities[productId] ?? 0) - 1;
          const updated = { ...state.quantities };
          if (next <= 0) {
            delete updated[productId];
          } else {
            updated[productId] = next;
          }
          return { quantities: updated, idempotencyKey: newIdempotencyKey() };
        }),

      setQuantity: (productId, quantity) =>
        set((state) => {
          const updated = { ...state.quantities };
          if (quantity <= 0) {
            delete updated[productId];
          } else {
            updated[productId] = quantity;
          }
          return { quantities: updated, idempotencyKey: newIdempotencyKey() };
        }),

      setCouponCode: (couponCode) =>
        set({ couponCode, idempotencyKey: newIdempotencyKey() }),

      clearDraft: () =>
        set({
          quantities: {},
          couponCode: null,
          idempotencyKey: newIdempotencyKey(),
        }),
    }),
    {
      name: "fena-checkout-draft",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.sessionStorage : noopStorage,
      ),
      partialize: (state) => ({
        customer: state.customer,
        quantities: state.quantities,
        couponCode: state.couponCode,
        idempotencyKey: state.idempotencyKey,
      }),
    },
  ),
);
