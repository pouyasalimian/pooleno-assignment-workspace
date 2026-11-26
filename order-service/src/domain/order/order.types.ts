import type { OrderSide } from './enums/order-side.js';
import type { OrderStatus } from './enums/order-status.js';
import type { OrderType } from './enums/order-type.js';
import type { MarketSymbol } from './value-objects/market-symbol.js';
import type { Price } from './value-objects/price.js';
import type { Quantity } from './value-objects/quantity.js';

export interface CreateOrderInput {
  id: string;
  market: MarketSymbol;
  side: OrderSide;
  type: OrderType;
  price: Price;
  quantity: Quantity;
  createdAt?: Date;
}

export interface RestoreOrderInput extends CreateOrderInput {
  remainingQuantity: Quantity;
  status: OrderStatus;
  updatedAt: Date;
}
