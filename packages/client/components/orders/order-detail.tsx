"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMinorCurrency } from "shared/pricing";
import type { PaymentOutcome } from "shared/schemas";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Mail,
  RefreshCw,
  RotateCcw,
  User,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { api } from "../../lib/api";
import { queryKeys } from "../../lib/query-keys";
import { ExpirationCountdown } from "./expiration-countdown";
import {
  EmailStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from "./status-badges";
import { ApiError } from "shared/utils";

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(iso));
}

export function OrderDetail({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient();
  const [windowElapsed, setWindowElapsed] = useState(false);

  const {
    data: order,
    isLoading,
    isError,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: queryKeys.order(orderId),
    queryFn: () => api.getOrder(orderId),
    refetchInterval: (query) => {
      if (query.state.status === "error") {
        const err = query.state.error;
        return !(err instanceof ApiError) || err.isTransient ? 5_000 : false;
      }

      const current = query.state.data;
      if (!current) return false;
      const awaitingPaymentOrExpiry =
        current.paymentStatus === "PENDING" ||
        current.paymentStatus === "FAILED";
      const awaitingEmail = current.emailLogs.some(
        (log) => log.status === "QUEUED",
      );

      return awaitingPaymentOrExpiry || awaitingEmail ? 2_500 : false;
    },
  });

  const handleWindowElapsed = useCallback(() => {
    setWindowElapsed(true);
    void refetch();
  }, [refetch]);

  const paymentMutation = useMutation({
    mutationFn: (outcome: PaymentOutcome) =>
      api.simulatePayment(orderId, { outcome }),
    onSuccess: async (updatedOrder) => {
      queryClient.setQueryData(queryKeys.order(orderId), updatedOrder);
      await queryClient.invalidateQueries({ queryKey: queryKeys.orders });
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.order(orderId),
      });
    },
  });

  const refundMutation = useMutation({
    mutationFn: () => api.refundOrder(orderId),
    onSuccess: async (updatedOrder) => {
      queryClient.setQueryData(queryKeys.order(orderId), updatedOrder);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.orders }),
        queryClient.invalidateQueries({ queryKey: queryKeys.products }),
      ]);
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.order(orderId),
      });
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <div className="skeleton h-10 w-64 rounded-box" />
        <div className="skeleton h-44 w-full rounded-box" />
        <div className="skeleton h-64 w-full rounded-box" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex flex-col gap-4">
        <Link href="/orders" className="btn btn-sm btn-ghost self-start">
          <ArrowLeft className="size-4" />
          Back to Orders
        </Link>
        <div role="alert" className="alert alert-error alert-soft">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error?.message ?? "Order not found"}</span>
        </div>
      </div>
    );
  }

  const canPay =
    (order.paymentStatus === "PENDING" || order.paymentStatus === "FAILED") &&
    !windowElapsed;
  const canRefund = order.paymentStatus === "PAID";
  const isPolling =
    order.paymentStatus === "PENDING" ||
    order.paymentStatus === "FAILED" ||
    order.emailLogs.some((log) => log.status === "QUEUED");

  return (
    <div className="flex flex-col gap-6">
      {isError && (
        <div role="alert" className="alert alert-warning">
          <span>
            Connection temporarily interrupted. Retrying automatically…
          </span>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <Link
            href="/orders"
            className="link link-hover text-xs inline-flex items-center gap-1 opacity-70 mb-1"
          >
            <ArrowLeft className="size-3.5" />
            All Orders
          </Link>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="text-xl font-bold font-mono tracking-tight break-all">
              {order.id}
            </h1>
            <OrderStatusBadge status={order.orderStatus} />
            <PaymentStatusBadge status={order.paymentStatus} />
          </div>

          <p className="text-xs opacity-65">
            Created {formatDateTime(order.createdAt)} · Last updated{" "}
            {formatDateTime(order.updatedAt)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isPolling && (
            <span className="badge badge-xs badge-primary badge-soft gap-1.5 py-2.5 px-2.5">
              <span className="status status-primary animate-pulse" />
              Live updates
            </span>
          )}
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
        </div>
      </div>

      {/* Payment & Lifecycle Actions */}
      <section className="card bg-base-100 border border-base-300 shadow-xs">
        <div className="card-body gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="card-title text-base gap-2">
              <CreditCard className="size-4 text-primary" />
              Payment &amp; Lifecycle Controls
            </h2>

            {(order.paymentStatus === "PENDING" ||
              order.paymentStatus === "FAILED") && (
              <ExpirationCountdown
                expiresAt={order.expiresAt}
                onElapsed={handleWindowElapsed}
              />
            )}
          </div>

          {order.paymentStatus === "FAILED" && (
            <div
              role="alert"
              className="alert alert-warning alert-soft text-sm py-2"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>
                The previous payment attempt failed. Stock remains reserved—you
                can retry payment before the window expires.
              </span>
            </div>
          )}

          {(order.paymentStatus === "PENDING" ||
            order.paymentStatus === "FAILED") && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn btn-success"
                disabled={!canPay || paymentMutation.isPending}
                onClick={() => paymentMutation.mutate("SUCCESS")}
              >
                {paymentMutation.isPending &&
                paymentMutation.variables === "SUCCESS" ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                Simulate Payment Success
              </button>

              <button
                type="button"
                className="btn btn-error btn-outline"
                disabled={!canPay || paymentMutation.isPending}
                onClick={() => paymentMutation.mutate("FAILURE")}
              >
                {paymentMutation.isPending &&
                paymentMutation.variables === "FAILURE" ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <XCircle className="size-4" />
                )}
                Simulate Payment Failure
              </button>
            </div>
          )}

          {canRefund && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-box bg-success/10 border border-success/25 p-3">
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="size-5 text-success shrink-0" />
                <span>
                  Payment confirmed for{" "}
                  <strong className="font-mono">
                    {formatMinorCurrency(order.totalMinor, order.currency)}
                  </strong>
                  . Confirmation email delivery runs asynchronously in the
                  background worker.
                </span>
              </div>

              <button
                type="button"
                className="btn btn-sm btn-warning btn-outline"
                disabled={refundMutation.isPending}
                onClick={() => refundMutation.mutate()}
              >
                {refundMutation.isPending ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <RotateCcw className="size-4" />
                )}
                Request Full Refund
              </button>
            </div>
          )}

          {order.paymentStatus === "EXPIRED" && (
            <div role="alert" className="alert alert-soft text-sm py-2.5">
              <AlertCircle className="size-4 shrink-0" />
              <span>
                This order expired after its payment window elapsed. The
                background worker cancelled the order and restored reserved
                stock.
              </span>
            </div>
          )}

          {order.paymentStatus === "REFUNDED" && (
            <div
              role="alert"
              className="alert alert-info alert-soft text-sm py-2.5"
            >
              <RotateCcw className="size-4 shrink-0" />
              <span>
                This order was fully refunded and all item quantities were
                restored to inventory.
              </span>
            </div>
          )}

          {(paymentMutation.isError || refundMutation.isError) && (
            <div
              role="alert"
              className="alert alert-error alert-soft text-sm py-2"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>
                {paymentMutation.error?.message ??
                  refundMutation.error?.message}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Line Items & Breakdown */}
        <section className="card bg-base-100 border border-base-300 shadow-xs lg:col-span-8 min-w-0">
          <div className="card-body gap-4">
            <h2 className="card-title text-base">Order Items</h2>

            <div className="overflow-x-auto">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="text-right">Unit Price</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Discount</th>
                    <th className="text-right">Line Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-medium">{item.productName}</td>
                      <td>
                        {item.category ? (
                          <span className="badge badge-xs badge-outline capitalize">
                            {item.category}
                          </span>
                        ) : (
                          <span className="text-xs opacity-50">—</span>
                        )}
                      </td>
                      <td className="text-right font-mono">
                        {formatMinorCurrency(
                          item.unitPriceMinor,
                          order.currency,
                        )}
                      </td>
                      <td className="text-right font-mono">{item.quantity}</td>
                      <td className="text-right font-mono text-success">
                        {item.lineDiscountMinor > 0
                          ? `-${formatMinorCurrency(item.lineDiscountMinor, order.currency)}`
                          : "—"}
                      </td>
                      <td className="text-right font-mono font-medium">
                        {formatMinorCurrency(
                          item.lineSubtotalMinor,
                          order.currency,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-1.5 pt-3 border-t border-base-200 max-w-xs ml-auto w-full text-sm">
              <div className="flex justify-between">
                <span className="opacity-70">Subtotal</span>
                <span className="font-mono">
                  {formatMinorCurrency(order.subtotalMinor, order.currency)}
                </span>
              </div>

              {order.discountMinor > 0 && (
                <div className="flex justify-between text-success">
                  <span>
                    Discount
                    {order.appliedCouponCode
                      ? ` (${order.appliedCouponCode})`
                      : ""}
                  </span>
                  <span className="font-mono">
                    -{formatMinorCurrency(order.discountMinor, order.currency)}
                  </span>
                </div>
              )}

              <div className="flex justify-between">
                <span className="opacity-70">
                  VAT ({order.vatRatePercent}% {order.deliveryCountry})
                </span>
                <span className="font-mono">
                  {formatMinorCurrency(order.vatMinor, order.currency)}
                </span>
              </div>

              <div className="flex justify-between text-base font-bold pt-2 mt-1 border-t border-base-300">
                <span>Total</span>
                <span className="font-mono">
                  {formatMinorCurrency(order.totalMinor, order.currency)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Sidebar: Customer + Email Delivery Logs */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <section className="card bg-base-100 border border-base-300 shadow-xs">
            <div className="card-body gap-2">
              <h2 className="card-title text-base gap-2">
                <User className="size-4 text-primary" />
                Customer
              </h2>
              <p className="font-semibold text-sm">{order.customerName}</p>
              <p className="text-xs opacity-75">{order.customerEmail}</p>
              <div className="flex gap-1.5 mt-1">
                <span className="badge badge-xs badge-primary badge-outline">
                  Delivery: {order.deliveryCountry}
                </span>
                <span className="badge badge-xs badge-neutral badge-outline">
                  Currency: {order.currency}
                </span>
              </div>
            </div>
          </section>

          <section className="card bg-base-100 border border-base-300 shadow-xs">
            <div className="card-body gap-3">
              <div className="flex items-center justify-between">
                <h2 className="card-title text-base gap-2">
                  <Mail className="size-4 text-primary" />
                  Email Notifications
                </h2>
                {order.emailLogs.some((l) => l.status === "QUEUED") && (
                  <span className="loading loading-spinner loading-xs text-primary" />
                )}
              </div>

              {order.emailLogs.length === 0 ? (
                <p className="text-xs opacity-65">
                  Confirmation email is queued automatically once payment
                  succeeds.
                </p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {order.emailLogs.map((log) => (
                    <li
                      key={log.id}
                      className="rounded-box bg-base-200 p-3 flex flex-col gap-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <EmailStatusBadge status={log.status} />
                        <span className="font-mono opacity-75">
                          Attempts: {log.attempts}
                        </span>
                      </div>

                      <p className="opacity-80 truncate">
                        To: {log.recipientEmail}
                      </p>

                      {log.sentAt && (
                        <p className="text-success">
                          Sent: {formatDateTime(log.sentAt)}
                        </p>
                      )}

                      {log.lastError && (
                        <p className="text-error bg-error/10 rounded p-1.5 font-mono text-[11px] break-words">
                          Last error: {log.lastError}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
