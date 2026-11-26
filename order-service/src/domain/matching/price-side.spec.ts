import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { OrderSide } from '../order/enums/order-side.js';
import { OrderType } from '../order/enums/order-type.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Price } from '../order/value-objects/price.js';
import { Quantity } from '../order/value-objects/quantity.js';
import { PriceSide } from './price-side.js';

describe('PriceSide', () => {
  const market = MarketSymbol.parse('BTC-USD');
  let nextId = 1;
  const order = (side: OrderSide, price: string, id = `order-${nextId++}`) =>
    Order.create({
      id,
      market,
      side,
      type: OrderType.LIMIT,
      price: Price.parse(price),
      quantity: Quantity.parse('1'),
    });

  beforeEach(() => {
    nextId = 1;
  });

  it('prioritizes highest bids, reuses normalized levels, and preserves FIFO', () => {
    const bids = new PriceSide(market, OrderSide.BUY);
    const firstAt100 = order(OrderSide.BUY, '100');
    const secondAt100 = order(OrderSide.BUY, '100.00000000');
    const at90 = order(OrderSide.BUY, '90');
    const at110 = order(OrderSide.BUY, '110');

    const firstLevel = bids.add(firstAt100);
    expect(bids.add(secondAt100)).toBe(firstLevel);
    bids.add(at90);
    bids.add(at110);

    expect(bids.priceLevelCount).toBe(3);
    expect(bids.orderCount).toBe(4);
    expect(bids.peekBestLevel()?.price.toString()).toBe('110');
    expect(bids.dequeueBestOrder()).toBe(at110);
    expect(bids.getLevel(Price.parse('110'))).toBeUndefined();
    expect(bids.peekBestOrder()).toBe(firstAt100);
    expect(bids.dequeueBestOrder()).toBe(firstAt100);
    expect(bids.dequeueBestOrder()).toBe(secondAt100);
    bids.assertConsistent();

    expect(bids.priceLevelCount).toBe(1);
    expect(bids.orderCount).toBe(1);
    expect(bids.peekBestLevel()?.price.toString()).toBe('90');
  });

  it('prioritizes lowest asks and prunes empty levels from map and heap', () => {
    const asks = new PriceSide(market, OrderSide.SELL);
    const high = order(OrderSide.SELL, '120');
    const low = order(OrderSide.SELL, '100');
    asks.add(high);
    const lowLevel = asks.add(low);

    expect(asks.peekBestLevel()).toBe(lowLevel);
    expect(asks.dequeueBestOrder()).toBe(low);
    expect(asks.getLevel(Price.parse('100'))).toBeUndefined();
    expect(asks.peekBestLevel()?.price.toString()).toBe('120');
    asks.assertConsistent();
  });

  it('rejects orders from another market or side', () => {
    const bids = new PriceSide(market, OrderSide.BUY);
    const wrongSide = order(OrderSide.SELL, '100');
    const otherMarketOrder = Order.create({
      id: 'other-market',
      market: MarketSymbol.parse('ETH-USD'),
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: Price.parse('100'),
      quantity: Quantity.parse('1'),
    });

    expect(() => bids.add(wrongSide)).toThrow(OrderInvariantError);
    expect(() => bids.add(otherMarketOrder)).toThrow(OrderInvariantError);
    expect(bids.priceLevelCount).toBe(0);
  });

  it('can explicitly remove an empty non-best level and keep indexes consistent', () => {
    const bids = new PriceSide(market, OrderSide.BUY);
    const lowLevel = bids.add(order(OrderSide.BUY, '90'));
    bids.add(order(OrderSide.BUY, '110'));
    expect(lowLevel.dequeue()).toBeDefined();

    expect(bids.removeEmptyLevel(lowLevel)).toBe(true);
    expect(bids.removeEmptyLevel(lowLevel)).toBe(false);
    expect(bids.getLevel(Price.parse('90'))).toBeUndefined();
    expect(bids.peekBestLevel()?.price.toString()).toBe('110');
    bids.assertConsistent();
  });
});
