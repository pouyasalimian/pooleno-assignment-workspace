import { describe, expect, it } from 'vitest';
import { OrderBook } from '../../domain/matching/order-book.js';
import { OrderSide } from '../../domain/order/enums/order-side.js';
import { OrderStatus } from '../../domain/order/enums/order-status.js';
import { OrderType } from '../../domain/order/enums/order-type.js';
import { Order } from '../../domain/order/order.js';
import { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../domain/order/value-objects/price.js';
import { Quantity } from '../../domain/order/value-objects/quantity.js';
import type { OrderRepository } from '../ports/order.repository.js';
import { OrderBookRegistry } from './order-book-registry.js';
import { RebuildOrderBooksService } from './rebuild-order-books.service.js';

function order(id: string, createdAt: string) {
  const market = MarketSymbol.parse('BTC-USD');
  const quantity = Quantity.parse('1');
  return Order.restore({
    id,
    market,
    side: OrderSide.BUY,
    type: OrderType.LIMIT,
    price: Price.parse('10'),
    quantity,
    remainingQuantity: quantity,
    status: OrderStatus.OPEN,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  });
}

describe('RebuildOrderBooksService', () => {
  it('restores FIFO by creation time and id regardless of repository order', async () => {
    const registry = new OrderBookRegistry();
    const oldBook = new OrderBook(MarketSymbol.parse('ETH-USD'));
    registry.add(oldBook);
    const repository = {
      findAllActive: async () => [
        order('b', '2025-01-01T00:00:00Z'),
        order('z', '2025-01-01T00:00:00Z'),
        order('a', '2025-01-01T00:00:00Z'),
      ],
    } as unknown as OrderRepository;

    await new RebuildOrderBooksService(repository, registry).execute();

    const restored = registry.get('BTC-USD')!;
    expect(restored.getBestOrder(OrderSide.BUY)?.id).toBe('a');
    expect(registry.get('ETH-USD')).toBeUndefined();
  });

  it('keeps the current registry if rebuilding fails before replacement', async () => {
    const registry = new OrderBookRegistry();
    const current = new OrderBook(MarketSymbol.parse('BTC-USD'));
    registry.add(current);
    const repository = {
      findAllActive: async () => {
        throw new Error('database unavailable');
      },
    } as unknown as OrderRepository;

    await expect(
      new RebuildOrderBooksService(repository, registry).execute(),
    ).rejects.toThrow('database unavailable');
    expect(registry.get('BTC-USD')).toBe(current);
  });
});
