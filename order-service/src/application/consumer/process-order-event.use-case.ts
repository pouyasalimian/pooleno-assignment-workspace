import type { ProcessedEventRepository } from '../ports/processed-event.repository.js';
import type { ExternalExecutionClient } from '../ports/external-execution.client.js';
import {
  PermanentExecutionError,
  PermanentOrderEventError,
} from './consumer-errors.js';
import { parseOrderAcceptedEvent } from './order-accepted-event.js';
import type { ProcessOrderEventResult } from './process-order-event.types.js';

export class ProcessOrderEventUseCase {
  constructor(
    private readonly processedEvents: ProcessedEventRepository,
    private readonly externalApi: ExternalExecutionClient,
  ) {}

  async execute(
    rawValue: string,
    headerEventId?: string,
  ): Promise<ProcessOrderEventResult> {
    const event = parseOrderAcceptedEvent(rawValue, headerEventId);
    const existing = await this.processedEvents.findById(event.eventId);
    if (existing) {
      return {
        eventId: event.eventId,
        status: existing.status,
        duplicate: true,
      };
    }

    let externalReference: string;
    try {
      const result = await this.externalApi.execute(event.eventId, event.data);
      externalReference = result.externalReference;
    } catch (error) {
      if (error instanceof PermanentExecutionError) {
        throw new PermanentOrderEventError(
          error.message,
          event.eventId,
          event.eventType,
        );
      }
      throw error;
    }

    await this.processedEvents.recordSuccess({
      eventId: event.eventId,
      eventType: event.eventType,
      externalReference,
    });
    return { eventId: event.eventId, status: 'SUCCEEDED', duplicate: false };
  }
}
