import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { Price } from '../order/value-objects/price.js';
import { FifoQueue } from './fifo-queue.js';

export class PriceLevel {
  readonly orders = new FifoQueue<Order>();

  constructor(readonly price: Price) {}

  get orderCount(): number {
    return this.orders.size;
  }

  get isEmpty(): boolean {
    return this.orders.size === 0;
  }

  enqueue(order: Order): void {
    if (order.price.key !== this.price.key) {
      throw new OrderInvariantError(
        'Order price must match its containing price level',
      );
    }
    this.orders.enqueue(order);
  }

  peek(): Order | undefined {
    return this.orders.peek();
  }

  dequeue(): Order | undefined {
    return this.orders.dequeue();
  }

  replaceHead(expected: Order, replacement: Order): boolean {
    if (replacement.price.key !== this.price.key) {
      throw new OrderInvariantError(
        'Replacement order price must match its containing price level',
      );
    }
    return this.orders.replaceHead(expected, replacement);
  }
}
