import type { MarketLock } from '../ports/market-lock.js';
import type { NewOutboxEvent } from '../ports/outbox-event.repository.js';
import type { OrderPlacementUnitOfWork } from '../ports/order-placement-unit-of-work.js';
import { MatchingEngine } from '../../domain/matching/matching-engine.js';
import { OrderBook } from '../../domain/matching/order-book.js';
import { Order } from '../../domain/order/order.js';
import type { Trade } from '../../domain/trade/trade.js';
import { OrderBookRegistry } from './order-book-registry.js';
import type { PlaceOrderCommand } from './place-order.command.js';

export interface PlaceOrderResult {
  order: Order;
  trades: readonly Trade[];
  eventId: string;
}

export class PlaceOrderUseCase {
  constructor(
    private readonly matchingEngine: MatchingEngine,
    private readonly books: OrderBookRegistry,
    private readonly marketLock: MarketLock,
    private readonly unitOfWork: OrderPlacementUnitOfWork,
    private readonly createEventId: () => string = () =>
      globalThis.crypto.randomUUID(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(command: PlaceOrderCommand): Promise<PlaceOrderResult> {
    return this.marketLock.runExclusive(command.market.value, async () => {
      const incomingOrder = Order.create({
        id: command.id,
        market: command.market,
        side: command.side,
        type: command.type,
        price: command.price,
        quantity: command.quantity,
        createdAt: this.now(),
      });
      const existingBook = this.books.get(command.market);
      const book = existingBook ?? new OrderBook(command.market);
      const plan = this.matchingEngine.plan(book, incomingOrder);
      const event = this.createAcceptedOrderEvent(
        this.createEventId(),
        incomingOrder,
      );

      await this.unitOfWork.execute(
        async ({ orders, trades, outboxEvents }) => {
          await orders.create(plan.updatedIncomingOrder);
          await orders.saveMany(
            plan.restingOrderChanges.map((change) => change.after),
          );
          await trades.saveMany(plan.trades);
          await outboxEvents.create(event);
        },
      );

      book.apply(plan);
      if (!existingBook) this.books.add(book);

      return {
        order: plan.updatedIncomingOrder,
        trades: plan.trades,
        eventId: event.id,
      };
    });
  }

  private createAcceptedOrderEvent(
    eventId: string,
    order: Order,
  ): NewOutboxEvent {
    const occurredAt = order.createdAt;
    return {
      id: eventId,
      aggregateType: 'ORDER',
      aggregateId: order.id,
      eventType: 'ORDER_ACCEPTED',
      eventVersion: 1,
      occurredAt,
      payload: {
        eventId,
        eventType: 'ORDER_ACCEPTED',
        eventVersion: 1,
        occurredAt: occurredAt.toISOString(),
        aggregateId: order.id,
        aggregateType: 'ORDER',
        partitionKey: order.market.value,
        data: {
          orderId: order.id,
          market: order.market.value,
          side: order.side,
          type: order.type,
          price: order.price.toString(),
          quantity: order.quantity.toString(),
        },
      },
    };
  }
}
