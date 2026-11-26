import type {
  ProcessedEventRecord,
  ProcessedEventRepository,
} from '../../../application/ports/processed-event.repository.js';
import { ProcessedEventMapper } from '../mappers/processed-event.mapper.js';
import type { PrismaPersistenceClient } from '../prisma-persistence-client.js';

export class PrismaProcessedEventRepository implements ProcessedEventRepository {
  constructor(private readonly prisma: PrismaPersistenceClient) {}

  async findById(eventId: string): Promise<ProcessedEventRecord | null> {
    const record = await this.prisma.processedEvent.findUnique({
      where: { eventId },
    });
    return record ? ProcessedEventMapper.toDomain(record) : null;
  }

  async recordSuccess(
    event: Pick<
      ProcessedEventRecord,
      'eventId' | 'eventType' | 'externalReference'
    >,
  ): Promise<void> {
    await this.prisma.processedEvent.create({
      data: ProcessedEventMapper.toCreateInput(event),
    });
  }

  async recordFailure(event: {
    eventId: string;
    eventType: string;
    lastError: string;
  }): Promise<void> {
    await this.prisma.processedEvent.createMany({
      data: [
        {
          eventId: event.eventId,
          eventType: event.eventType,
          status: 'FAILED',
          lastError: event.lastError.slice(0, 4_000),
        },
      ],
      skipDuplicates: true,
    });
  }
}
