import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { OrderSide } from '../order/enums/order-side.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Price } from '../order/value-objects/price.js';
import { BinaryHeap } from './binary-heap.js';
import { PriceLevel } from './price-level.js';

/** One market and one order side, ordered by best price then FIFO per level. */
export class PriceSide {
  private readonly levelsByPrice = new Map<string, PriceLevel>();
  private readonly levels: BinaryHeap<PriceLevel>;

  constructor(
    readonly market: MarketSymbol,
    readonly side: OrderSide,
  ) {
    this.levels = new BinaryHeap((left, right) => {
      const order = left.price.compareTo(right.price);
      return side === OrderSide.BUY ? -order : order;
    });
  }

  get priceLevelCount(): number {
    return this.levels.size;
  }

  get orderCount(): number {
    let count = 0;
    for (const level of this.levelsByPrice.values()) count += level.orderCount;
    return count;
  }

  peekBestLevel(): PriceLevel | undefined {
    return this.levels.peek();
  }

  peekBestOrder(): Order | undefined {
    return this.peekBestLevel()?.peek();
  }

  getLevel(price: Price): PriceLevel | undefined {
    return this.levelsByPrice.get(price.key);
  }

  add(order: Order): PriceLevel {
    if (order.market.value !== this.market.value || order.side !== this.side) {
      throw new OrderInvariantError(
        'Order market and side must match its price side',
      );
    }

    let level = this.levelsByPrice.get(order.price.key);
    if (!level) {
      level = new PriceLevel(order.price);
      this.levelsByPrice.set(order.price.key, level);
      this.levels.push(level);
    }
    level.enqueue(order);
    return level;
  }

  /** Removes the oldest order at the best price and prunes an empty level. */
  dequeueBestOrder(): Order | undefined {
    const level = this.peekBestLevel();
    if (!level) return undefined;

    const order = level.dequeue();
    if (level.isEmpty) {
      this.removeEmptyLevel(level);
    }

    return order;
  }

  /** Removes an empty level from both indexes; non-empty levels are preserved. */
  removeEmptyLevel(level: PriceLevel): boolean {
    if (!level.isEmpty) return false;
    if (this.levelsByPrice.get(level.price.key) !== level) return false;

    const removedFromHeap =
      this.levels.peek() === level
        ? this.levels.pop() === level
        : this.levels.remove(level);
    if (!removedFromHeap) {
      throw new OrderInvariantError(
        'Price level map and heap became inconsistent during removal',
      );
    }
    this.levelsByPrice.delete(level.price.key);
    return true;
  }

  /** O(P) development/test assertion for the map/heap/queue invariants. */
  assertConsistent(): void {
    const heapLevels = this.levels.toArray();
    if (heapLevels.length !== this.levelsByPrice.size) {
      throw new OrderInvariantError('Price level heap and map sizes differ');
    }

    const seen = new Set<PriceLevel>();
    for (const level of heapLevels) {
      if (seen.has(level)) {
        throw new OrderInvariantError('Duplicate price level in heap');
      }
      seen.add(level);
      if (level.isEmpty) {
        throw new OrderInvariantError('Empty price level remains indexed');
      }
      if (this.levelsByPrice.get(level.price.key) !== level) {
        throw new OrderInvariantError(
          'Price level heap and map entries differ',
        );
      }
      for (const order of level.orders.toArray()) {
        if (
          order.market.value !== this.market.value ||
          order.side !== this.side ||
          order.price.key !== level.price.key
        ) {
          throw new OrderInvariantError(
            'Order does not match its market, side, or price level',
          );
        }
      }
    }

    for (const [key, level] of this.levelsByPrice) {
      if (key !== level.price.key || !seen.has(level)) {
        throw new OrderInvariantError('Invalid price level map entry');
      }
    }
  }
}
