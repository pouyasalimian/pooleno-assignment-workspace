import { OrderInvariantError } from '../errors/domain-error.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Price } from '../order/value-objects/price.js';
import { Quantity } from '../order/value-objects/quantity.js';

export interface CreateTradeInput {
  id: string;
  market: MarketSymbol;
  buyOrderId: string;
  sellOrderId: string;
  price: Price;
  quantity: Quantity;
  createdAt?: Date;
}

export class Trade {
  private constructor(
    readonly id: string,
    readonly market: MarketSymbol,
    readonly buyOrderId: string,
    readonly sellOrderId: string,
    readonly price: Price,
    readonly quantity: Quantity,
    readonly createdAt: Date,
  ) {
    if (!id.trim() || !buyOrderId.trim() || !sellOrderId.trim()) {
      throw new OrderInvariantError('Trade and order ids must not be empty');
    }
    if (buyOrderId === sellOrderId) {
      throw new OrderInvariantError('A trade must match two distinct orders');
    }
    if (quantity.isZero) {
      throw new OrderInvariantError('Trade quantity must be greater than zero');
    }
  }

  static create(input: CreateTradeInput): Trade {
    return new Trade(
      input.id,
      input.market,
      input.buyOrderId,
      input.sellOrderId,
      input.price,
      input.quantity,
      input.createdAt ?? new Date(),
    );
  }
}
