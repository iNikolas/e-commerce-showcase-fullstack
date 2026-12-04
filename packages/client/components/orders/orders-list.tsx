"use client";

import { useQuery } from "@tanstack/react-query";
import { formatMinorCurrency } from "shared/pricing";
import {
  AlertCircle,
  ArrowRight,
  Plus,
  RefreshCw,
  ShoppingBag,
  Tag,
} from "lucide-react";
import Link from "next/link";
import { api } from "../../lib/api";
import { queryKeys } from "../../lib/query-keys";
import { OrderStatusBadge, PaymentStatusBadge } from "./status-badges";

function formatTimestamp(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function OrdersList() {
  const {
    data: orders,
    isLoading,
    isError,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: queryKeys.orders,
    queryFn: api.getOrders,
    refetchInterval: (query) => {
      const list = query.state.data;
      if (!list) return false;
      const hasPending = list.some(
        (o) => o.paymentStatus === "PENDING" || o.paymentStatus === "FAILED",
      );
      return hasPending ? 5_000 : false;
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
          <p className="text-sm opacity-70">
            Track order lifecycles, simulate payments, process refunds, and
            inspect background email retries.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              className={`size-4 ${isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <Link href="/" className="btn btn-sm btn-primary">
            <Plus className="size-4" />
            New Order
          </Link>
        </div>
      </div>

      {isLoading && (
        <div className="card bg-base-100 border border-base-300 shadow-xs">
          <div className="card-body gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-12 w-full rounded-box" />
            ))}
          </div>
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

      {orders && orders.length === 0 && (
        <div className="card bg-base-100 border border-base-300 shadow-xs">
          <div className="card-body items-center text-center py-12 gap-3">
            <ShoppingBag className="size-10 opacity-30" />
            <h2 className="font-semibold text-base">No orders yet</h2>
            <p className="text-xs opacity-70 max-w-sm">
              Place an order from the checkout page to test stock reservation,
              delayed expiration, simulated payments, and email notifications.
            </p>
            <Link href="/" className="btn btn-primary btn-sm mt-2">
              Go to Checkout
            </Link>
          </div>
        </div>
      )}

      {orders && orders.length > 0 && (
        <div className="card bg-base-100 border border-base-300 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table table-zebra">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Order Status</th>
                  <th>Payment</th>
                  <th className="text-right">Total</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="hover:bg-base-200/60">
                    <td className="font-mono text-xs">
                      <Link
                        href={`/orders/${order.id}`}
                        className="link link-primary font-semibold"
                      >
                        {order.id.slice(0, 8)}…
                      </Link>
                    </td>

                    <td>
                      <div className="flex flex-col">
                        <span className="font-medium text-sm">
                          {order.customerName}
                        </span>
                        <span className="text-xs opacity-65">
                          {order.customerEmail} · {order.deliveryCountry}
                        </span>
                      </div>
                    </td>

                    <td>
                      <OrderStatusBadge status={order.orderStatus} />
                    </td>

                    <td>
                      <PaymentStatusBadge status={order.paymentStatus} />
                    </td>

                    <td className="text-right">
                      <div className="flex flex-col items-end">
                        <span className="font-mono font-semibold text-sm">
                          {formatMinorCurrency(
                            order.totalMinor,
                            order.currency,
                          )}
                        </span>
                        {order.appliedCouponCode && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-success">
                            <Tag className="size-3" />
                            {order.appliedCouponCode}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="text-xs opacity-75 whitespace-nowrap">
                      {formatTimestamp(order.createdAt)}
                    </td>

                    <td className="text-right">
                      <Link
                        href={`/orders/${order.id}`}
                        className="btn btn-xs btn-ghost"
                      >
                        Inspect
                        <ArrowRight className="size-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
