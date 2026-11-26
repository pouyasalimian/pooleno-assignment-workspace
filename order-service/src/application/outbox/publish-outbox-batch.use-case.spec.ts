import { describe, expect, it } from 'vitest';
import type { ClaimedOutboxEvent } from '../ports/outbox-publication.repository.js';
import type { EventMessage } from '../ports/event-producer.js';
import { PublishOutboxBatch } from './publish-outbox-batch.use-case.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const id = '00000000-0000-4000-8000-000000000001';

function event(attempts = 1): ClaimedOutboxEvent {
  return {
    id,
    aggregateType: 'ORDER',
    aggregateId: '00000000-0000-4000-8000-000000000002',
    eventType: 'ORDER_ACCEPTED',
    eventVersion: 1,
    occurredAt: now,
    attempts,
    payload: {
      eventId: id,
      eventType: 'ORDER_ACCEPTED',
      eventVersion: 1,
      occurredAt: now.toISOString(),
      aggregateId: '00000000-0000-4000-8000-000000000002',
      aggregateType: 'ORDER',
      partitionKey: 'BTC-USD',
      data: { orderId: 'order-id' },
    },
  };
}

function harness(options?: {
  publish?: (message: EventMessage) => Promise<void>;
  markPublished?: () => Promise<void>;
  claimed?: ClaimedOutboxEvent[];
  maxAttempts?: number;
}) {
  const calls: string[] = [];
  const messages: EventMessage[] = [];
  const failures: Array<{ error: string; nextAttemptAt: Date | null }> = [];
  const claims: unknown[] = [];
  const useCase = new PublishOutboxBatch(
    {
      claimReady: async (input) => {
        claims.push(input);
        return options?.claimed ?? [event()];
      },
      markPublished: async () => {
        calls.push('ack-db');
        await options?.markPublished?.();
      },
      recordFailure: async (input) => {
        calls.push('failure-db');
        failures.push(input);
      },
    },
    {
      publish: async (_topic, message) => {
        calls.push('kafka');
        messages.push(message);
        await options?.publish?.(message);
      },
    },
    'pooleno.order-events',
    {
      maxAttempts: options?.maxAttempts ?? 3,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
    },
    () => now,
  );
  return { useCase, calls, messages, failures, claims };
}

describe('PublishOutboxBatch', () => {
  it('publishes with stable event ID and market key, then marks published', async () => {
    const { useCase, calls, messages, claims } = harness();
    const result = await useCase.execute({
      workerId: 'worker-1',
      limit: 10,
      leaseMs: 5_000,
    });

    expect(result).toEqual({
      claimed: 1,
      published: 1,
      failed: 0,
      publishedEventIds: [id],
      failures: [],
    });
    expect(calls).toEqual(['kafka', 'ack-db']);
    expect(messages[0]).toMatchObject({
      key: 'BTC-USD',
      headers: { eventId: id },
    });
    expect(JSON.parse(messages[0]!.value).eventId).toBe(id);
    expect(claims[0]).toMatchObject({
      workerId: 'worker-1',
      limit: 10,
      now,
      leaseExpiresBefore: new Date(now.getTime() - 5_000),
    });
  });

  it('records bounded retry time when Kafka publication fails', async () => {
    const { useCase, calls, failures } = harness({
      publish: async () => {
        throw new Error('broker unavailable');
      },
    });
    const result = await useCase.execute({
      workerId: 'worker-1',
      limit: 10,
      leaseMs: 5_000,
    });

    expect(result).toEqual({
      claimed: 1,
      published: 0,
      failed: 1,
      publishedEventIds: [],
      failures: [{ eventId: id, error: 'broker unavailable' }],
    });
    expect(calls).toEqual(['kafka', 'failure-db']);
    expect(failures).toMatchObject([
      {
        error: 'broker unavailable',
        nextAttemptAt: new Date(now.getTime() + 1_000),
      },
    ]);
  });

  it('keeps the event ID stable if Kafka acknowledges but the DB acknowledgement fails', async () => {
    const { useCase, messages, failures } = harness({
      markPublished: async () => {
        throw new Error('database unavailable');
      },
    });
    await useCase.execute({ workerId: 'worker-1', limit: 10, leaseMs: 5_000 });

    expect(messages).toHaveLength(1);
    expect(JSON.parse(messages[0]!.value).eventId).toBe(id);
    expect(failures[0]).toMatchObject({
      error: 'database unavailable',
      nextAttemptAt: new Date(now.getTime() + 1_000),
    });
  });

  it('parks an event after its final configured attempt', async () => {
    const { useCase, failures } = harness({
      claimed: [event(3)],
      maxAttempts: 3,
      publish: async () => {
        throw new Error('permanent broker error');
      },
    });
    await useCase.execute({ workerId: 'worker-1', limit: 10, leaseMs: 5_000 });
    expect(failures[0]?.nextAttemptAt).toBeNull();
  });
});
