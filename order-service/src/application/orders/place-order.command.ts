import type { OrderSide } from '../../domain/order/enums/order-side.js';
import type { OrderType } from '../../domain/order/enums/order-type.js';
import type { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import type { Price } from '../../domain/order/value-objects/price.js';
import type { Quantity } from '../../domain/order/value-objects/quantity.js';

export interface PlaceOrderCommand {
  id: string;
  market: MarketSymbol;
  side: OrderSide;
  type: OrderType;
  price: Price;
  quantity: Quantity;
}
