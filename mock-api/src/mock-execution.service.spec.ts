import { describe, expect, it } from 'vitest';
import {
  ConflictException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { MockExecutionDto } from './mock-execution.dto.js';
import { MockExecutionService } from './mock-execution.service.js';

const request: MockExecutionDto = {
  orderId: 'aebbc7d2-5e55-4d89-87e5-f08e6c3e8d99',
  market: 'BTC-USD',
  side: 'BUY',
  type: 'LIMIT',
  price: '100.25',
  quantity: '2',
};
const fixedNow = new Date('2026-01-01T00:00:00.000Z');

describe('MockExecutionService', () => {
  it('returns a deterministic result and does not repeat the effect for duplicate keys', () => {
    const service = new MockExecutionService('none', 1, () => fixedNow);
    const first = service.execute('event-key-1', request);
    const duplicate = service.execute('event-key-1', request);

    expect(first.replayed).toBe(false);
    expect(duplicate.replayed).toBe(true);
    expect(duplicate.result).toEqual(first.result);
    expect(first.result).toMatchObject({
      idempotencyKey: 'event-key-1',
      status: 'COMPLETED',
      processedAt: fixedNow.toISOString(),
    });
    expect(first.result.externalReference).toMatch(/^mock_[a-f0-9]{24}$/);
  });

  it('rejects reuse of a key for a different request', () => {
    const service = new MockExecutionService('none', 1, () => fixedNow);
    service.execute('event-key-1', request);

    const changedRequest: MockExecutionDto = {
      orderId: request.orderId,
      market: request.market,
      side: request.side,
      type: request.type,
      price: request.price,
      quantity: '3',
    };
    expect(() => service.execute('event-key-1', changedRequest)).toThrow(
      ConflictException,
    );
  });

  it('returns configured transient failures before succeeding with the same key', () => {
    const service = new MockExecutionService('transient', 1, () => fixedNow);

    expect(() => service.execute('event-key-2', request)).toThrow(
      ServiceUnavailableException,
    );
    const success = service.execute('event-key-2', request);
    expect(success.replayed).toBe(false);
    expect(service.execute('event-key-2', request).result).toEqual(
      success.result,
    );
  });

  it('returns a configurable permanent failure without storing a success', () => {
    const service = new MockExecutionService('permanent', 0, () => fixedNow);

    expect(() => service.execute('event-key-3', request)).toThrow(
      UnprocessableEntityException,
    );
    expect(() => service.execute('event-key-3', request)).toThrow(
      UnprocessableEntityException,
    );
  });

  it('requires a nonempty idempotency key', () => {
    const service = new MockExecutionService();
    expect(() => service.execute(undefined, request)).toThrow(
      'Idempotency-Key',
    );
    expect(() => service.execute('  ', request)).toThrow('Idempotency-Key');
  });
});
