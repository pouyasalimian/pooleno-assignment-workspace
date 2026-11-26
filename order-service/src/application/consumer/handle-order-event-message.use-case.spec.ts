import { describe, expect, it } from 'vitest';
import type { EventProducer } from '../ports/event-producer.js';
import type { ProcessedEventRecord } from '../ports/processed-event.repository.js';
import type { ExternalExecutionRequest } from '../ports/external-execution.client.js';
import {
  PermanentExecutionError,
  RetryableConsumerError,
  TransientExecutionError,
} from './consumer-errors.js';
import { HandleOrderEventMessage } from './handle-order-event-message.use-case.js';
import { ProcessOrderEventUseCase } from './process-order-event.use-case.js';

const eventId = 'aebbc7d2-5e55-4d89-87e5-f08e6c3e8d99';
const orderId = '73a92ac3-9d1c-456b-85bb-39f1e4da67f9';
const rawEvent = JSON.stringify({
  eventId,
  eventType: 'ORDER_ACCEPTED',
  eventVersion: 1,
  occurredAt: '2026-01-01T00:00:00.000Z',
  aggregateId: orderId,
  aggregateType: 'ORDER',
  partitionKey: 'BTC-USD',
  data: {
    orderId,
    market: 'BTC-USD',
    side: 'BUY',
    type: 'LIMIT',
    price: '100',
    quantity: '1',
  },
});
const message = {
  topic: 'orders',
  partition: 2,
  offset: '7',
  key: 'BTC-USD',
  value: rawEvent,
  headerEventId: eventId,
};

function processor(options?: {
  external?: (
    key: string,
    request: ExternalExecutionRequest,
  ) => Promise<{ externalReference: string }>;
  existing?: ProcessedEventRecord | null;
  recordSuccess?: () => Promise<void>;
}) {
  const calls: string[] = [];
  const repo = {
    findById: async () => options?.existing ?? null,
    recordSuccess: async () => {
      calls.push('record-success');
      await options?.recordSuccess?.();
    },
    recordFailure: async () => {
      calls.push('record-failure');
    },
  };
  const useCase = new ProcessOrderEventUseCase(repo, {
    execute: async (key, request) => {
      calls.push(`external:${key}`);
      return (
        options?.external?.(key, request) ??
        Promise.resolve({ externalReference: 'mock-ref' })
      );
    },
  });
  return { useCase, calls, repo };
}

function handler(
  useCase: ProcessOrderEventUseCase,
  repo: ReturnType<typeof processor>['repo'],
  options: {
    producer?: EventProducer;
    maxAttempts?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
) {
  return new HandleOrderEventMessage(
    useCase,
    repo,
    options.producer ?? { publish: async () => undefined },
    'orders.dlq',
    {
      maxAttempts: options.maxAttempts ?? 3,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
    },
    options.sleep ?? (async () => undefined),
    () => 0.5,
  );
}

describe('HandleOrderEventMessage', () => {
  it('commits only after the success record is durable', async () => {
    const { useCase, repo, calls } = processor();
    const consumer = handler(useCase, repo);
    await consumer.execute(message, async () => {
      calls.push('commit');
    });
    expect(calls).toEqual([`external:${eventId}`, 'record-success', 'commit']);
  });

  it('publishes permanent failures to DLQ before recording failure and committing', async () => {
    const { useCase, repo, calls } = processor({
      external: async () => {
        throw new PermanentExecutionError('bad order');
      },
    });
    const producer: EventProducer = {
      publish: async (topic, outgoing) => {
        calls.push(`publish:${topic}`);
        const body = JSON.parse(outgoing.value);
        expect(body.eventId).toBe(eventId);
        expect(outgoing.key).toBe(eventId);
      },
    };
    const consumer = handler(useCase, repo, { producer });
    await consumer.execute(message, async () => {
      calls.push('commit');
    });
    expect(calls).toEqual([
      `external:${eventId}`,
      'publish:orders.dlq',
      'record-failure',
      'commit',
    ]);
  });

  it('retries transient errors with bounded jitter and leaves the offset uncommitted when exhausted', async () => {
    const { useCase, repo } = processor({
      external: async () => {
        throw new TransientExecutionError('offline');
      },
    });
    const sleeps: number[] = [];
    const consumer = handler(useCase, repo, {
      maxAttempts: 3,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    let committed = false;
    const failure = await consumer
      .execute(message, async () => {
        committed = true;
      })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RetryableConsumerError);
    expect((failure as RetryableConsumerError).retriable).toBe(true);
    expect(sleeps).toEqual([110, 220]);
    expect(committed).toBe(false);
  });

  it('reuses the same idempotency key if external success precedes a database failure', async () => {
    const effects = new Map<string, string>();
    let externalCalls = 0;
    let writes = 0;
    const { useCase, repo } = processor({
      external: async (key) => {
        externalCalls += 1;
        const reference = effects.get(key) ?? `ref-${key}`;
        effects.set(key, reference);
        return { externalReference: reference };
      },
      recordSuccess: async () => {
        writes += 1;
        if (writes === 1) throw new Error('database temporarily unavailable');
      },
    });
    const consumer = handler(useCase, repo, { maxAttempts: 2 });
    let committed = false;
    await consumer.execute(message, async () => {
      committed = true;
    });
    expect(externalCalls).toBe(2);
    expect(effects.size).toBe(1);
    expect(committed).toBe(true);
  });

  it('commits duplicate events without repeating the external effect', async () => {
    const { useCase, repo, calls } = processor({
      existing: {
        eventId,
        eventType: 'ORDER_ACCEPTED',
        status: 'SUCCEEDED',
        processedAt: new Date(),
        externalReference: 'existing',
        lastError: null,
      },
    });
    await handler(useCase, repo).execute(message, async () => {
      calls.push('commit');
    });
    expect(calls).toEqual(['commit']);
  });
});
