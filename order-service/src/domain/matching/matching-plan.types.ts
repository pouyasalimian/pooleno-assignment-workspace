import type { Order } from '../order/order.js';

export interface RestingOrderChange {
  readonly before: Order;
  readonly after: Order;
}
