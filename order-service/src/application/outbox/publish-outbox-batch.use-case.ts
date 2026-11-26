import type { EventProducer } from '../ports/event-producer.js';
import type {
  ClaimedOutboxEvent,
  OutboxPublicationRepository,
} from '../ports/outbox-publication.repository.js';
import type { JsonValue } from '../ports/outbox-event.repository.js';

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

interface OrderAcceptedEnvelope {
  eventId: string;
  eventType: 'ORDER_ACCEPTED';
  eventVersion: 1;
  occurredAt: string;
  aggregateId: string;
  aggregateType: 'ORDER';
  partitionKey: string;
  data: { [key: string]: JsonValue };
}

export class PublishOutboxBatch {
  constructor(
    private readonly outbox: OutboxPublicationRepository,
    private readonly producer: EventProducer,
    private readonly topic: string,
    private readonly options: PublishOutboxOptions,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: {
    workerId: string;
    limit: number;
    leaseMs: number;
  }): Promise<PublishOutboxResult> {
    const claimedAt = this.now();
    const events = await this.outbox.claimReady({
      ...input,
      maxAttempts: this.options.maxAttempts,
      now: claimedAt,
      leaseExpiresBefore: new Date(claimedAt.getTime() - input.leaseMs),
    });
    let published = 0;
    let failed = 0;
    const publishedEventIds: string[] = [];
    const failures: Array<{ eventId: string; error: string }> = [];

    for (const event of events) {
      try {
        const envelope = parseEnvelope(event);
        await this.producer.publish(this.topic, {
          key: envelope.partitionKey,
          value: JSON.stringify(envelope),
          headers: {
            eventId: envelope.eventId,
            eventType: envelope.eventType,
            eventVersion: String(envelope.eventVersion),
          },
        });

        await this.outbox.markPublished({
          eventId: event.id,
          workerId: input.workerId,
          publishedAt: this.now(),
        });

        published += 1;
        publishedEventIds.push(event.id);
      } catch (error) {
        const message = errorMessage(error);
        const nextAttemptAt =
          event.attempts >= this.options.maxAttempts
            ? null
            : new Date(this.now().getTime() + this.backoffMs(event.attempts));
        await this.outbox.recordFailure({
          eventId: event.id,
          workerId: input.workerId,
          error: message,
          nextAttemptAt,
        });
        failed += 1;
        failures.push({ eventId: event.id, error: message });
      }
    }

    return {
      claimed: events.length,
      published,
      failed,
      publishedEventIds,
      failures,
    };
  }

  private backoffMs(attempt: number): number {
    const exponent = Math.min(Math.max(attempt - 1, 0), 30);
    return Math.min(
      this.options.maxBackoffMs,
      this.options.baseBackoffMs * 2 ** exponent,
    );
  }
}

function parseEnvelope(event: ClaimedOutboxEvent): OrderAcceptedEnvelope {
  const payload = event.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Outbox payload must be an event envelope object');
  }
  const value = payload as Record<string, JsonValue>;
  if (
    value.eventId !== event.id ||
    value.eventType !== 'ORDER_ACCEPTED' ||
    value.eventType !== event.eventType ||
    value.eventVersion !== 1 ||
    value.eventVersion !== event.eventVersion ||
    value.aggregateId !== event.aggregateId ||
    value.aggregateType !== 'ORDER' ||
    value.aggregateType !== event.aggregateType ||
    typeof value.occurredAt !== 'string' ||
    !Number.isFinite(Date.parse(value.occurredAt)) ||
    typeof value.partitionKey !== 'string' ||
    !value.partitionKey ||
    !value.data ||
    typeof value.data !== 'object' ||
    Array.isArray(value.data)
  ) {
    throw new Error(
      'Outbox payload does not match the ORDER_ACCEPTED v1 contract',
    );
  }
  return value as unknown as OrderAcceptedEnvelope;
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 4000);
}
