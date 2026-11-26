import type { MarketSymbol } from '../order/value-objects/market-symbol.js';
import type { Price } from '../order/value-objects/price.js';
import type { Quantity } from '../order/value-objects/quantity.js';

export interface CreateTradeInput {
  id: string;
  market: MarketSymbol;
  buyOrderId: string;
  sellOrderId: string;
  price: Price;
  quantity: Quantity;
  createdAt?: Date;
}
