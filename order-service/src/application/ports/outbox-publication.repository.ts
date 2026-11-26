import type { JsonValue } from './outbox-event.repository.js';

export interface ClaimedOutboxEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  eventVersion: number;
  payload: JsonValue;
  occurredAt: Date;
  attempts: number;
}

export interface OutboxPublicationRepository {
  claimReady(input: {
    workerId: string;
    limit: number;
    maxAttempts: number;
    now: Date;
    leaseExpiresBefore: Date;
  }): Promise<ClaimedOutboxEvent[]>;
  markPublished(input: {
    eventId: string;
    workerId: string;
    publishedAt: Date;
  }): Promise<void>;
  recordFailure(input: {
    eventId: string;
    workerId: string;
    error: string;
    nextAttemptAt: Date | null;
  }): Promise<void>;
}
