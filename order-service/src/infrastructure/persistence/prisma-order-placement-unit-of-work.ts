import type { OrderPlacementRepositories } from '../../application/ports/order-placement-unit-of-work.js';
import type { OrderPlacementUnitOfWork } from '../../application/ports/order-placement-unit-of-work.js';
import { PrismaService } from '../database/prisma.service.js';
import { PrismaOrderRepository } from './repositories/prisma-order.repository.js';
import { PrismaOutboxEventRepository } from './repositories/prisma-outbox-event.repository.js';
import { PrismaTradeRepository } from './repositories/prisma-trade.repository.js';

/** Constructs transaction-scoped repositories over one interactive transaction. */
export class PrismaOrderPlacementUnitOfWork implements OrderPlacementUnitOfWork {
  constructor(private readonly prisma: PrismaService) {}

  execute<Result>(
    operation: (repositories: OrderPlacementRepositories) => Promise<Result>,
  ): Promise<Result> {
    return this.prisma.$transaction(async (transaction) =>
      operation({
        orders: new PrismaOrderRepository(transaction),
        trades: new PrismaTradeRepository(transaction),
        outboxEvents: new PrismaOutboxEventRepository(transaction),
      }),
    );
  }
}
