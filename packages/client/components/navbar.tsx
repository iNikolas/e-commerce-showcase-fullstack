"use client";

import { Package, ShoppingBag, UserCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCheckoutStore } from "../store/checkout.store";

export function Navbar() {
  const pathname = usePathname();
  const customer = useCheckoutStore((s) => s.customer);
  const quantities = useCheckoutStore((s) => s.quantities);

  const itemCount = Object.values(quantities).reduce(
    (sum, qty) => sum + qty,
    0,
  );

  return (
    <header className="navbar bg-base-100 border-b border-base-300 sticky top-0 z-30 flex-wrap justify-between gap-2 px-4 py-2 lg:px-8">
      <div className="flex flex-wrap items-center gap-2 sm:gap-4 min-w-0">
        <Link
          href="/"
          className="btn btn-ghost text-base sm:text-lg font-bold gap-1.5 sm:gap-2 px-1.5 sm:px-2"
        >
          <ShoppingBag className="size-5 text-primary shrink-0" />
          Fena Orders
        </Link>

        <nav className="flex items-center gap-1">
          <Link
            href="/"
            className={`btn btn-sm ${pathname === "/" ? "btn-primary" : "btn-ghost"}`}
          >
            Checkout
            {itemCount > 0 && (
              <span className="badge badge-sm badge-neutral ml-1">
                {itemCount}
              </span>
            )}
          </Link>
          <Link
            href="/orders"
            className={`btn btn-sm ${
              pathname.startsWith("/orders") ? "btn-primary" : "btn-ghost"
            }`}
          >
            <Package className="size-4 shrink-0" />
            Orders
          </Link>
        </nav>
      </div>

      <div
        className={`max-w-full min-w-0 ${customer ? "flex" : "hidden sm:flex"}`}
      >
        {customer ? (
          <div className="badge badge-outline gap-2 py-3 px-3 text-xs max-w-full overflow-hidden">
            <UserCheck className="size-3.5 text-success shrink-0" />
            <span className="font-medium truncate">{customer.name}</span>
            <span className="opacity-70 shrink-0">
              ({customer.deliveryCountry} · {customer.orderCurrency})
            </span>
          </div>
        ) : (
          <span className="text-xs opacity-60">No customer selected</span>
        )}
      </div>
    </header>
  );
}
