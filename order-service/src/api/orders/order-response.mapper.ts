import type { Order } from '../../domain/order/order.js';
import type { Trade } from '../../domain/trade/trade.js';

export function orderResponse(order: Order) {
  return {
    id: order.id,
    market: order.market.value,
    side: order.side,
    type: order.type,
    price: order.price.toString(),
    quantity: order.quantity.toString(),
    remainingQuantity: order.remainingQuantity.toString(),
    status: order.status,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

export function tradeResponse(trade: Trade) {
  return {
    id: trade.id,
    market: trade.market.value,
    buyOrderId: trade.buyOrderId,
    sellOrderId: trade.sellOrderId,
    price: trade.price.toString(),
    quantity: trade.quantity.toString(),
    createdAt: trade.createdAt.toISOString(),
  };
}
