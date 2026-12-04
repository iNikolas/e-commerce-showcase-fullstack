"use client";

import { useQuery } from "@tanstack/react-query";
import { formatMinorCurrency, getUnitPriceForCurrency } from "shared/pricing";
import { AlertCircle, Minus, Package, Plus } from "lucide-react";
import { api } from "../../lib/api";
import { queryKeys } from "../../lib/query-keys";
import { useCheckoutStore } from "../../store/checkout.store";

export function ProductCatalog() {
  const customer = useCheckoutStore((s) => s.customer);
  const quantities = useCheckoutStore((s) => s.quantities);
  const incrementItem = useCheckoutStore((s) => s.incrementItem);
  const decrementItem = useCheckoutStore((s) => s.decrementItem);

  const {
    data: products,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.products,
    queryFn: api.getProducts,
  });

  return (
    <section className="card bg-base-100 border border-base-300 shadow-xs">
      <div className="card-body gap-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="card-title text-base">2. Product Catalog</h2>
            <p className="text-xs opacity-70">
              {customer
                ? `Showing prices in ${customer.orderCurrency} (excluding VAT).`
                : "Select a customer above to lock currency and add items."}
            </p>
          </div>
          {products && (
            <span className="badge badge-ghost badge-sm">
              {products.length} products
            </span>
          )}
        </div>

        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-36 w-full rounded-box" />
            ))}
          </div>
        )}

        {isError && (
          <div role="alert" className="alert alert-error alert-soft text-sm">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error.message}</span>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => refetch()}
            >
              Retry
            </button>
          </div>
        )}

        {products && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {products.map((product) => {
              const qty = quantities[product.id] ?? 0;
              const unitPrice = customer
                ? getUnitPriceForCurrency(
                    product.priceList,
                    customer.orderCurrency,
                  )
                : null;

              const unavailableInCurrency =
                Boolean(customer) && unitPrice === null;
              const outOfStock =
                !product.allowSellingWhenOutOfStock && product.inStock <= 0;
              const reachedStockLimit =
                !product.allowSellingWhenOutOfStock && qty >= product.inStock;

              const canAdd =
                Boolean(customer) &&
                !unavailableInCurrency &&
                !outOfStock &&
                !reachedStockLimit;

              return (
                <div
                  key={product.id}
                  className={`rounded-box border p-4 flex flex-col justify-between gap-3 transition-colors ${
                    qty > 0
                      ? "border-primary bg-primary/5"
                      : "border-base-300 bg-base-100"
                  } ${unavailableInCurrency || outOfStock ? "opacity-65" : ""}`}
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-sm leading-snug">
                        {product.name}
                      </h3>
                      {product.category && (
                        <span className="badge badge-xs badge-outline capitalize shrink-0">
                          {product.category}
                        </span>
                      )}
                    </div>

                    <p className="text-xs opacity-70">
                      {product.shortDescription}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {outOfStock ? (
                        <span className="badge badge-xs badge-error badge-soft">
                          Out of stock
                        </span>
                      ) : product.inStock <= 0 &&
                        product.allowSellingWhenOutOfStock ? (
                        <span className="badge badge-xs badge-warning badge-soft">
                          Backorderable (0 in stock)
                        </span>
                      ) : (
                        <span className="badge badge-xs badge-success badge-soft gap-1">
                          <Package className="size-3" />
                          {product.inStock} in stock
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-base-200">
                    <div className="text-sm font-bold">
                      {customer ? (
                        unitPrice !== null ? (
                          formatMinorCurrency(unitPrice, customer.orderCurrency)
                        ) : (
                          <span className="text-xs font-medium text-error">
                            Unavailable in {customer.orderCurrency}
                          </span>
                        )
                      ) : (
                        <span className="text-xs font-medium opacity-75">
                          {[
                            product.priceList.gbpMinor !== null
                              ? formatMinorCurrency(
                                  product.priceList.gbpMinor,
                                  "GBP",
                                )
                              : null,
                            product.priceList.eurMinor !== null
                              ? formatMinorCurrency(
                                  product.priceList.eurMinor,
                                  "EUR",
                                )
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" / ")}
                        </span>
                      )}
                    </div>

                    {qty === 0 ? (
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        disabled={!canAdd}
                        onClick={() => incrementItem(product.id)}
                      >
                        <Plus className="size-3.5" />
                        Add
                      </button>
                    ) : (
                      <div className="join">
                        <button
                          type="button"
                          className="btn btn-xs btn-outline join-item"
                          onClick={() => decrementItem(product.id)}
                          aria-label={`Decrease ${product.name}`}
                        >
                          <Minus className="size-3" />
                        </button>
                        <span className="btn btn-xs btn-ghost no-animation join-item pointer-events-none font-mono">
                          {qty}
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline join-item"
                          disabled={!canAdd}
                          onClick={() => incrementItem(product.id)}
                          aria-label={`Increase ${product.name}`}
                        >
                          <Plus className="size-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
