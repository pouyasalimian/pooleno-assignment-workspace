import { randomUUID } from 'node:crypto';
import { Order as DomainOrder } from '../../../domain/order/order.js';
import { OrderSide } from '../../../domain/order/enums/order-side.js';
import { OrderType } from '../../../domain/order/enums/order-type.js';
import { MarketSymbol } from '../../../domain/order/value-objects/market-symbol.js';
import { Price } from '../../../domain/order/value-objects/price.js';
import { Quantity } from '../../../domain/order/value-objects/quantity.js';
import {
  Prisma,
  type Order as PrismaOrder,
} from '../../../generated/prisma/client.js';
import { OrderMapper } from './order.mapper.js';

describe('OrderMapper', () => {
  it('maps financial values to Decimal and restores exact domain values', () => {
    const id = randomUUID();
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const order = DomainOrder.create({
      id,
      market: MarketSymbol.parse('BTC-USD'),
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: Price.parse('123456789012345678901234567890.12345678'),
      quantity: Quantity.parse('0.00000003'),
      createdAt,
    });
    const createInput = OrderMapper.toCreateInput(order);
    const inputPrice = createInput.price as Prisma.Decimal;
    const inputQuantity = createInput.quantity as Prisma.Decimal;
    const inputRemainingQuantity =
      createInput.remainingQuantity as Prisma.Decimal;
    const row = {
      ...createInput,
      price: new Prisma.Decimal(inputPrice),
      quantity: new Prisma.Decimal(inputQuantity),
      remainingQuantity: new Prisma.Decimal(inputRemainingQuantity),
      updatedAt: createdAt,
    } as unknown as PrismaOrder;

    const restored = OrderMapper.toDomain(row);

    expect(inputPrice.toFixed(8)).toBe(
      '123456789012345678901234567890.12345678',
    );
    expect(restored.price.toString()).toBe(
      '123456789012345678901234567890.12345678',
    );
    expect(restored.quantity.toString()).toBe('0.00000003');
    expect(restored.remainingQuantity.toString()).toBe('0.00000003');
    expect(restored.createdAt).toEqual(createdAt);
  });
});
