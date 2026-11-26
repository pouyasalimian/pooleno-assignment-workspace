import { describe, expect, it } from 'vitest';
import { MatchingEngine } from '../../domain/matching/matching-engine.js';
import { OrderBook } from '../../domain/matching/order-book.js';
import { OrderSide } from '../../domain/order/enums/order-side.js';
import { OrderType } from '../../domain/order/enums/order-type.js';
import { Order } from '../../domain/order/order.js';
import { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../domain/order/value-objects/price.js';
import { Quantity } from '../../domain/order/value-objects/quantity.js';
import type { OrderPlacementRepositories } from '../ports/order-placement-unit-of-work.js';
import { InMemoryMarketLock } from '../../infrastructure/persistence/in-memory-market-lock.js';
import { OrderBookRegistry } from './order-book-registry.js';
import { PlaceOrderUseCase } from './place-order.use-case.js';

const market = MarketSymbol.parse('BTC-USD');
const fixedNow = new Date('2026-01-01T00:00:00.000Z');

function makeOrder(
  id: string,
  side: OrderSide,
  price: string,
  quantity: string,
) {
  return Order.create({
    id,
    market,
    side,
    type: OrderType.LIMIT,
    price: Price.parse(price),
    quantity: Quantity.parse(quantity),
    createdAt: fixedNow,
  });
}

function harness() {
  const books = new OrderBookRegistry();
  const persisted: { orders: Order[]; trades: unknown[]; events: unknown[] } = {
    orders: [],
    trades: [],
    events: [],
  };
  const unitOfWork = {
    execute: async <Result>(
      operation: (repositories: OrderPlacementRepositories) => Promise<Result>,
    ) =>
      operation({
        orders: {
          findById: async () => null,
          findActiveByMarket: async () => [],
          findAllActive: async () => [],
          findPage: async () => [],
          count: async () => 0,
          create: async (order) => {
            persisted.orders.push(order);
          },
          save: async (order) => {
            persisted.orders.push(order);
          },
          saveMany: async (orders) => {
            persisted.orders.push(...orders);
          },
        },
        trades: {
          findByOrderId: async () => [],
          findPage: async () => [],
          count: async () => 0,
          saveMany: async (trades) => {
            persisted.trades.push(...trades);
          },
        },
        outboxEvents: {
          create: async (event) => {
            persisted.events.push(event);
          },
        },
      }),
  };
  const useCase = new PlaceOrderUseCase(
    new MatchingEngine({ now: () => fixedNow, createTradeId: () => 'trade-1' }),
    books,
    new InMemoryMarketLock(),
    unitOfWork,
    () => 'event-1',
    () => fixedNow,
  );
  return { books, persisted, useCase };
}

describe('PlaceOrderUseCase', () => {
  it('leaves the live book unchanged when persistence fails', async () => {
    const { books } = harness();
    const book = new OrderBook(market);
    const resting = makeOrder('ask-1', OrderSide.SELL, '100', '2');
    book.restoreOrder(resting);
    books.add(book);

    const failingUseCase = new PlaceOrderUseCase(
      new MatchingEngine({
        now: () => fixedNow,
        createTradeId: () => 'trade-1',
      }),
      books,
      new InMemoryMarketLock(),
      {
        execute: async () => {
          throw new Error('database failure');
        },
      },
      () => 'event-2',
      () => fixedNow,
    );

    await expect(
      failingUseCase.execute({
        id: 'buy-1',
        market,
        side: OrderSide.BUY,
        type: OrderType.LIMIT,
        price: Price.parse('101'),
        quantity: Quantity.parse('1'),
      }),
    ).rejects.toThrow('database failure');
    expect(book.getOrder('ask-1')?.remainingQuantity.toString()).toBe('2');
    expect(book.getOrder('buy-1')).toBeUndefined();
  });

  it('persists the match and accepted event before applying the plan', async () => {
    const { books, persisted, useCase } = harness();
    const book = new OrderBook(market);
    book.restoreOrder(makeOrder('ask-1', OrderSide.SELL, '100', '2'));
    books.add(book);

    const result = await useCase.execute({
      id: 'buy-1',
      market,
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: Price.parse('101'),
      quantity: Quantity.parse('1'),
    });

    expect(result.trades).toHaveLength(1);
    expect(persisted.trades).toHaveLength(1);
    expect(persisted.orders.map((order) => order.id)).toEqual([
      'buy-1',
      'ask-1',
    ]);
    expect(persisted.events).toHaveLength(1);
    expect(book.getOrder('ask-1')?.remainingQuantity.toString()).toBe('1');
    expect(book.getOrder('buy-1')).toBeUndefined();
    expect(result.order.remainingQuantity.toString()).toBe('0');
    expect(result.eventId).toBe('event-1');
  });
});
