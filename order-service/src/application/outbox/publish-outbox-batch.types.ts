export interface PublishOutboxOptions {
  maxAttempts: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
}

export interface PublishOutboxResult {
  claimed: number;
  published: number;
  failed: number;
  publishedEventIds: string[];
  failures: Array<{ eventId: string; error: string }>;
}

export interface PublishOutboxBatchInput {
  workerId: string;
  limit: number;
  leaseMs: number;
}

import type { JsonValue } from '../ports/outbox-event.repository.js';

export interface OrderAcceptedEnvelope {
  eventId: string;
  eventType: 'ORDER_ACCEPTED';
  eventVersion: 1;
  occurredAt: string;
  aggregateId: string;
  aggregateType: 'ORDER';
  partitionKey: string;
  data: { [key: string]: JsonValue };
}
