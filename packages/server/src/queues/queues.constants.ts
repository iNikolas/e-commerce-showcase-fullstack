export const ORDER_EXPIRATION_QUEUE = 'order-expiration';
export const ORDER_EMAIL_QUEUE = 'order-email';

export interface OrderExpirationJobPayload {
  orderId: string;
}

export interface OrderEmailJobPayload {
  orderId: string;
  emailLogId: string;
}
