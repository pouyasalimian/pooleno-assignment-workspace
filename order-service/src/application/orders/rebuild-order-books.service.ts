import type { OrderRepository } from '../ports/order.repository.js';
import { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import { OrderBook } from '../../domain/matching/order-book.js';
import { OrderBookRegistry } from './order-book-registry.js';

/** Rebuilds every active market book before the API accepts order requests. */
export class RebuildOrderBooksService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly books: OrderBookRegistry,
  ) {}

  async execute(): Promise<void> {
    const activeOrders = await this.orders.findAllActive();
    const ordered = [...activeOrders].sort((left, right) => {
      const marketOrder = compareStrings(left.market.value, right.market.value);
      if (marketOrder !== 0) return marketOrder;

      const timeOrder = left.createdAt.getTime() - right.createdAt.getTime();
      return timeOrder !== 0 ? timeOrder : compareStrings(left.id, right.id);
    });

    const rebuilt = new Map<string, OrderBook>();
    for (const order of ordered) {
      let book = rebuilt.get(order.market.value);
      if (!book) {
        book = new OrderBook(MarketSymbol.parse(order.market.value));
        rebuilt.set(order.market.value, book);
      }
      book.restoreOrder(order);
    }

    this.books.replaceAll(rebuilt.values());
  }
}

function compareStrings(left: string, right: string): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}
