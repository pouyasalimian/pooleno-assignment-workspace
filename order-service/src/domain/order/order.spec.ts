import { OrderInvariantError } from '../errors/domain-error.js';
import { MarketSymbol } from './value-objects/market-symbol.js';
import { Price } from './value-objects/price.js';
import { Quantity } from './value-objects/quantity.js';
import { Order } from './order.js';
import { OrderSide } from './enums/order-side.js';
import { OrderStatus } from './enums/order-status.js';
import { OrderType } from './enums/order-type.js';

describe('Order', () => {
  const createOrder = (quantity = '3') =>
    Order.create({
      id: 'order-1',
      market: MarketSymbol.parse('BTC-USD'),
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: Price.parse('100'),
      quantity: Quantity.parse(quantity),
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });

  it('starts open and transitions through partial fill to filled', () => {
    const order = createOrder();
    const partiallyFilled = order.withExecution(Quantity.parse('1.25'));
    const filled = partiallyFilled.withExecution(Quantity.parse('1.75'));

    expect(order.status).toBe(OrderStatus.OPEN);
    expect(order.remainingQuantity.toString()).toBe('3');
    expect(partiallyFilled.status).toBe(OrderStatus.PARTIALLY_FILLED);
    expect(partiallyFilled.remainingQuantity.toString()).toBe('1.75');
    expect(filled.status).toBe(OrderStatus.FILLED);
    expect(filled.remainingQuantity.toString()).toBe('0');
    expect(order.status).toBe(OrderStatus.OPEN);
  });

  it('rejects empty ids, zero executions, and executions above remaining quantity', () => {
    expect(() => createOrder().withExecution(Quantity.zero())).toThrow(
      OrderInvariantError,
    );
    expect(() =>
      createOrder('1').withExecution(Quantity.parse('1.00000001')),
    ).toThrow('cannot exceed remaining quantity');
    expect(() =>
      Order.create({
        id: ' ',
        market: MarketSymbol.parse('BTC-USD'),
        side: OrderSide.BUY,
        type: OrderType.LIMIT,
        price: Price.parse('1'),
        quantity: Quantity.parse('1'),
      }),
    ).toThrow(OrderInvariantError);
  });
});
