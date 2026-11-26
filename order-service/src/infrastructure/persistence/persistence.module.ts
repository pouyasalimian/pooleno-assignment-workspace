import { Module } from '@nestjs/common';
import { OrderBookRegistry } from '../../application/orders/order-book-registry.js';
import { PlaceOrderUseCase } from '../../application/orders/place-order.use-case.js';
import { RebuildOrderBooksService } from '../../application/orders/rebuild-order-books.service.js';
import {
  MARKET_LOCK,
  ORDER_PLACEMENT_UNIT_OF_WORK,
  ORDER_REPOSITORY,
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
import { OrderBookReadiness } from '../../application/readiness/order-book-readiness.js';

@Module({
  imports: [InfrastructureModule],
  providers: [
    OrderBookRegistry,
    OrderBookReadiness,
    MatchingEngine,
    InMemoryMarketLock,
    { provide: MARKET_LOCK, useExisting: InMemoryMarketLock },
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
      useFactory: (
        rebuild: RebuildOrderBooksService,
        readiness: OrderBookReadiness,
      ) => new OrderBookRebuildBootstrap(rebuild, readiness),
      inject: [RebuildOrderBooksService, OrderBookReadiness],
    },
    {
      provide: PrismaProcessedEventRepository,
      useFactory: (prisma: PrismaService) =>
        new PrismaProcessedEventRepository(prisma),
      inject: [PrismaService],
    },
  ],
  exports: [
    OrderBookRegistry,
    OrderBookReadiness,
    PlaceOrderUseCase,
    ORDER_REPOSITORY,
    TRADE_REPOSITORY,
    PrismaProcessedEventRepository,
  ],
})
export class PersistenceModule {}
