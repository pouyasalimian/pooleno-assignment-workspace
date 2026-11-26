import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { MockFailureMode } from './mock-api.environment.js';
import type { MockExecutionDto } from './mock-execution.dto.js';

export interface MockExecutionResult {
  result: {
    idempotencyKey: string;
    externalReference: string;
    status: 'COMPLETED';
    processedAt: string;
  };
  replayed: boolean;
}

interface StoredResult {
  fingerprint: string;
  result: MockExecutionResult['result'];
}

export class MockExecutionService {
  private readonly results = new Map<string, StoredResult>();
  private readonly fingerprints = new Map<string, string>();
  private readonly attempts = new Map<string, number>();

  constructor(
    private readonly failureMode: MockFailureMode = 'none',
    private readonly transientFailures = 1,
    private readonly now: () => Date = () => new Date(),
  ) {}

  execute(
    idempotencyKey: string | undefined,
    request: MockExecutionDto,
  ): MockExecutionResult {
    const key = idempotencyKey?.trim();
    if (!key || key.length > 128 || /[\r\n]/.test(key)) {
      throw new BadRequestException(
        'Idempotency-Key header is required and must be at most 128 characters',
      );
    }

    const fingerprint = fingerprintRequest(request);
    const knownFingerprint = this.fingerprints.get(key);
    if (knownFingerprint && knownFingerprint !== fingerprint) {
      throw new ConflictException(
        'Idempotency-Key was already used with a different request',
      );
    }
    this.fingerprints.set(key, fingerprint);

    const previous = this.results.get(key);
    if (previous) return { result: previous.result, replayed: true };

    const attempt = (this.attempts.get(key) ?? 0) + 1;
    this.attempts.set(key, attempt);
    if (this.failureMode === 'permanent') {
      throw new UnprocessableEntityException(
        'Configured permanent mock failure',
      );
    }
    if (this.failureMode === 'transient' && attempt <= this.transientFailures) {
      throw new ServiceUnavailableException(
        'Configured transient mock failure',
      );
    }

    const result = {
      idempotencyKey: key,
      externalReference: `mock_${createHash('sha256').update(key).digest('hex').slice(0, 24)}`,
      status: 'COMPLETED' as const,
      processedAt: this.now().toISOString(),
    };
    this.results.set(key, { fingerprint, result });
    return { result, replayed: false };
  }
}

function fingerprintRequest(request: MockExecutionDto): string {
  const canonical = JSON.stringify({
    orderId: request.orderId,
    market: request.market,
    side: request.side,
    type: request.type,
    price: request.price,
    quantity: request.quantity,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
