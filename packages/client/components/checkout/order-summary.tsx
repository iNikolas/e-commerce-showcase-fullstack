"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  calculateOrderPricing,
  formatMinorCurrency,
  getUnitPriceForCurrency,
  type OrderPricingBreakdown,
} from "shared/pricing";
import {
  AlertCircle,
  ArrowRight,
  ShoppingCart,
  Tag,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { api } from "../../lib/api";
import { queryKeys } from "../../lib/query-keys";
import { useCheckoutStore } from "../../store/checkout.store";

export function OrderSummary() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const customer = useCheckoutStore((s) => s.customer);
  const quantities = useCheckoutStore((s) => s.quantities);
  const couponCode = useCheckoutStore((s) => s.couponCode);
  const idempotencyKey = useCheckoutStore((s) => s.idempotencyKey);
  const setQuantity = useCheckoutStore((s) => s.setQuantity);
  const setCouponCode = useCheckoutStore((s) => s.setCouponCode);
  const clearDraft = useCheckoutStore((s) => s.clearDraft);

  const { data: products = [] } = useQuery({
    queryKey: queryKeys.products,
    queryFn: api.getProducts,
  });

  const cartEntries = useMemo(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    return Object.entries(quantities)
      .map(([productId, quantity]) => {
        const product = productById.get(productId);
        if (!product || quantity <= 0) return null;
        const unitPriceMinor = customer
          ? getUnitPriceForCurrency(product.priceList, customer.orderCurrency)
          : null;
        return { product, quantity, unitPriceMinor };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [products, quantities, customer]);

  const unavailableEntries = cartEntries.filter(
    (entry) => Boolean(customer) && entry.unitPriceMinor === null,
  );

  const selectedCoupon = useMemo(() => {
    if (!customer || !couponCode) return null;
    return customer.discountCoupons.find((c) => c.code === couponCode) ?? null;
  }, [customer, couponCode]);

  const pricingState = useMemo((): {
    breakdown: OrderPricingBreakdown | null;
    error: string | null;
  } => {
    if (
      !customer ||
      cartEntries.length === 0 ||
      unavailableEntries.length > 0
    ) {
      return { breakdown: null, error: null };
    }

    try {
      const breakdown = calculateOrderPricing({
        deliveryCountry: customer.deliveryCountry,
        coupon: selectedCoupon,
        items: cartEntries.map((entry) => ({
          productId: entry.product.id,
          unitPriceMinor: entry.unitPriceMinor!,
          quantity: entry.quantity,
          category: entry.product.category,
        })),
      });
      return { breakdown, error: null };
    } catch (err) {
      return {
        breakdown: null,
        error:
          err instanceof Error ? err.message : "Unable to calculate totals",
      };
    }
  }, [customer, cartEntries, unavailableEntries.length, selectedCoupon]);

  const createOrderMutation = useMutation({
    mutationFn: () => {
      if (!customer) throw new Error("Select a customer first");
      return api.createOrder(
        {
          customerEmail: customer.email,
          items: cartEntries.map((entry) => ({
            productId: entry.product.id,
            quantity: entry.quantity,
          })),
          couponCode: couponCode ?? undefined,
        },
        idempotencyKey,
      );
    },
    onSuccess: async (order) => {
      clearDraft();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.products }),
        queryClient.invalidateQueries({ queryKey: queryKeys.orders }),
      ]);
      router.push(`/orders/${order.id}`);
    },
  });

  const canPlaceOrder =
    Boolean(customer) &&
    cartEntries.length > 0 &&
    unavailableEntries.length === 0 &&
    pricingState.breakdown !== null &&
    !createOrderMutation.isPending;

  return (
    <aside className="card bg-base-100 border border-base-300 shadow-xs lg:sticky lg:top-20">
      <div className="card-body gap-4">
        <div className="flex items-center justify-between">
          <h2 className="card-title text-base gap-2">
            <ShoppingCart className="size-4 text-primary" />
            Order Summary
          </h2>
          {cartEntries.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-xs text-error"
              onClick={() => clearDraft()}
            >
              Clear
            </button>
          )}
        </div>

        {cartEntries.length === 0 ? (
          <div className="rounded-box bg-base-200 p-6 text-center text-xs opacity-70">
            Your cart is empty. Add products from the catalog to preview totals.
          </div>
        ) : (
          <ul className="divide-y divide-base-200">
            {cartEntries.map(({ product, quantity, unitPriceMinor }) => (
              <li
                key={product.id}
                className="py-2.5 flex items-start justify-between gap-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">{product.name}</p>
                  <p className="text-xs opacity-65">
                    Qty {quantity}
                    {customer && unitPriceMinor !== null && (
                      <>
                        {" · "}
                        {formatMinorCurrency(
                          unitPriceMinor,
                          customer.orderCurrency,
                        )}{" "}
                        each
                      </>
                    )}
                  </p>
                  {customer && unitPriceMinor === null && (
                    <p className="text-xs text-error">
                      Not sold in {customer.orderCurrency}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {customer && unitPriceMinor !== null && (
                    <span className="font-mono text-xs font-semibold">
                      {formatMinorCurrency(
                        unitPriceMinor * quantity,
                        customer.orderCurrency,
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs btn-square opacity-60 hover:opacity-100"
                    onClick={() => setQuantity(product.id, 0)}
                    aria-label={`Remove ${product.name}`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {unavailableEntries.length > 0 && customer && (
          <div
            role="alert"
            className="alert alert-warning alert-soft text-xs py-2"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>
              Remove items unavailable in {customer.orderCurrency} before
              placing this order.
            </span>
          </div>
        )}

        {customer &&
          customer.discountCoupons.length > 0 &&
          cartEntries.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-base-200">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Tag className="size-3.5 text-primary" />
                Apply Coupon
              </span>
              <div className="flex flex-wrap gap-1.5">
                {customer.discountCoupons.map((coupon) => {
                  const isSelected = couponCode === coupon.code;
                  return (
                    <button
                      key={coupon.id}
                      type="button"
                      disabled={coupon.expired}
                      onClick={() =>
                        setCouponCode(isSelected ? null : coupon.code)
                      }
                      className={`btn btn-xs ${
                        isSelected ? "btn-primary" : "btn-outline"
                      }`}
                    >
                      {coupon.code} ({coupon.discountPercentage}%
                      {coupon.category ? ` ${coupon.category}` : ""})
                      {coupon.expired ? " · Expired" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {pricingState.error && (
          <div
            role="alert"
            className="alert alert-warning alert-soft text-xs py-2"
          >
            <AlertCircle className="size-4 shrink-0" />
            <div className="flex flex-col gap-1">
              <span>{pricingState.error}</span>
              {couponCode && (
                <button
                  type="button"
                  className="link text-left font-semibold"
                  onClick={() => setCouponCode(null)}
                >
                  Remove coupon
                </button>
              )}
            </div>
          </div>
        )}

        {pricingState.breakdown && customer && (
          <div className="flex flex-col gap-1.5 pt-3 border-t border-base-200 text-sm">
            <div className="flex justify-between">
              <span className="opacity-70">Subtotal</span>
              <span className="font-mono">
                {formatMinorCurrency(
                  pricingState.breakdown.subtotalMinor,
                  customer.orderCurrency,
                )}
              </span>
            </div>

            {pricingState.breakdown.discountMinor > 0 && (
              <div className="flex justify-between text-success">
                <span>
                  Discount ({pricingState.breakdown.appliedCouponCode})
                </span>
                <span className="font-mono">
                  -
                  {formatMinorCurrency(
                    pricingState.breakdown.discountMinor,
                    customer.orderCurrency,
                  )}
                </span>
              </div>
            )}

            <div className="flex justify-between">
              <span className="opacity-70">
                VAT ({pricingState.breakdown.vatRatePercent}%{" "}
                {customer.deliveryCountry})
              </span>
              <span className="font-mono">
                {formatMinorCurrency(
                  pricingState.breakdown.vatMinor,
                  customer.orderCurrency,
                )}
              </span>
            </div>

            <div className="flex justify-between text-base font-bold pt-2 mt-1 border-t border-base-300">
              <span>Total</span>
              <span className="font-mono">
                {formatMinorCurrency(
                  pricingState.breakdown.totalMinor,
                  customer.orderCurrency,
                )}
              </span>
            </div>
          </div>
        )}

        {createOrderMutation.isError && (
          <div
            role="alert"
            className="alert alert-error alert-soft text-xs py-2"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{createOrderMutation.error.message}</span>
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary w-full"
          disabled={!canPlaceOrder}
          onClick={() => createOrderMutation.mutate()}
        >
          {createOrderMutation.isPending ? (
            <span className="loading loading-spinner loading-sm" />
          ) : (
            <>
              Place Order
              <ArrowRight className="size-4" />
            </>
          )}
        </button>

        <p className="text-[11px] opacity-60 text-center">
          Stock is reserved immediately upon placing the order and held for 10
          minutes awaiting payment.
        </p>
      </div>
    </aside>
  );
}
