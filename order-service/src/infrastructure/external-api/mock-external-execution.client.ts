import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ExternalExecutionClient,
  ExternalExecutionRequest,
  ExternalExecutionResult,
} from '../../application/ports/external-execution.client.js';
import {
  PermanentExecutionError,
  TransientExecutionError,
} from '../../application/consumer/consumer-errors.js';
import { CONFIG_KEYS } from '../../configs/configuration.constants.js';

@Injectable()
export class MockExternalExecutionClient implements ExternalExecutionClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>(CONFIG_KEYS.MOCK_API_BASE_URL);
    this.timeoutMs = Number(config.getOrThrow(CONFIG_KEYS.MOCK_API_TIMEOUT_MS));
  }

  async execute(
    idempotencyKey: string,
    request: ExternalExecutionRequest,
  ): Promise<ExternalExecutionResult> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/mock/v1/executions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new TransientExecutionError(
        'Mock API request failed or timed out',
        {
          cause: error,
        },
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const message = `Mock API returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 500)}` : ''}`;
      if (
        response.status >= 500 ||
        response.status === 408 ||
        response.status === 429
      ) {
        throw new TransientExecutionError(message);
      }
      throw new PermanentExecutionError(message);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new TransientExecutionError('Mock API returned invalid JSON', {
        cause: error,
      });
    }
    if (
      !body ||
      typeof body !== 'object' ||
      !('externalReference' in body) ||
      typeof body.externalReference !== 'string' ||
      !body.externalReference
    ) {
      throw new PermanentExecutionError(
        'Mock API response is missing externalReference',
      );
    }
    return { externalReference: body.externalReference };
  }
}
