"use client";

import { api } from "@/lib/api";
import { useCheckoutStore } from "@/store/checkout.store";
import { useMutation } from "@tanstack/react-query";
import { AlertCircle, Search, Tag, UserCheck, X } from "lucide-react";
import { type SubmitEvent, useState } from "react";

const DEMO_EMAILS = [
  { label: "Alice (GB · GBP)", email: "alice@example.co.uk" },
  { label: "Liam (IE · EUR)", email: "liam@example.ie" },
];

export function CustomerLookup() {
  const customer = useCheckoutStore((s) => s.customer);
  const setCustomer = useCheckoutStore((s) => s.setCustomer);
  const [emailInput, setEmailInput] = useState(customer?.email ?? "");

  const lookupMutation = useMutation({
    mutationFn: (email: string) => api.lookupCustomer(email),
    onSuccess: (data) => {
      setCustomer(data);
      setEmailInput(data.email);
    },
  });

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!emailInput.trim()) return;
    lookupMutation.mutate(emailInput.trim());
  }

  function handleQuickSelect(email: string) {
    setEmailInput(email);
    lookupMutation.mutate(email);
  }

  return (
    <section className="card bg-base-100 border border-base-300 shadow-xs">
      <div className="card-body gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="card-title text-base">1. Customer Lookup</h2>
            <p className="text-xs opacity-70">
              Pricing currency, VAT rate, and eligible coupons are determined by
              the customer profile.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs opacity-60 mr-1">Demo accounts:</span>
            {DEMO_EMAILS.map((demo) => (
              <button
                key={demo.email}
                type="button"
                className="btn btn-xs btn-outline"
                disabled={lookupMutation.isPending}
                onClick={() => handleQuickSelect(demo.email)}
              >
                {demo.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="join w-full">
          <input
            type="email"
            placeholder="Enter customer email (e.g. alice@example.co.uk)"
            className="input input-bordered join-item w-full"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            required
          />
          <button
            type="submit"
            className="btn btn-primary join-item"
            disabled={lookupMutation.isPending}
          >
            {lookupMutation.isPending ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <Search className="size-4" />
            )}
            Lookup
          </button>
        </form>

        {lookupMutation.isError && (
          <div
            role="alert"
            className="alert alert-error alert-soft text-sm py-2"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{lookupMutation.error.message}</span>
          </div>
        )}

        {customer && (
          <div className="rounded-box bg-base-200 p-3 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="size-4 text-success shrink-0" />
                <span className="font-semibold text-sm">{customer.name}</span>
                <span className="text-xs opacity-70">{customer.email}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="badge badge-sm badge-primary">
                  {customer.deliveryCountry} ·{" "}
                  {customer.deliveryCountry === "GB" ? "20%" : "23%"} VAT
                </span>
                <span className="badge badge-sm badge-neutral">
                  {customer.orderCurrency}
                </span>
                <span className="badge badge-sm badge-ghost">
                  Completed: {customer.completedOrdersCount}
                </span>
                <span className="badge badge-sm badge-ghost">
                  Abandoned: {customer.abandonedOrdersCount}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs btn-square"
                  title="Clear customer"
                  onClick={() => {
                    setCustomer(null);
                    setEmailInput("");
                    lookupMutation.reset();
                  }}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>

            {customer.discountCoupons.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 opacity-70">
                  <Tag className="size-3.5" />
                  Coupons:
                </span>
                {customer.discountCoupons.map((coupon) => (
                  <span
                    key={coupon.id}
                    className={`badge badge-sm ${
                      coupon.expired
                        ? "badge-error badge-outline line-through opacity-60"
                        : "badge-success badge-outline"
                    }`}
                  >
                    {coupon.code} ({coupon.discountPercentage}%
                    {coupon.category ? ` · ${coupon.category}` : " · all"}
                    {coupon.expired ? " · expired" : ""})
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
