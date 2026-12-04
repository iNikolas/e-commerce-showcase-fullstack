import { create } from "zustand";
import type { CustomerResponse } from "shared/schemas";

interface CheckoutState {
  customer: CustomerResponse | null;
  quantities: Record<string, number>;
  couponCode: string | null;
  setCustomer: (customer: CustomerResponse | null) => void;
  setQuantity: (productId: string, quantity: number) => void;
  incrementItem: (productId: string) => void;
  decrementItem: (productId: string) => void;
  setCouponCode: (code: string | null) => void;
  clearDraft: () => void;
}

export const useCheckoutStore = create<CheckoutState>((set) => ({
  customer: null,
  quantities: {},
  couponCode: null,

  setCustomer: (customer) =>
    set({
      customer,
      couponCode: null,
    }),

  setQuantity: (productId, quantity) =>
    set((state) => {
      const next = { ...state.quantities };
      if (quantity <= 0) {
        delete next[productId];
      } else {
        next[productId] = quantity;
      }
      return { quantities: next };
    }),

  incrementItem: (productId) =>
    set((state) => ({
      quantities: {
        ...state.quantities,
        [productId]: (state.quantities[productId] ?? 0) + 1,
      },
    })),

  decrementItem: (productId) =>
    set((state) => {
      const current = state.quantities[productId] ?? 0;
      const next = { ...state.quantities };
      if (current <= 1) {
        delete next[productId];
      } else {
        next[productId] = current - 1;
      }
      return { quantities: next };
    }),

  setCouponCode: (couponCode) => set({ couponCode }),

  clearDraft: () => set({ quantities: {}, couponCode: null }),
}));
