import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { OrderSide } from '../order/enums/order-side.js';
import { OrderStatus } from '../order/enums/order-status.js';
import { Trade } from '../trade/trade.js';
import { MatchingPlan } from './matching-plan.js';
import type { MatchingEngineOptions } from './matching-engine.types.js';
import type { RestingOrderChange } from './matching-plan.types.js';
import { OrderBook } from './order-book.js';

export class MatchingEngine {
  private readonly now: () => Date;
  private readonly createTradeId: () => string;

  constructor(options: MatchingEngineOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.createTradeId =
      options.createTradeId ?? (() => globalThis.crypto.randomUUID());
  }

  /** Calculates a plan without mutating the live order book. */
  plan(book: OrderBook, incomingOrder: Order): MatchingPlan {
    if (incomingOrder.market.value !== book.market.value) {
      throw new OrderInvariantError(
        'Incoming order market does not match its book',
      );
    }
    if (
      incomingOrder.status !== OrderStatus.OPEN ||
      incomingOrder.remainingQuantity.compareTo(incomingOrder.quantity) !== 0
    ) {
      throw new OrderInvariantError('Only a new open order can be matched');
    }
    if (book.getOrder(incomingOrder.id)) {
      throw new OrderInvariantError(
        `Incoming order id already exists: ${incomingOrder.id}`,
      );
    }

    const restingSide =
      incomingOrder.side === OrderSide.BUY ? OrderSide.SELL : OrderSide.BUY;
    const plannedAt = this.now();
    let updatedIncomingOrder = incomingOrder;
    const restingOrderChanges: RestingOrderChange[] = [];
    const trades: Trade[] = [];

    for (const level of book.levelsInPriorityOrder(restingSide)) {
      if (updatedIncomingOrder.remainingQuantity.isZero) break;
      if (!this.crosses(incomingOrder, level.price)) break;

      for (const restingOrder of level.orders) {
        if (updatedIncomingOrder.remainingQuantity.isZero) break;

        const executionQuantity =
          updatedIncomingOrder.remainingQuantity.compareTo(
            restingOrder.remainingQuantity,
          ) <= 0
            ? updatedIncomingOrder.remainingQuantity
            : restingOrder.remainingQuantity;
        const updatedRestingOrder = restingOrder.withExecution(
          executionQuantity,
          plannedAt,
        );
        const priorIncomingOrder = updatedIncomingOrder;
        updatedIncomingOrder = updatedIncomingOrder.withExecution(
          executionQuantity,
          plannedAt,
        );
        restingOrderChanges.push({
          before: restingOrder,
          after: updatedRestingOrder,
        });
        trades.push(
          Trade.create({
            id: this.createTradeId(),
            market: book.market,
            buyOrderId:
              incomingOrder.side === OrderSide.BUY
                ? incomingOrder.id
                : restingOrder.id,
            sellOrderId:
              incomingOrder.side === OrderSide.SELL
                ? incomingOrder.id
                : restingOrder.id,
            price: restingOrder.price,
            quantity: executionQuantity,
            createdAt: plannedAt,
          }),
        );

        if (
          updatedIncomingOrder.remainingQuantity.compareTo(
            priorIncomingOrder.remainingQuantity,
          ) >= 0
        ) {
          throw new OrderInvariantError(
            'Matching failed to reduce incoming quantity',
          );
        }
      }
    }

    const incomingRests = !updatedIncomingOrder.remainingQuantity.isZero;
    return new MatchingPlan(
      book.identity,
      book.version,
      book.market,
      incomingOrder,
      updatedIncomingOrder,
      restingOrderChanges,
      trades,
      incomingRests,
    );
  }

  private crosses(incomingOrder: Order, restingPrice: Order['price']): boolean {
    const comparison = restingPrice.compareTo(incomingOrder.price);
    return incomingOrder.side === OrderSide.BUY
      ? comparison <= 0
      : comparison >= 0;
  }
}
