import { CustomerLookup } from "../components/checkout/customer-lookup";
import { OrderSummary } from "../components/checkout/order-summary";
import { ProductCatalog } from "../components/checkout/product-catalog";

export default function CheckoutPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Create Order</h1>
        <p className="text-sm opacity-70">
          Look up a customer, build a cart with real-time VAT and coupon
          calculations, and submit an order to test payment and background
          workflows.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-6">
          <CustomerLookup />
          <ProductCatalog />
        </div>
        <div className="lg:col-span-4">
          <OrderSummary />
        </div>
      </div>
    </div>
  );
}
