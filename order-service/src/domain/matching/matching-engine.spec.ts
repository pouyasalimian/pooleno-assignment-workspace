import { OrderInvariantError } from '../errors/domain-error.js';
import { Order } from '../order/order.js';
import { OrderSide } from '../order/enums/order-side.js';
import { OrderStatus } from '../order/enums/order-status.js';
import { OrderType } from '../order/enums/order-type.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Price } from '../order/value-objects/price.js';
import { Quantity } from '../order/value-objects/quantity.js';
import { MatchingEngine } from './matching-engine.js';
import { OrderBook } from './order-book.js';

const market = MarketSymbol.parse('BTC-USD');
const otherMarket = MarketSymbol.parse('ETH-USD');

function makeOrder(
  id: string,
  side: OrderSide,
  price: string,
  quantity: string,
  orderMarket = market,
): Order {
  return Order.create({
    id,
    market: orderMarket,
    side,
    type: OrderType.LIMIT,
    price: Price.parse(price),
    quantity: Quantity.parse(quantity),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  });
}

function makeEngine(): MatchingEngine {
  let tradeNumber = 0;
  return new MatchingEngine({
    now: () => new Date('2026-01-02T00:00:00.000Z'),
    createTradeId: () => `trade-${++tradeNumber}`,
  });
}

describe('MatchingEngine', () => {
  it('leaves a non-crossing order untouched and plans it to rest', () => {
    const book = new OrderBook(market);
    const ask = makeOrder('ask-1', OrderSide.SELL, '101', '2');
    const incoming = makeOrder('buy-1', OrderSide.BUY, '100', '3');
    book.restoreOrder(ask);

    const plan = makeEngine().plan(book, incoming);

    expect(plan.trades).toHaveLength(0);
    expect(plan.restingOrderChanges).toHaveLength(0);
    expect(plan.updatedIncomingOrder).toBe(incoming);
    expect(plan.incomingRests).toBe(true);
    expect(book.orderCount).toBe(1);
    expect(book.getOrder('ask-1')).toBe(ask);

    book.apply(plan);
    expect(book.getOrder('buy-1')).toBe(incoming);
    book.assertConsistent();
  });

  it('matches by best price then FIFO and executes at each resting price', () => {
    const book = new OrderBook(market);
    const worseAsk = makeOrder('ask-101', OrderSide.SELL, '101', '2');
    const firstAt100 = makeOrder('ask-100-first', OrderSide.SELL, '100', '1');
    const secondAt100 = makeOrder(
      'ask-100-second',
      OrderSide.SELL,
      '100.0',
      '1',
    );
    const outsideLimit = makeOrder('ask-103', OrderSide.SELL, '103', '4');
    book.restoreOrder(worseAsk);
    book.restoreOrder(firstAt100);
    book.restoreOrder(secondAt100);
    book.restoreOrder(outsideLimit);

    const plan = makeEngine().plan(
      book,
      makeOrder('buy-1', OrderSide.BUY, '101', '4'),
    );

    expect(plan.trades.map((trade) => trade.sellOrderId)).toEqual([
      'ask-100-first',
      'ask-100-second',
      'ask-101',
    ]);
    expect(plan.trades.map((trade) => trade.price.toString())).toEqual([
      '100',
      '100',
      '101',
    ]);
    expect(plan.trades.map((trade) => trade.quantity.toString())).toEqual([
      '1',
      '1',
      '2',
    ]);
    expect(plan.incomingRests).toBe(false);
    expect(book.orderCount).toBe(4);

    book.apply(plan);
    expect(book.orderCount).toBe(1);
    expect(book.getOrder('ask-103')).toBe(outsideLimit);
    book.assertConsistent();
  });

  it('partially fills a resting order without changing its FIFO position', () => {
    const book = new OrderBook(market);
    const firstAsk = makeOrder('ask-first', OrderSide.SELL, '100', '5');
    const secondAsk = makeOrder('ask-second', OrderSide.SELL, '100', '2');
    book.restoreOrder(firstAsk);
    book.restoreOrder(secondAsk);

    const plan = makeEngine().plan(
      book,
      makeOrder('buy-1', OrderSide.BUY, '100', '2'),
    );
    expect(plan.restingOrderChanges[0]?.after.status).toBe(
      OrderStatus.PARTIALLY_FILLED,
    );
    expect(
      plan.restingOrderChanges[0]?.after.remainingQuantity.toString(),
    ).toBe('3');

    book.apply(plan);
    expect(book.getBestOrder(OrderSide.SELL)?.id).toBe('ask-first');
    expect(book.getOrder('ask-first')?.remainingQuantity.toString()).toBe('3');
    expect(book.getBestOrder(OrderSide.BUY)).toBeUndefined();
    book.assertConsistent();
  });

  it('rests an incoming partially filled order at its original limit price', () => {
    const book = new OrderBook(market);
    book.restoreOrder(makeOrder('ask-1', OrderSide.SELL, '99', '1'));
    const incoming = makeOrder('buy-1', OrderSide.BUY, '100', '3');

    const plan = makeEngine().plan(book, incoming);
    expect(plan.updatedIncomingOrder.status).toBe(OrderStatus.PARTIALLY_FILLED);
    expect(plan.updatedIncomingOrder.remainingQuantity.toString()).toBe('2');
    expect(plan.incomingRests).toBe(true);
    expect(plan.trades[0]?.price.toString()).toBe('99');

    book.apply(plan);
    expect(book.getBestOrder(OrderSide.BUY)?.id).toBe('buy-1');
    expect(book.getOrder('buy-1')?.price.toString()).toBe('100');
    expect(book.getOrder('ask-1')).toBeUndefined();
    book.assertConsistent();
  });

  it('matches across crossing levels, stops at the limit, and keeps residual quantity', () => {
    const book = new OrderBook(market);
    book.restoreOrder(makeOrder('ask-100', OrderSide.SELL, '100', '1'));
    book.restoreOrder(makeOrder('ask-101', OrderSide.SELL, '101', '1'));
    book.restoreOrder(makeOrder('ask-102', OrderSide.SELL, '102', '2'));

    const plan = makeEngine().plan(
      book,
      makeOrder('buy-1', OrderSide.BUY, '101', '5'),
    );
    expect(plan.trades.map((trade) => trade.sellOrderId)).toEqual([
      'ask-100',
      'ask-101',
    ]);
    expect(plan.updatedIncomingOrder.remainingQuantity.toString()).toBe('3');
    expect(plan.updatedIncomingOrder.status).toBe(OrderStatus.PARTIALLY_FILLED);

    book.apply(plan);
    expect(book.getBestOrder(OrderSide.SELL)?.id).toBe('ask-102');
    expect(book.getBestOrder(OrderSide.BUY)?.id).toBe('buy-1');
    book.assertConsistent();
  });

  it('matches incoming sells against highest bids first with resting-price execution', () => {
    const book = new OrderBook(market);
    book.restoreOrder(makeOrder('bid-100', OrderSide.BUY, '100', '1'));
    book.restoreOrder(makeOrder('bid-99', OrderSide.BUY, '99', '2'));
    book.restoreOrder(makeOrder('bid-98', OrderSide.BUY, '98', '3'));

    const plan = makeEngine().plan(
      book,
      makeOrder('sell-1', OrderSide.SELL, '99', '3'),
    );
    expect(plan.trades.map((trade) => trade.buyOrderId)).toEqual([
      'bid-100',
      'bid-99',
    ]);
    expect(plan.trades.map((trade) => trade.price.toString())).toEqual([
      '100',
      '99',
    ]);
    expect(plan.updatedIncomingOrder.status).toBe(OrderStatus.FILLED);
    expect(plan.incomingRests).toBe(false);

    book.apply(plan);
    expect(book.getOrder('bid-100')).toBeUndefined();
    expect(book.getOrder('bid-99')).toBeUndefined();
    expect(book.getBestOrder(OrderSide.BUY)?.id).toBe('bid-98');
    book.assertConsistent();
  });

  it('does not mutate the book while planning and rejects stale plans', () => {
    const book = new OrderBook(market);
    const restingAsk = makeOrder('ask-1', OrderSide.SELL, '100', '1');
    book.restoreOrder(restingAsk);
    const plan = makeEngine().plan(
      book,
      makeOrder('buy-1', OrderSide.BUY, '100', '1'),
    );

    expect(book.getOrder('ask-1')).toBe(restingAsk);
    expect(book.getOrder('buy-1')).toBeUndefined();
    book.restoreOrder(makeOrder('ask-2', OrderSide.SELL, '101', '1'));
    expect(() => book.apply(plan)).toThrow('stale or belongs to another book');
    expect(book.getOrder('ask-1')).toBe(restingAsk);
    expect(book.getOrder('buy-1')).toBeUndefined();
    book.assertConsistent();
  });

  it('does not apply a plan to a separate book for the same market', () => {
    const sourceBook = new OrderBook(market);
    sourceBook.restoreOrder(makeOrder('ask-1', OrderSide.SELL, '100', '1'));
    const plan = makeEngine().plan(
      sourceBook,
      makeOrder('buy-1', OrderSide.BUY, '100', '1'),
    );
    const otherBook = new OrderBook(market);
    otherBook.restoreOrder(makeOrder('ask-1', OrderSide.SELL, '100', '1'));

    expect(() => otherBook.apply(plan)).toThrow(
      'stale or belongs to another book',
    );
    expect(
      otherBook.getBestOrder(OrderSide.SELL)?.remainingQuantity.toString(),
    ).toBe('1');
    otherBook.assertConsistent();
  });

  it('rejects an incoming order for a different market', () => {
    const book = new OrderBook(market);
    const incoming = makeOrder(
      'buy-other',
      OrderSide.BUY,
      '100',
      '1',
      otherMarket,
    );

    expect(() => makeEngine().plan(book, incoming)).toThrow(
      OrderInvariantError,
    );
  });
});
