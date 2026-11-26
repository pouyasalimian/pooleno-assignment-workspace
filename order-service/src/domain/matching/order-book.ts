import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { OrderSide } from '../order/enums/order-side.js';
import { OrderStatus } from '../order/enums/order-status.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { MatchingPlan } from './matching-plan.js';
import { PriceLevel } from './price-level.js';
import { PriceSide } from './price-side.js';

/** One in-memory book for a single market. */
export class OrderBook {
  readonly identity = Symbol('order-book');
  private revision = 0;
  private readonly bids: PriceSide;
  private readonly asks: PriceSide;
  private readonly ordersById = new Map<string, Order>();

  constructor(readonly market: MarketSymbol) {
    this.bids = new PriceSide(market, OrderSide.BUY);
    this.asks = new PriceSide(market, OrderSide.SELL);
  }

  get version(): number {
    return this.revision;
  }

  get orderCount(): number {
    return this.ordersById.size;
  }

  getOrder(id: string): Order | undefined {
    return this.ordersById.get(id);
  }

  getBestOrder(side: OrderSide): Order | undefined {
    return this.priceSide(side).peekBestOrder();
  }

  *levelsInPriorityOrder(side: OrderSide): IterableIterator<PriceLevel> {
    yield* this.priceSide(side).levelsInPriorityOrder();
  }

  /** Adds an active persisted order during book reconstruction or test setup. */
  restoreOrder(order: Order): void {
    this.validateOrderScope(order);
    if (order.status === OrderStatus.FILLED || order.remainingQuantity.isZero) {
      throw new OrderInvariantError(
        'Only active orders can be restored to a book',
      );
    }
    if (this.ordersById.has(order.id)) {
      throw new OrderInvariantError(`Duplicate resting order id: ${order.id}`);
    }

    this.priceSide(order.side).add(order);
    this.ordersById.set(order.id, order);
    this.revision += 1;
  }

  /** Applies a calculated plan after the caller's persistence transaction commits. */
  apply(plan: MatchingPlan): void {
    this.validatePlan(plan);

    for (const change of plan.restingOrderChanges) {
      const side = this.priceSide(change.before.side);
      if (change.after.status === OrderStatus.FILLED) {
        const removed = side.dequeueBestOrder();
        if (removed !== change.before) {
          throw new OrderInvariantError(
            'Resting order changed while applying plan',
          );
        }
        this.ordersById.delete(change.before.id);
      } else {
        if (!side.replaceBestOrder(change.before, change.after)) {
          throw new OrderInvariantError(
            'Resting order changed while applying plan',
          );
        }
        this.ordersById.set(change.after.id, change.after);
      }
    }

    if (plan.incomingRests) {
      this.priceSide(plan.updatedIncomingOrder.side).add(
        plan.updatedIncomingOrder,
      );
      this.ordersById.set(
        plan.updatedIncomingOrder.id,
        plan.updatedIncomingOrder,
      );
    }
    this.revision += 1;
  }

  assertConsistent(): void {
    this.bids.assertConsistent();
    this.asks.assertConsistent();

    const seen = new Set<string>();
    for (const side of [OrderSide.BUY, OrderSide.SELL]) {
      for (const level of this.levelsInPriorityOrder(side)) {
        for (const order of level.orders.toArray()) {
          if (seen.has(order.id) || this.ordersById.get(order.id) !== order) {
            throw new OrderInvariantError(
              'Order book contains a duplicate or unindexed order',
            );
          }
          seen.add(order.id);
        }
      }
    }
    if (seen.size !== this.ordersById.size) {
      throw new OrderInvariantError('Order id index and price sides differ');
    }
  }

  private validatePlan(plan: MatchingPlan): void {
    if (
      plan.bookIdentity !== this.identity ||
      plan.bookVersion !== this.revision ||
      plan.market.value !== this.market.value
    ) {
      throw new OrderInvariantError(
        'Matching plan is stale or belongs to another book',
      );
    }
    this.validateOrderScope(plan.originalIncomingOrder);
    this.validateOrderScope(plan.updatedIncomingOrder);
    if (
      plan.originalIncomingOrder.status !== OrderStatus.OPEN ||
      plan.originalIncomingOrder.remainingQuantity.compareTo(
        plan.originalIncomingOrder.quantity,
      ) !== 0
    ) {
      throw new OrderInvariantError(
        'Matching plan must start with a new open order',
      );
    }
    if (this.ordersById.has(plan.originalIncomingOrder.id)) {
      throw new OrderInvariantError(
        `Incoming order id already exists: ${plan.originalIncomingOrder.id}`,
      );
    }
    if (
      plan.updatedIncomingOrder.id !== plan.originalIncomingOrder.id ||
      plan.updatedIncomingOrder.side !== plan.originalIncomingOrder.side ||
      plan.updatedIncomingOrder.type !== plan.originalIncomingOrder.type ||
      plan.updatedIncomingOrder.price.key !==
        plan.originalIncomingOrder.price.key ||
      plan.updatedIncomingOrder.quantity.units !==
        plan.originalIncomingOrder.quantity.units ||
      plan.incomingRests === plan.updatedIncomingOrder.remainingQuantity.isZero
    ) {
      throw new OrderInvariantError(
        'Matching plan has inconsistent incoming order state',
      );
    }

    if (plan.trades.length !== plan.restingOrderChanges.length) {
      throw new OrderInvariantError(
        'Each resting order change must have exactly one trade',
      );
    }
    let totalExecutedUnits = 0n;
    const tradeIds = new Set<string>();
    const changesBySide = new Map<
      OrderSide,
      (typeof plan.restingOrderChanges)[number][]
    >();
    for (const [index, change] of plan.restingOrderChanges.entries()) {
      if (this.ordersById.get(change.before.id) !== change.before) {
        throw new OrderInvariantError(
          'Matching plan references a changed resting order',
        );
      }
      if (
        change.before.side === plan.originalIncomingOrder.side ||
        change.after.id !== change.before.id ||
        change.after.market.value !== change.before.market.value ||
        change.after.side !== change.before.side ||
        change.after.type !== change.before.type ||
        change.after.price.key !== change.before.price.key ||
        change.after.quantity.units !== change.before.quantity.units ||
        change.after.remainingQuantity.compareTo(
          change.before.remainingQuantity,
        ) >= 0
      ) {
        throw new OrderInvariantError(
          'Matching plan has an invalid resting order update',
        );
      }

      const trade = plan.trades[index]!;
      const executedUnits =
        change.before.remainingQuantity.units -
        change.after.remainingQuantity.units;
      const expectedBuyOrderId =
        plan.originalIncomingOrder.side === OrderSide.BUY
          ? plan.originalIncomingOrder.id
          : change.before.id;
      const expectedSellOrderId =
        plan.originalIncomingOrder.side === OrderSide.SELL
          ? plan.originalIncomingOrder.id
          : change.before.id;
      if (
        tradeIds.has(trade.id) ||
        trade.market.value !== this.market.value ||
        trade.buyOrderId !== expectedBuyOrderId ||
        trade.sellOrderId !== expectedSellOrderId ||
        trade.price.key !== change.before.price.key ||
        trade.quantity.units !== executedUnits
      ) {
        throw new OrderInvariantError(
          'Matching plan contains an inconsistent trade',
        );
      }
      tradeIds.add(trade.id);
      totalExecutedUnits += executedUnits;

      const updates = changesBySide.get(change.before.side) ?? [];
      updates.push({ before: change.before, after: change.after });
      changesBySide.set(change.before.side, updates);
    }
    if (
      totalExecutedUnits !==
      plan.originalIncomingOrder.quantity.units -
        plan.updatedIncomingOrder.remainingQuantity.units
    ) {
      throw new OrderInvariantError(
        'Trade quantities do not match incoming order execution',
      );
    }

    for (const [side, changes] of changesBySide) {
      const restingOrders = this.ordersInPriorityOrder(side);
      for (
        let changeIndex = 0;
        changeIndex < changes.length;
        changeIndex += 1
      ) {
        const change = changes[changeIndex]!;
        if (restingOrders.next().value !== change.before) {
          throw new OrderInvariantError(
            'Matching plan does not follow current price-time priority',
          );
        }
        if (
          change.after.status !== OrderStatus.FILLED &&
          changeIndex !== changes.length - 1
        ) {
          throw new OrderInvariantError(
            'A partially filled resting order must remain at the queue head',
          );
        }
      }
    }
  }

  private validateOrderScope(order: Order): void {
    if (order.market.value !== this.market.value) {
      throw new OrderInvariantError(
        'Order market does not match its order book',
      );
    }
  }

  private *ordersInPriorityOrder(side: OrderSide): IterableIterator<Order> {
    for (const level of this.levelsInPriorityOrder(side)) {
      yield* level.orders;
    }
  }

  private priceSide(side: OrderSide): PriceSide {
    return side === OrderSide.BUY ? this.bids : this.asks;
  }
}
