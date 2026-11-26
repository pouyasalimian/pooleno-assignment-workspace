import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import {
  OrderSide,
  OrderStatus,
  OrderType,
  Prisma,
  ProcessedEventStatus,
} from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const integrationDescribe = testDatabaseUrl ? describe : describe.skip;

integrationDescribe('PostgreSQL persistence', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    const config = {
      getOrThrow: () => testDatabaseUrl!,
    } as unknown as ConfigService;
    prisma = new PrismaService(config);
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('round-trips exact decimals and rolls back all related writes', async () => {
    const buyOrderId = randomUUID();
    const sellOrderId = randomUUID();
    const tradeId = randomUUID();
    const outboxId = randomUUID();
    const eventId = randomUUID();
    const priceText = '123456789012345678901234567890.12345678';
    const quantityText = '0.00000001';

    await expect(
      prisma.$transaction(async (transaction) => {
        const orderData = {
          market: 'BTC-USD',
          side: OrderSide.BUY,
          type: OrderType.LIMIT,
          price: new Prisma.Decimal(priceText),
          quantity: new Prisma.Decimal(quantityText),
          remainingQuantity: new Prisma.Decimal(quantityText),
          status: OrderStatus.OPEN,
        };
        const buyOrder = await transaction.order.create({
          data: { id: buyOrderId, ...orderData },
        });
        const sellOrder = await transaction.order.create({
          data: {
            ...orderData,
            id: sellOrderId,
            side: OrderSide.SELL,
          },
        });
        expect(buyOrder.price.toFixed(8)).toBe(priceText);
        expect(buyOrder.quantity.toFixed(8)).toBe(quantityText);

        const trade = await transaction.trade.create({
          data: {
            id: tradeId,
            market: 'BTC-USD',
            buyOrderId,
            sellOrderId,
            price: new Prisma.Decimal(priceText),
            quantity: new Prisma.Decimal(quantityText),
          },
        });
        expect(trade.price.toFixed(8)).toBe(priceText);
        expect(trade.quantity.toFixed(8)).toBe(quantityText);

        await transaction.outboxEvent.create({
          data: {
            id: outboxId,
            aggregateType: 'ORDER',
            aggregateId: buyOrderId,
            eventType: 'ORDER_ACCEPTED',
            eventVersion: 1,
            payload: {
              eventId,
              orderId: buyOrderId,
              price: priceText,
              quantity: quantityText,
            },
          },
        });
        await transaction.processedEvent.create({
          data: {
            eventId,
            eventType: 'ORDER_ACCEPTED',
            status: ProcessedEventStatus.SUCCEEDED,
          },
        });

        throw new Error('force transaction rollback');
      }),
    ).rejects.toThrow('force transaction rollback');

    const [buyOrder, sellOrder, trade, outboxEvent, processedEvent] =
      await Promise.all([
        prisma.order.findUnique({ where: { id: buyOrderId } }),
        prisma.order.findUnique({ where: { id: sellOrderId } }),
        prisma.trade.findUnique({ where: { id: tradeId } }),
        prisma.outboxEvent.findUnique({ where: { id: outboxId } }),
        prisma.processedEvent.findUnique({ where: { eventId } }),
      ]);
    expect([buyOrder, sellOrder, trade, outboxEvent, processedEvent]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('rejects duplicate processed event ids with the database unique key', async () => {
    const eventId = randomUUID();
    const data = {
      eventId,
      eventType: 'ORDER_ACCEPTED',
      status: ProcessedEventStatus.SUCCEEDED,
    };

    await prisma.processedEvent.create({ data });
    try {
      await expect(
        prisma.processedEvent.create({ data }),
      ).rejects.toMatchObject({
        code: 'P2002',
      });
    } finally {
      await prisma.processedEvent.deleteMany({ where: { eventId } });
    }
  });
});
