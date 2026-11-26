import type { OrderRepository } from './order.repository.js';
import type { OutboxEventRepository } from './outbox-event.repository.js';
import type { TradeRepository } from './trade.repository.js';

export interface OrderPlacementRepositories {
  orders: OrderRepository;
  trades: TradeRepository;
  outboxEvents: OutboxEventRepository;
}

export interface OrderPlacementUnitOfWork {
  execute<Result>(
    operation: (repositories: OrderPlacementRepositories) => Promise<Result>,
  ): Promise<Result>;
}
