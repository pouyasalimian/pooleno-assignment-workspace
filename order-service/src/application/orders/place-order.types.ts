import type { Order } from '../../domain/order/order.js';
import type { Trade } from '../../domain/trade/trade.js';

export interface PlaceOrderResult {
  order: Order;
  trades: readonly Trade[];
  eventId: string;
}
