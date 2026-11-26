import type { NewOutboxEvent } from '../../../application/ports/outbox-event.repository.js';
import { Prisma } from '../../../generated/prisma/client.js';

export class OutboxEventMapper {
  static toCreateInput(
    event: NewOutboxEvent,
  ): Prisma.OutboxEventUncheckedCreateInput {
    return {
      id: event.id,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      eventType: event.eventType,
      eventVersion: event.eventVersion,
      payload: event.payload as Prisma.InputJsonObject,
      occurredAt: event.occurredAt,
    };
  }
}
