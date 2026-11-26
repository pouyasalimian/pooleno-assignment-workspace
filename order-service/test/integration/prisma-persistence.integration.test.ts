import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { OrderSide as DomainOrderSide } from '../../src/domain/order/enums/order-side.js';
import { OrderType as DomainOrderType } from '../../src/domain/order/enums/order-type.js';
import { MatchingEngine } from '../../src/domain/matching/matching-engine.js';
import { OrderBookRegistry } from '../../src/application/orders/order-book-registry.js';
import { PlaceOrderUseCase } from '../../src/application/orders/place-order.use-case.js';
import { RebuildOrderBooksService } from '../../src/application/orders/rebuild-order-books.service.js';
import { InMemoryMarketLock } from '../../src/infrastructure/persistence/in-memory-market-lock.js';
import { PrismaOrderPlacementUnitOfWork } from '../../src/infrastructure/persistence/prisma-order-placement-unit-of-work.js';
import { PrismaOrderRepository } from '../../src/infrastructure/persistence/repositories/prisma-order.repository.js';
import { MarketSymbol } from '../../src/domain/order/value-objects/market-symbol.js';
import { Price } from '../../src/domain/order/value-objects/price.js';
import { Quantity } from '../../src/domain/order/value-objects/quantity.js';
import { Order as DomainOrder } from '../../src/domain/order/order.js';
import {
  OrderSide,
  OrderStatus,
  OrderType,
  Prisma,
  ProcessedEventStatus,
} from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { PrismaOutboxPublicationRepository } from '../../src/infrastructure/persistence/repositories/prisma-outbox-publication.repository.js';
import { PrismaProcessedEventRepository } from '../../src/infrastructure/persistence/repositories/prisma-processed-event.repository.js';
import { ProcessOrderEventUseCase } from '../../src/application/consumer/process-order-event.use-case.js';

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

  it('durably records permanent consumer failures idempotently', async () => {
    const eventId = randomUUID();
    const repository = new PrismaProcessedEventRepository(prisma);
    try {
      await repository.recordFailure({
        eventId,
        eventType: 'ORDER_ACCEPTED',
        lastError: 'permanent mock API rejection',
      });
      await repository.recordFailure({
        eventId,
        eventType: 'ORDER_ACCEPTED',
        lastError: 'duplicate failure delivery',
      });
      const record = await prisma.processedEvent.findUnique({
        where: { eventId },
      });
      expect(record).toMatchObject({
        status: ProcessedEventStatus.FAILED,
        lastError: 'permanent mock API rejection',
      });
    } finally {
      await prisma.processedEvent.deleteMany({ where: { eventId } });
    }
  });

  it('does not repeat the external effect when a processed Kafka event is redelivered', async () => {
    const eventId = randomUUID();
    const orderId = randomUUID();
    const repository = new PrismaProcessedEventRepository(prisma);
    let externalCalls = 0;
    const processor = new ProcessOrderEventUseCase(repository, {
      execute: async () => {
        externalCalls += 1;
        return { externalReference: 'mock-stable-reference' };
      },
    });
    const body = JSON.stringify({
      eventId,
      eventType: 'ORDER_ACCEPTED',
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      aggregateId: orderId,
      aggregateType: 'ORDER',
      partitionKey: 'BTC-USD',
      data: {
        orderId,
        market: 'BTC-USD',
        side: 'BUY',
        type: 'LIMIT',
        price: '100',
        quantity: '1',
      },
    });

    try {
      const first = await processor.execute(body, eventId);
      const redelivery = await processor.execute(body, eventId);
      expect(first).toMatchObject({ status: 'SUCCEEDED', duplicate: false });
      expect(redelivery).toMatchObject({
        status: 'SUCCEEDED',
        duplicate: true,
      });
      expect(externalCalls).toBe(1);
      expect(await prisma.processedEvent.count({ where: { eventId } })).toBe(1);
    } finally {
      await prisma.processedEvent.deleteMany({ where: { eventId } });
    }
  });

  it('rolls back placement on outbox failure and rebuilds committed orders after restart', async () => {
    const market = MarketSymbol.parse('R5TEST-USD');
    const orderRepository = new PrismaOrderRepository(prisma);
    const collisionRestingId = randomUUID();
    const collisionIncomingId = randomUUID();
    const collisionEventId = randomUUID();
    const recoveryRestingId = randomUUID();
    const recoveryIncomingId = randomUUID();
    const recoveryEventId = randomUUID();
    const seededOutboxId = collisionEventId;
    const seededOrder = DomainOrder.create({
      id: collisionRestingId,
      market,
      side: DomainOrderSide.SELL,
      type: DomainOrderType.LIMIT,
      price: Price.parse('100'),
      quantity: Quantity.parse('1'),
    });

    try {
      await orderRepository.create(seededOrder);
      await prisma.outboxEvent.create({
        data: {
          id: seededOutboxId,
          aggregateType: 'ORDER',
          aggregateId: collisionRestingId,
          eventType: 'ORDER_ACCEPTED',
          eventVersion: 1,
          payload: { eventId: collisionEventId },
        },
      });

      const books = new OrderBookRegistry();
      await new RebuildOrderBooksService(orderRepository, books).execute();
      const failingUseCase = new PlaceOrderUseCase(
        new MatchingEngine(),
        books,
        new InMemoryMarketLock(),
        new PrismaOrderPlacementUnitOfWork(prisma),
        () => collisionEventId,
      );
      await expect(
        failingUseCase.execute({
          id: collisionIncomingId,
          market,
          side: DomainOrderSide.BUY,
          type: DomainOrderType.LIMIT,
          price: Price.parse('101'),
          quantity: Quantity.parse('1'),
        }),
      ).rejects.toMatchObject({ code: 'P2002' });

      const [rolledBackIncoming, unchangedResting, rolledBackTrades] =
        await Promise.all([
          prisma.order.findUnique({ where: { id: collisionIncomingId } }),
          prisma.order.findUnique({ where: { id: collisionRestingId } }),
          prisma.trade.findMany({ where: { buyOrderId: collisionIncomingId } }),
        ]);
      expect(rolledBackIncoming).toBeNull();
      expect(unchangedResting?.status).toBe(OrderStatus.OPEN);
      expect(unchangedResting?.remainingQuantity.toFixed(8)).toBe('1.00000000');
      expect(rolledBackTrades).toHaveLength(0);
      expect(
        books
          .get(market)
          ?.getOrder(collisionRestingId)
          ?.remainingQuantity.toString(),
      ).toBe('1');

      await prisma.outboxEvent.delete({ where: { id: seededOutboxId } });
      await prisma.order.delete({ where: { id: collisionRestingId } });

      await orderRepository.create(
        DomainOrder.create({
          id: recoveryRestingId,
          market,
          side: DomainOrderSide.SELL,
          type: DomainOrderType.LIMIT,
          price: Price.parse('100'),
          quantity: Quantity.parse('1'),
        }),
      );
      const recoveryBooks = new OrderBookRegistry();
      await new RebuildOrderBooksService(
        orderRepository,
        recoveryBooks,
      ).execute();
      const successfulUseCase = new PlaceOrderUseCase(
        new MatchingEngine(),
        recoveryBooks,
        new InMemoryMarketLock(),
        new PrismaOrderPlacementUnitOfWork(prisma),
        () => recoveryEventId,
      );
      const placed = await successfulUseCase.execute({
        id: recoveryIncomingId,
        market,
        side: DomainOrderSide.BUY,
        type: DomainOrderType.LIMIT,
        price: Price.parse('101'),
        quantity: Quantity.parse('3'),
      });
      expect(placed.trades).toHaveLength(1);

      const recoveredBooks = new OrderBookRegistry();
      await new RebuildOrderBooksService(
        orderRepository,
        recoveredBooks,
      ).execute();
      const recoveredIncoming = recoveredBooks
        .get(market)
        ?.getOrder(recoveryIncomingId);
      expect(recoveredIncoming?.remainingQuantity.toString()).toBe('2');
      expect(recoveredIncoming?.status).toBe(OrderStatus.PARTIALLY_FILLED);
      expect(
        await prisma.trade.count({ where: { buyOrderId: recoveryIncomingId } }),
      ).toBe(1);
      expect(
        await prisma.outboxEvent.findUnique({ where: { id: recoveryEventId } }),
      ).not.toBeNull();
    } finally {
      await prisma.trade.deleteMany({
        where: {
          OR: [
            { buyOrderId: { in: [collisionIncomingId, recoveryIncomingId] } },
            { sellOrderId: { in: [collisionIncomingId, recoveryIncomingId] } },
          ],
        },
      });
      await prisma.order.deleteMany({
        where: {
          id: {
            in: [
              collisionIncomingId,
              collisionRestingId,
              recoveryIncomingId,
              recoveryRestingId,
            ],
          },
        },
      });
      await prisma.outboxEvent.deleteMany({
        where: { id: { in: [seededOutboxId, recoveryEventId] } },
      });
    }
  });

  it('claims outbox rows exclusively, recovers expired leases, and honors retry times', async () => {
    const id = randomUUID();
    const aggregateId = randomUUID();
    const repository = new PrismaOutboxPublicationRepository(prisma);
    const claimedAt = new Date('2026-01-01T00:00:00.000Z');
    const payload = {
      eventId: id,
      eventType: 'ORDER_ACCEPTED',
      eventVersion: 1,
      occurredAt: claimedAt.toISOString(),
      aggregateId,
      aggregateType: 'ORDER',
      partitionKey: 'BTC-USD',
      data: { orderId: aggregateId },
    };
    await prisma.outboxEvent.create({
      data: {
        id,
        aggregateType: 'ORDER',
        aggregateId,
        eventType: 'ORDER_ACCEPTED',
        eventVersion: 1,
        occurredAt: claimedAt,
        payload,
      },
    });

    try {
      const initialClaim = {
        limit: 1,
        maxAttempts: 3,
        now: claimedAt,
        leaseExpiresBefore: new Date(claimedAt.getTime() - 60_000),
      };
      const [firstWorker, secondWorker] = await Promise.all([
        repository.claimReady({ ...initialClaim, workerId: 'worker-a' }),
        repository.claimReady({ ...initialClaim, workerId: 'worker-b' }),
      ]);
      expect(firstWorker.length + secondWorker.length).toBe(1);
      const winningWorker = firstWorker.length ? 'worker-a' : 'worker-b';
      const expiredClaimTime = new Date(claimedAt.getTime() + 120_000);
      const recovered = await repository.claimReady({
        workerId: 'worker-recovered',
        limit: 1,
        maxAttempts: 3,
        now: expiredClaimTime,
        leaseExpiresBefore: new Date(expiredClaimTime.getTime() - 60_000),
      });
      expect(recovered).toHaveLength(1);
      expect(recovered[0]).toMatchObject({ id, attempts: 2 });

      const retryAt = new Date(expiredClaimTime.getTime() + 10_000);
      await repository.recordFailure({
        eventId: id,
        workerId: 'worker-recovered',
        error: 'broker timeout',
        nextAttemptAt: retryAt,
      });
      const beforeRetry = await repository.claimReady({
        workerId: winningWorker,
        limit: 1,
        maxAttempts: 3,
        now: new Date(retryAt.getTime() - 1),
        leaseExpiresBefore: new Date(retryAt.getTime() - 60_001),
      });
      expect(beforeRetry).toHaveLength(0);
      const retry = await repository.claimReady({
        workerId: winningWorker,
        limit: 1,
        maxAttempts: 3,
        now: retryAt,
        leaseExpiresBefore: new Date(retryAt.getTime() - 60_001),
      });
      expect(retry).toHaveLength(1);
      expect(retry[0]?.attempts).toBe(3);
      await repository.markPublished({
        eventId: id,
        workerId: winningWorker,
        publishedAt: retryAt,
      });
      expect(
        await repository.claimReady({
          workerId: 'worker-after-publish',
          limit: 1,
          maxAttempts: 3,
          now: new Date(retryAt.getTime() + 120_000),
          leaseExpiresBefore: new Date(retryAt.getTime() + 60_000),
        }),
      ).toHaveLength(0);
    } finally {
      await prisma.outboxEvent.deleteMany({ where: { id } });
    }
  });
});
