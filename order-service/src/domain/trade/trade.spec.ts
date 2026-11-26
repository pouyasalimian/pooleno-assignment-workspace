import { OrderInvariantError } from '../errors/domain-error.js';
import { MarketSymbol } from '../order/value-objects/market-symbol.js';
import { Price } from '../order/value-objects/price.js';
import { Quantity } from '../order/value-objects/quantity.js';
import { Trade } from './trade.js';

describe('Trade', () => {
  const validTrade = {
    id: 'trade-1',
    market: MarketSymbol.parse('BTC-USD'),
    buyOrderId: 'buy-1',
    sellOrderId: 'sell-1',
    price: Price.parse('10.25'),
    quantity: Quantity.parse('0.5'),
  };

  it('stores a positive trade quantity and price as domain values', () => {
    const trade = Trade.create(validTrade);

    expect(trade.price.toString()).toBe('10.25');
    expect(trade.quantity.toString()).toBe('0.5');
  });

  it('rejects matching an order against itself', () => {
    expect(() =>
      Trade.create({ ...validTrade, sellOrderId: validTrade.buyOrderId }),
    ).toThrow(OrderInvariantError);
  });
});
