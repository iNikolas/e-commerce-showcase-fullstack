import { Suspense } from "react";

import { OrderDetail } from "@/components/orders/order-detail";

async function OrderDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderDetail orderId={id} />;
}

export default function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4">
          <div className="skeleton h-10 w-64 rounded-box" />
          <div className="skeleton h-44 w-full rounded-box" />
          <div className="skeleton h-64 w-full rounded-box" />
        </div>
      }
    >
      <OrderDetailLoader params={params} />
    </Suspense>
  );
}
