import type { ProcessedEventRecord } from '../../../application/ports/processed-event.repository.js';
import {
  ProcessedEventStatus as PrismaProcessedEventStatus,
  type ProcessedEvent as PrismaProcessedEvent,
} from '../../../generated/prisma/client.js';

export class ProcessedEventMapper {
  static toCreateInput(
    event: Pick<
      ProcessedEventRecord,
      'eventId' | 'eventType' | 'externalReference'
    >,
  ) {
    return {
      eventId: event.eventId,
      eventType: event.eventType,
      externalReference: event.externalReference,
      status: PrismaProcessedEventStatus.SUCCEEDED,
    };
  }

  static toDomain(record: PrismaProcessedEvent): ProcessedEventRecord {
    return {
      eventId: record.eventId,
      eventType: record.eventType,
      status:
        record.status === PrismaProcessedEventStatus.SUCCEEDED
          ? 'SUCCEEDED'
          : 'FAILED',
      processedAt: record.processedAt,
      externalReference: record.externalReference,
      lastError: record.lastError,
    };
  }
}
