import type { EmailStatus, OrderStatus, PaymentStatus } from "shared/schemas";

const ORDER_STATUS_STYLES: Record<OrderStatus, string> = {
  PENDING: "badge-warning badge-soft",
  CONFIRMED: "badge-success badge-soft",
  CANCELLED: "badge-neutral badge-soft",
  REFUNDED: "badge-info badge-soft",
};

const PAYMENT_STATUS_STYLES: Record<PaymentStatus, string> = {
  PENDING: "badge-warning badge-soft",
  PAID: "badge-success badge-soft",
  FAILED: "badge-error badge-soft",
  EXPIRED: "badge-neutral badge-soft",
  REFUNDED: "badge-info badge-soft",
};

const EMAIL_STATUS_STYLES: Record<EmailStatus, string> = {
  QUEUED: "badge-warning badge-soft",
  SENT: "badge-success badge-soft",
  FAILED: "badge-error badge-soft",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`badge badge-sm font-medium ${ORDER_STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span
      className={`badge badge-sm font-medium ${PAYMENT_STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function EmailStatusBadge({ status }: { status: EmailStatus }) {
  return (
    <span
      className={`badge badge-sm font-medium ${EMAIL_STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
