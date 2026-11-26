import type {
  NewOutboxEvent,
  OutboxEventRepository,
} from '../../../application/ports/outbox-event.repository.js';
import { OutboxEventMapper } from '../mappers/outbox-event.mapper.js';
import type { PrismaPersistenceClient } from '../prisma-persistence-client.js';

export class PrismaOutboxEventRepository implements OutboxEventRepository {
  constructor(private readonly prisma: PrismaPersistenceClient) {}

  async create(event: NewOutboxEvent): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: OutboxEventMapper.toCreateInput(event),
    });
  }
}
