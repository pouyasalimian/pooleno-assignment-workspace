import { OrderInvariantError } from '../../domain/errors/domain-error.js';
import { MarketSymbol } from '../../domain/order/value-objects/market-symbol.js';
import { OrderBook } from '../../domain/matching/order-book.js';

/** Holds the single in-memory matching book for each market in this process. */
export class OrderBookRegistry {
  private books = new Map<string, OrderBook>();

  get(market: MarketSymbol | string): OrderBook | undefined {
    return this.books.get(typeof market === 'string' ? market : market.value);
  }

  add(book: OrderBook): void {
    if (this.books.has(book.market.value)) {
      throw new OrderInvariantError(
        `An order book already exists for ${book.market.value}`,
      );
    }
    this.books.set(book.market.value, book);
  }

  replaceAll(books: Iterable<OrderBook>): void {
    const replacement = new Map<string, OrderBook>();
    for (const book of books) {
      if (replacement.has(book.market.value)) {
        throw new OrderInvariantError(
          `Duplicate rebuilt order book for ${book.market.value}`,
        );
      }
      replacement.set(book.market.value, book);
    }
    this.books = replacement;
  }

  values(): OrderBook[] {
    return [...this.books.values()];
  }
}
