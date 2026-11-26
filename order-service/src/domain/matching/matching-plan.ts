import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Order } from '../order/order.js';
import { Trade } from '../trade/trade.js';

export interface RestingOrderChange {
  readonly before: Order;
  readonly after: Order;
}

/** Immutable description of matching results, ready for persistence then apply. */
export class MatchingPlan {
  readonly restingOrderChanges: readonly RestingOrderChange[];
  readonly trades: readonly Trade[];

  constructor(
    readonly bookIdentity: symbol,
    readonly bookVersion: number,
    readonly market: MarketSymbol,
    readonly originalIncomingOrder: Order,
    readonly updatedIncomingOrder: Order,
    restingOrderChanges: readonly RestingOrderChange[],
    trades: readonly Trade[],
    readonly incomingRests: boolean,
  ) {
    this.restingOrderChanges = Object.freeze(
      restingOrderChanges.map((change) => Object.freeze({ ...change })),
    );
    this.trades = Object.freeze([...trades]);
  }
}
