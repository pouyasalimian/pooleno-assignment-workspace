import { describe, expect, it } from 'vitest';
import type { ProcessedEventRecord } from '../ports/processed-event.repository.js';
import type { ExternalExecutionRequest } from '../ports/external-execution.client.js';
import {
  PermanentExecutionError,
  PermanentOrderEventError,
  TransientExecutionError,
} from './consumer-errors.js';
import { ProcessOrderEventUseCase } from './process-order-event.use-case.js';

const eventId = 'aebbc7d2-5e55-4d89-87e5-f08e6c3e8d99';
const orderId = '73a92ac3-9d1c-456b-85bb-39f1e4da67f9';
const eventBody = JSON.stringify({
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
    price: '100.25',
    quantity: '2',
  },
});

function harness(options?: {
  existing?: ProcessedEventRecord | null;
  execute?: (
    key: string,
    request: ExternalExecutionRequest,
  ) => Promise<{ externalReference: string }>;
  recordSuccess?: () => Promise<void>;
}) {
  const calls: string[] = [];
  const useCase = new ProcessOrderEventUseCase(
    {
      findById: async () => options?.existing ?? null,
      recordSuccess: async () => {
        calls.push('record-success');
        await options?.recordSuccess?.();
      },
      recordFailure: async () => {
        calls.push('record-failure');
      },
    },
    {
      execute: async (key, request) => {
        calls.push(`external:${key}`);
        return (
          options?.execute?.(key, request) ??
          Promise.resolve({ externalReference: 'mock-ref' })
        );
      },
    },
  );
  return { useCase, calls };
}

describe('ProcessOrderEventUseCase', () => {
  it('validates the event, calls the mock with its event ID, then records success', async () => {
    const { useCase, calls } = harness();
    await expect(useCase.execute(eventBody, eventId)).resolves.toMatchObject({
      eventId,
      status: 'SUCCEEDED',
      duplicate: false,
    });
    expect(calls).toEqual([`external:${eventId}`, 'record-success']);
  });

  it('skips external effects for a previously processed event', async () => {
    const { useCase, calls } = harness({
      existing: {
        eventId,
        eventType: 'ORDER_ACCEPTED',
        status: 'SUCCEEDED',
        processedAt: new Date(),
        externalReference: 'already-done',
        lastError: null,
      },
    });
    await expect(useCase.execute(eventBody, eventId)).resolves.toMatchObject({
      status: 'SUCCEEDED',
      duplicate: true,
    });
    expect(calls).toEqual([]);
  });

  it('treats malformed or unsupported event contracts as permanent', async () => {
    const { useCase, calls } = harness();
    await expect(useCase.execute('{bad-json}')).rejects.toBeInstanceOf(
      PermanentOrderEventError,
    );
    await expect(
      useCase.execute(eventBody, 'different-event-id'),
    ).rejects.toBeInstanceOf(PermanentOrderEventError);
    expect(calls).toEqual([]);
  });

  it('converts permanent external responses to terminal event failures but propagates transient errors', async () => {
    const permanent = harness({
      execute: async () => {
        throw new PermanentExecutionError('rejected');
      },
    });
    await expect(permanent.useCase.execute(eventBody)).rejects.toMatchObject({
      name: 'PermanentOrderEventError',
      eventId,
      eventType: 'ORDER_ACCEPTED',
    });

    const transient = harness({
      execute: async () => {
        throw new TransientExecutionError('offline');
      },
    });
    await expect(transient.useCase.execute(eventBody)).rejects.toThrow(
      'offline',
    );
  });
});
