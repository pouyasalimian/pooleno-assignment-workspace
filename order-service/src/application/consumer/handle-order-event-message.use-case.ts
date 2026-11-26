import type { EventProducer } from '../ports/event-producer.js';
import type { ProcessedEventRepository } from '../ports/processed-event.repository.js';
import { ProcessOrderEventUseCase } from './process-order-event.use-case.js';
import {
  PermanentOrderEventError,
  RetryableConsumerError,
} from './consumer-errors.js';

export interface KafkaOrderMessage {
  topic: string;
  partition: number;
  offset: string;
  key: string | null;
  value: string | null;
  headerEventId?: string;
}

export interface ConsumerRetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export class HandleOrderEventMessage {
  constructor(
    private readonly processOrderEvent: ProcessOrderEventUseCase,
    private readonly processedEvents: ProcessedEventRepository,
    private readonly producer: EventProducer,
    private readonly dlqTopic: string,
    private readonly retry: ConsumerRetryOptions,
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
    private readonly random: () => number = Math.random,
  ) {}

  async execute(
    message: KafkaOrderMessage,
    commitOffset: () => Promise<void>,
  ): Promise<{
    outcome: 'processed' | 'duplicate' | 'dead-lettered';
    attempts: number;
    eventId?: string;
  }> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.retry.maxAttempts; attempt += 1) {
      try {
        const result = await this.processOrderEvent.execute(
          message.value ?? '',
          message.headerEventId,
        );
        await commitOffset();
        return {
          outcome: result.duplicate ? 'duplicate' : 'processed',
          attempts: attempt,
          eventId: result.eventId,
        };
      } catch (error) {
        if (error instanceof PermanentOrderEventError) {
          try {
            await this.routeToDeadLetter(message, error);
            await commitOffset();
            return {
              outcome: 'dead-lettered',
              attempts: attempt,
              eventId: error.eventId,
            };
          } catch (routingError) {
            lastError = routingError;
          }
        } else {
          lastError = error;
        }

        if (attempt < this.retry.maxAttempts) {
          await this.sleep(this.delayForAttempt(attempt));
        }
      }
    }

    throw new RetryableConsumerError(
      `Could not durably process ${message.topic}[${message.partition}]@${message.offset}: ${errorMessage(lastError)}`,
      this.retry.maxAttempts,
    );
  }

  private async routeToDeadLetter(
    message: KafkaOrderMessage,
    error: PermanentOrderEventError,
  ): Promise<void> {
    const stableKey =
      error.eventId ??
      `${message.topic}:${message.partition}:${message.offset}`;
    const deadLetter = {
      eventId: error.eventId ?? null,
      eventType: error.eventType,
      error: error.message,
      failedAt: new Date().toISOString(),
      source: {
        topic: message.topic,
        partition: message.partition,
        offset: message.offset,
        key: message.key,
      },
      originalValue: message.value,
    };
    await this.producer.publish(this.dlqTopic, {
      key: stableKey,
      value: JSON.stringify(deadLetter),
      headers: {
        failureType: 'PERMANENT',
        sourceTopic: message.topic,
        sourcePartition: String(message.partition),
        sourceOffset: message.offset,
        ...(error.eventId ? { eventId: error.eventId } : {}),
      },
    });
    if (error.eventId) {
      await this.processedEvents.recordFailure({
        eventId: error.eventId,
        eventType: error.eventType,
        lastError: error.message,
      });
    }
  }

  private delayForAttempt(attempt: number): number {
    const exponent = Math.min(attempt - 1, 30);
    const delay = Math.min(
      this.retry.maxDelayMs,
      this.retry.baseDelayMs * 2 ** exponent,
    );
    const maxJitter = Math.min(delay * 0.2, this.retry.maxDelayMs - delay);
    const jitter = Math.floor(Math.max(0, this.random()) * maxJitter);
    return delay + jitter;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
