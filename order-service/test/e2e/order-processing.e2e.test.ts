import { randomUUID } from 'node:crypto';
import { Kafka, type Producer } from 'kafkajs';
import type { ConfigService } from '@nestjs/config';
import { PlaceOrderUseCase } from '../../src/application/orders/place-order.use-case.js';
import { OrderBookRegistry } from '../../src/application/orders/order-book-registry.js';
import { InMemoryMarketLock } from '../../src/infrastructure/persistence/in-memory-market-lock.js';
import { PrismaOrderPlacementUnitOfWork } from '../../src/infrastructure/persistence/prisma-order-placement-unit-of-work.js';
import { PrismaOutboxPublicationRepository } from '../../src/infrastructure/persistence/repositories/prisma-outbox-publication.repository.js';
import { PrismaProcessedEventRepository } from '../../src/infrastructure/persistence/repositories/prisma-processed-event.repository.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { MatchingEngine } from '../../src/domain/matching/matching-engine.js';
import { MarketSymbol } from '../../src/domain/order/value-objects/market-symbol.js';
import { OrderSide } from '../../src/domain/order/enums/order-side.js';
import { OrderType } from '../../src/domain/order/enums/order-type.js';
import { Price } from '../../src/domain/order/value-objects/price.js';
import { Quantity } from '../../src/domain/order/value-objects/quantity.js';
import { PublishOutboxBatch } from '../../src/application/outbox/publish-outbox-batch.use-case.js';
import type {
  EventMessage,
  EventProducer,
} from '../../src/application/ports/event-producer.js';
import type { OutboxPublicationRepository } from '../../src/application/ports/outbox-publication.repository.js';
import type { ProcessedEventRepository } from '../../src/application/ports/processed-event.repository.js';
import type {
  ExternalExecutionClient,
  ExternalExecutionRequest,
} from '../../src/application/ports/external-execution.client.js';
import { ProcessOrderEventUseCase } from '../../src/application/consumer/process-order-event.use-case.js';
import { HandleOrderEventMessage } from '../../src/application/consumer/handle-order-event-message.use-case.js';
import {
  RetryableConsumerError,
  TransientExecutionError,
} from '../../src/application/consumer/consumer-errors.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const brokerAddresses = process.env.TEST_KAFKA_BROKERS?.split(',')
  .map((broker) => broker.trim())
  .filter(Boolean);
const e2eDescribe =
  databaseUrl && brokerAddresses?.length ? describe : describe.skip;
const kafkaTopic = `pooleno.e2e.${randomUUID().replaceAll('-', '').slice(0, 16)}`;
const kafkaGroup = `pooleno-e2e-${randomUUID()}`;

e2eDescribe('order processing E2E (no HTTP API calls)', () => {
  let prisma: PrismaService;
  let kafka: Kafka;
  let admin: ReturnType<Kafka['admin']>;
  let producer: Producer;

  beforeAll(async () => {
    const config = {
      getOrThrow: () => databaseUrl!,
    } as unknown as ConfigService;
    prisma = new PrismaService(config);
    await prisma.$connect();
    kafka = new Kafka({
      clientId: `pooleno-e2e-${randomUUID()}`,
      brokers: brokerAddresses!,
    });
    admin = kafka.admin();
    await admin.connect();
    await admin.createTopics({
      topics: [{ topic: kafkaTopic, numPartitions: 1 }],
    });
    producer = kafka.producer({ allowAutoTopicCreation: false });
    await producer.connect();
  }, 30_000);

  afterAll(async () => {
    await producer?.disconnect().catch(() => undefined);
    await admin?.deleteTopics({ topics: [kafkaTopic] }).catch(() => undefined);
    await admin?.disconnect().catch(() => undefined);
    await prisma?.$disconnect();
  }, 30_000);

  it('commits placement, publishes outbox events, processes them, and commits offsets', async () => {
    const market = createTestMarket();
    const orderIds: string[] = [];
    const eventIds: string[] = [];
    const consumer = kafka.consumer({ groupId: kafkaGroup });
    const execution = new IdempotentExecutionClient();
    const processedRepository = new PrismaProcessedEventRepository(prisma);
    const processEvent = new ProcessOrderEventUseCase(
      processedRepository,
      execution,
    );
    const handler = new HandleOrderEventMessage(
      processEvent,
      processedRepository,
      { publish: async () => undefined },
      `${kafkaTopic}.dlq`,
      { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    );

    let resolveJoined!: () => void;
    const joined = new Promise<void>((resolve) => (resolveJoined = resolve));
    let resolveConsumed!: (count: number) => void;
    let rejectConsumed!: (error: Error) => void;
    const consumed = new Promise<number>((resolve, reject) => {
      resolveConsumed = resolve;
      rejectConsumed = reject;
    });
    let consumedCount = 0;

    try {
      await consumer.connect();
      await consumer.subscribe({ topic: kafkaTopic, fromBeginning: true });
      consumer.on(consumer.events.GROUP_JOIN, resolveJoined);
      consumer.on(consumer.events.CRASH, ({ payload }) => {
        rejectConsumed(payload.error);
      });
      await consumer.run({
        autoCommit: false,
        eachMessage: async ({ topic, partition, message }) => {
          try {
            await handler.execute(
              {
                topic,
                partition,
                offset: message.offset,
                key: message.key?.toString() ?? null,
                value: message.value?.toString('utf8') ?? null,
                headerEventId: headerValue(message.headers?.eventId),
              },
              () =>
                consumer.commitOffsets([
                  {
                    topic,
                    partition,
                    offset: (BigInt(message.offset) + 1n).toString(),
                  },
                ]),
            );
            consumedCount += 1;
            if (consumedCount === 2) resolveConsumed(consumedCount);
          } catch (error) {
            rejectConsumed(
              error instanceof Error ? error : new Error(String(error)),
            );
            throw error;
          }
        },
      });
      await within(joined, 10_000, 'Kafka consumer did not join its group');

      const placement = createPlacementUseCase(prisma);
      const resting = await placement.execute({
        id: randomUUID(),
        market,
        side: OrderSide.SELL,
        type: OrderType.LIMIT,
        price: Price.parse('100'),
        quantity: Quantity.parse('1'),
      });
      orderIds.push(resting.order.id);
      eventIds.push(resting.eventId);
      const incoming = await placement.execute({
        id: randomUUID(),
        market,
        side: OrderSide.BUY,
        type: OrderType.LIMIT,
        price: Price.parse('101'),
        quantity: Quantity.parse('1'),
      });
      orderIds.push(incoming.order.id);
      eventIds.push(incoming.eventId);

      expect(incoming.trades).toHaveLength(1);
      expect(
        await prisma.order.count({ where: { id: { in: orderIds } } }),
      ).toBe(2);
      expect(
        await prisma.trade.count({ where: { buyOrderId: incoming.order.id } }),
      ).toBe(1);
      expect(
        await prisma.outboxEvent.count({ where: { id: { in: eventIds } } }),
      ).toBe(2);

      const publisher = new PublishOutboxBatch(
        new PrismaOutboxPublicationRepository(prisma),
        new KafkaTestProducer(producer),
        kafkaTopic,
        { maxAttempts: 3, baseBackoffMs: 10, maxBackoffMs: 100 },
      );
      const publishResult = await publisher.execute({
        workerId: randomUUID(),
        limit: 10,
        leaseMs: 30_000,
      });
      expect(publishResult.publishedEventIds).toEqual(
        expect.arrayContaining(eventIds),
      );
      expect(
        await within(consumed, 15_000, 'Kafka events were not consumed'),
      ).toBe(2);

      const processed = await prisma.processedEvent.findMany({
        where: { eventId: { in: eventIds } },
      });
      expect(processed).toHaveLength(2);
      expect(processed.every((record) => record.status === 'SUCCEEDED')).toBe(
        true,
      );
      expect(execution.effectCount).toBe(2);
      const committed = await admin.fetchOffsets({
        groupId: kafkaGroup,
        topics: [kafkaTopic],
      });
      expect(
        committed
          .flatMap((topicOffsets) => topicOffsets.partitions)
          .some((partition) => partition.offset === '2'),
      ).toBe(true);
      const publishedRows = await prisma.outboxEvent.findMany({
        where: { id: { in: eventIds } },
      });
      expect(publishedRows.every((row) => row.publishedAt !== null)).toBe(true);
    } finally {
      await consumer.stop().catch(() => undefined);
      await consumer.disconnect().catch(() => undefined);
      await cleanup(prisma, orderIds, eventIds);
    }
  }, 30_000);

  it('recovers after an external effect succeeds but the processed-event write fails', async () => {
    const eventId = randomUUID();
    const orderId = randomUUID();
    const baseRepository = new PrismaProcessedEventRepository(prisma);
    let rejectFirstWrite = true;
    const processedRepository: ProcessedEventRepository = {
      findById: (id) => baseRepository.findById(id),
      recordFailure: (event) => baseRepository.recordFailure(event),
      recordSuccess: async (event) => {
        if (rejectFirstWrite) {
          rejectFirstWrite = false;
          throw new Error('simulated process loss after external success');
        }
        await baseRepository.recordSuccess(event);
      },
    };
    const execution = new IdempotentExecutionClient();
    const processor = new ProcessOrderEventUseCase(
      processedRepository,
      execution,
    );
    const handler = new HandleOrderEventMessage(
      processor,
      processedRepository,
      { publish: async () => undefined },
      `${kafkaTopic}.dlq`,
      { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    );
    let commits = 0;
    const message = makeOrderEventMessage(eventId, orderId);

    try {
      await expect(
        handler.execute(message, async () => {
          commits += 1;
        }),
      ).rejects.toBeInstanceOf(RetryableConsumerError);
      expect(commits).toBe(0);
      expect(execution.effectCount).toBe(1);

      const redelivery = await handler.execute(message, async () => {
        commits += 1;
      });
      expect(redelivery.outcome).toBe('processed');
      expect(commits).toBe(1);
      expect(execution.effectCount).toBe(1);

      const duplicate = await handler.execute(message, async () => {
        commits += 1;
      });
      expect(duplicate.outcome).toBe('duplicate');
      expect(commits).toBe(2);
      expect(execution.calls).toBe(2);
      expect(
        await prisma.processedEvent.findUnique({ where: { eventId } }),
      ).toMatchObject({ status: 'SUCCEEDED' });
    } finally {
      await prisma.processedEvent.deleteMany({ where: { eventId } });
    }
  });

  it('retries a transient external timeout and handles duplicate delivery idempotently', async () => {
    const eventId = randomUUID();
    const orderId = randomUUID();
    const processedRepository = new PrismaProcessedEventRepository(prisma);
    const execution = new IdempotentExecutionClient(true);
    const handler = new HandleOrderEventMessage(
      new ProcessOrderEventUseCase(processedRepository, execution),
      processedRepository,
      { publish: async () => undefined },
      `${kafkaTopic}.dlq`,
      { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1 },
      async () => undefined,
      () => 0,
    );
    const message = makeOrderEventMessage(eventId, orderId);
    let commits = 0;

    try {
      const recovered = await handler.execute(message, async () => {
        commits += 1;
      });
      expect(recovered).toMatchObject({
        outcome: 'processed',
        attempts: 2,
        eventId,
      });
      const duplicate = await handler.execute(message, async () => {
        commits += 1;
      });
      expect(duplicate.outcome).toBe('duplicate');
      expect(commits).toBe(2);
      expect(execution.calls).toBe(2);
      expect(execution.effectCount).toBe(1);
    } finally {
      await prisma.processedEvent.deleteMany({ where: { eventId } });
    }
  });

  it('retries a published event after the publisher acknowledgement window and preserves its event id', async () => {
    const market = createTestMarket();
    const placed = await createPlacementUseCase(prisma).execute({
      id: randomUUID(),
      market,
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: Price.parse('100'),
      quantity: Quantity.parse('1'),
    });
    const baseRepository = new PrismaOutboxPublicationRepository(prisma);
    const messages: EventMessage[] = [];
    let failAcknowledgement = true;
    let now = new Date('2026-01-01T00:00:00.000Z');
    const failingRepository: OutboxPublicationRepository = {
      claimReady: (input) => baseRepository.claimReady(input),
      markPublished: async (input) => {
        if (failAcknowledgement) {
          failAcknowledgement = false;
          throw new Error('simulated crash after Kafka acknowledgement');
        }
        await baseRepository.markPublished(input);
      },
      recordFailure: (input) => baseRepository.recordFailure(input),
    };
    const crashWindowPublisher = new PublishOutboxBatch(
      failingRepository,
      new KafkaTestProducer(producer, messages),
      kafkaTopic,
      { maxAttempts: 3, baseBackoffMs: 1_000, maxBackoffMs: 1_000 },
      () => now,
    );
    try {
      const first = await crashWindowPublisher.execute({
        workerId: randomUUID(),
        limit: 1,
        leaseMs: 30_000,
      });
      expect(first.failed).toBe(1);
      now = new Date(now.getTime() + 1_001);
      const second = await crashWindowPublisher.execute({
        workerId: randomUUID(),
        limit: 1,
        leaseMs: 30_000,
      });
      expect(second.publishedEventIds).toContain(placed.eventId);
      expect(messages.map((message) => message.headers.eventId)).toEqual([
        placed.eventId,
        placed.eventId,
      ]);
      expect(
        await prisma.outboxEvent.findUnique({ where: { id: placed.eventId } }),
      ).toMatchObject({ publishedAt: expect.any(Date) });
    } finally {
      await cleanup(prisma, [placed.order.id], [placed.eventId]);
    }
  }, 30_000);
});

function createPlacementUseCase(prisma: PrismaService): PlaceOrderUseCase {
  return new PlaceOrderUseCase(
    new MatchingEngine(),
    new OrderBookRegistry(),
    new InMemoryMarketLock(),
    new PrismaOrderPlacementUnitOfWork(prisma),
  );
}

function createTestMarket(): MarketSymbol {
  return MarketSymbol.parse(
    `E2E${randomUUID().replaceAll('-', '').slice(0, 7)}-USD`,
  );
}

function makeOrderEventMessage(eventId: string, orderId: string) {
  const market = createTestMarket().value;
  return {
    topic: kafkaTopic,
    partition: 0,
    offset: '0',
    key: market,
    headerEventId: eventId,
    value: JSON.stringify({
      eventId,
      eventType: 'ORDER_ACCEPTED',
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      aggregateId: orderId,
      aggregateType: 'ORDER',
      partitionKey: market,
      data: {
        orderId,
        market,
        side: 'BUY',
        type: 'LIMIT',
        price: '100',
        quantity: '1',
      },
    }),
  };
}

function headerValue(
  value: Buffer | string | (Buffer | string)[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0]?.toString();
  return value?.toString();
}

async function cleanup(
  prisma: PrismaService,
  orderIds: string[],
  eventIds: string[],
): Promise<void> {
  if (orderIds.length) {
    await prisma.trade.deleteMany({
      where: {
        OR: [
          { buyOrderId: { in: orderIds } },
          { sellOrderId: { in: orderIds } },
        ],
      },
    });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (eventIds.length) {
    await prisma.outboxEvent.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.processedEvent.deleteMany({
      where: { eventId: { in: eventIds } },
    });
  }
}

async function within<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class KafkaTestProducer implements EventProducer {
  constructor(
    private readonly producer: Producer,
    private readonly sentMessages: EventMessage[] = [],
  ) {}

  async publish(topic: string, message: EventMessage): Promise<void> {
    await this.producer.send({
      topic,
      acks: -1,
      messages: [
        { key: message.key, value: message.value, headers: message.headers },
      ],
    });
    this.sentMessages.push(message);
  }
}

class IdempotentExecutionClient implements ExternalExecutionClient {
  calls = 0;
  effectCount = 0;
  private readonly results = new Map<string, string>();
  private timeoutOnce: boolean;

  constructor(timeoutOnce = false) {
    this.timeoutOnce = timeoutOnce;
  }

  async execute(idempotencyKey: string, _request: ExternalExecutionRequest) {
    this.calls += 1;
    if (this.timeoutOnce) {
      this.timeoutOnce = false;
      throw new TransientExecutionError('simulated external API timeout');
    }
    const existing = this.results.get(idempotencyKey);
    if (existing) return { externalReference: existing };
    const externalReference = `e2e-${idempotencyKey}`;
    this.results.set(idempotencyKey, externalReference);
    this.effectCount += 1;
    return { externalReference };
  }
}
