import { Module } from '@nestjs/common';
import { OrderBookRegistry } from '../../application/orders/order-book-registry.js';
import { PlaceOrderUseCase } from '../../application/orders/place-order.use-case.js';
import { RebuildOrderBooksService } from '../../application/orders/rebuild-order-books.service.js';
import {
  MARKET_LOCK,
  ORDER_PLACEMENT_UNIT_OF_WORK,
  ORDER_REPOSITORY,
  OUTBOX_PUBLICATION_REPOSITORY,
  OUTBOX_EVENT_REPOSITORY,
  TRADE_REPOSITORY,
} from '../../application/ports/persistence.tokens.js';
import { MatchingEngine } from '../../domain/matching/matching-engine.js';
import { PrismaService } from '../database/prisma.service.js';
import { InfrastructureModule } from '../infrastructure.module.js';
import { InMemoryMarketLock } from './in-memory-market-lock.js';
import { OrderBookRebuildBootstrap } from './order-book-rebuild.bootstrap.js';
import { PrismaOrderPlacementUnitOfWork } from './prisma-order-placement-unit-of-work.js';
import { PrismaOrderRepository } from './repositories/prisma-order.repository.js';
import { PrismaOutboxEventRepository } from './repositories/prisma-outbox-event.repository.js';
import { PrismaProcessedEventRepository } from './repositories/prisma-processed-event.repository.js';
import { PrismaTradeRepository } from './repositories/prisma-trade.repository.js';
import { PrismaOutboxPublicationRepository } from './repositories/prisma-outbox-publication.repository.js';
import { EVENT_PRODUCER } from '../../application/ports/persistence.tokens.js';
import { KafkaEventProducer } from '../kafka/kafka-event.producer.js';
import { PublishOutboxBatch } from '../../application/outbox/publish-outbox-batch.use-case.js';
import { OutboxPublisherWorker } from '../outbox/outbox-publisher.worker.js';
import { ConfigService } from '@nestjs/config';

@Module({
  imports: [InfrastructureModule],
  providers: [
    OrderBookRegistry,
    MatchingEngine,
    InMemoryMarketLock,
    { provide: MARKET_LOCK, useExisting: InMemoryMarketLock },
    KafkaEventProducer,
    { provide: EVENT_PRODUCER, useExisting: KafkaEventProducer },
    {
      provide: OUTBOX_PUBLICATION_REPOSITORY,
      useFactory: (prisma: PrismaService) =>
        new PrismaOutboxPublicationRepository(prisma),
      inject: [PrismaService],
    },
    {
      provide: PublishOutboxBatch,
      useFactory: (
        outbox: PrismaOutboxPublicationRepository,
        producer: KafkaEventProducer,
        config: ConfigService,
      ) =>
        new PublishOutboxBatch(
          outbox,
          producer,
          config.getOrThrow('KAFKA_ORDER_EVENTS_TOPIC'),
          {
            maxAttempts: Number(config.getOrThrow('OUTBOX_MAX_ATTEMPTS')),
            baseBackoffMs: Number(config.getOrThrow('OUTBOX_BASE_BACKOFF_MS')),
            maxBackoffMs: Number(config.getOrThrow('OUTBOX_MAX_BACKOFF_MS')),
          },
        ),
      inject: [OUTBOX_PUBLICATION_REPOSITORY, EVENT_PRODUCER, ConfigService],
    },
    {
      provide: OutboxPublisherWorker,
      useFactory: (publisher: PublishOutboxBatch, config: ConfigService) =>
        new OutboxPublisherWorker(publisher, config),
      inject: [PublishOutboxBatch, ConfigService],
    },
    {
      provide: ORDER_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaOrderRepository(prisma),
      inject: [PrismaService],
    },
    {
      provide: TRADE_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaTradeRepository(prisma),
      inject: [PrismaService],
    },
    {
      provide: OUTBOX_EVENT_REPOSITORY,
      useFactory: (prisma: PrismaService) =>
        new PrismaOutboxEventRepository(prisma),
      inject: [PrismaService],
    },
    {
      provide: ORDER_PLACEMENT_UNIT_OF_WORK,
      useFactory: (prisma: PrismaService) =>
        new PrismaOrderPlacementUnitOfWork(prisma),
      inject: [PrismaService],
    },
    {
      provide: PlaceOrderUseCase,
      useFactory: (
        matching: MatchingEngine,
        books: OrderBookRegistry,
        lock: InMemoryMarketLock,
        unitOfWork: PrismaOrderPlacementUnitOfWork,
      ) => new PlaceOrderUseCase(matching, books, lock, unitOfWork),
      inject: [
        MatchingEngine,
        OrderBookRegistry,
        InMemoryMarketLock,
        ORDER_PLACEMENT_UNIT_OF_WORK,
      ],
    },
    {
      provide: RebuildOrderBooksService,
      useFactory: (orders: PrismaOrderRepository, books: OrderBookRegistry) =>
        new RebuildOrderBooksService(orders, books),
      inject: [ORDER_REPOSITORY, OrderBookRegistry],
    },
    {
      provide: OrderBookRebuildBootstrap,
      useFactory: (rebuild: RebuildOrderBooksService) =>
        new OrderBookRebuildBootstrap(rebuild),
      inject: [RebuildOrderBooksService],
    },
    {
      provide: PrismaProcessedEventRepository,
      useFactory: (prisma: PrismaService) =>
        new PrismaProcessedEventRepository(prisma),
      inject: [PrismaService],
    },
  ],
  exports: [OrderBookRegistry, PlaceOrderUseCase],
})
export class PersistenceModule {}
