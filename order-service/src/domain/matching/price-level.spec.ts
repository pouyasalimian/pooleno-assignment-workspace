import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { OrderSide } from '../order/enums/order-side.js';
import { OrderType } from '../order/enums/order-type.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Price } from '../order/value-objects/price.js';
import { Quantity } from '../order/value-objects/quantity.js';
import { PriceLevel } from './price-level.js';

describe('PriceLevel', () => {
  it('keeps its price and queues matching orders FIFO', () => {
    const level = new PriceLevel(Price.parse('12.5'));
    const makeOrder = (id: string) =>
      Order.create({
        id,
        market: MarketSymbol.parse('BTC-USD'),
        side: OrderSide.BUY,
        type: OrderType.LIMIT,
        price: Price.parse('12.50000000'),
        quantity: Quantity.parse('1'),
      });
    const first = makeOrder('first');
    const second = makeOrder('second');

    level.enqueue(first);
    level.enqueue(second);
    expect(level.orderCount).toBe(2);
    expect(level.peek()).toBe(first);
    expect(level.dequeue()).toBe(first);
    expect(level.dequeue()).toBe(second);
    expect(level.isEmpty).toBe(true);
  });

  it('rejects an order at a different price', () => {
    const level = new PriceLevel(Price.parse('12'));
    const order = Order.create({
      id: 'mismatch',
      market: MarketSymbol.parse('BTC-USD'),
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: Price.parse('13'),
      quantity: Quantity.parse('1'),
    });

    expect(() => level.enqueue(order)).toThrow(OrderInvariantError);
  });
});
