export const queryKeys = {
  products: ["products"] as const,
  customer: (email: string) =>
    ["customer", email.trim().toLowerCase()] as const,
  orders: ["orders"] as const,
  order: (id: string) => ["order", id] as const,
};
