import { randomUUID } from 'node:crypto';
import { Trade as DomainTrade } from '../../../domain/trade/trade.js';
import { MarketSymbol } from '../../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../../domain/order/value-objects/price.js';
import { Quantity } from '../../../domain/order/value-objects/quantity.js';
import {
  Prisma,
  type Trade as PrismaTrade,
} from '../../../generated/prisma/client.js';
import { TradeMapper } from './trade.mapper.js';

describe('TradeMapper', () => {
  it('maps price and quantity through exact Prisma Decimal strings', () => {
    const trade = DomainTrade.create({
      id: randomUUID(),
      market: MarketSymbol.parse('BTC-USD'),
      buyOrderId: randomUUID(),
      sellOrderId: randomUUID(),
      price: Price.parse('0.00000001'),
      quantity: Quantity.parse('123456789012345678901234567890.12345678'),
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const createInput = TradeMapper.toCreateInput(trade);
    const inputPrice = createInput.price as Prisma.Decimal;
    const inputQuantity = createInput.quantity as Prisma.Decimal;
    const row = {
      ...createInput,
      price: new Prisma.Decimal(inputPrice),
      quantity: new Prisma.Decimal(inputQuantity),
    } as unknown as PrismaTrade;

    const restored = TradeMapper.toDomain(row);
    expect(restored.price.toString()).toBe('0.00000001');
    expect(restored.quantity.toString()).toBe(
      '123456789012345678901234567890.12345678',
    );
  });
});
