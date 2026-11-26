import type { ExternalExecutionRequest } from '../ports/external-execution.client.js';

export interface OrderAcceptedEvent {
  eventId: string;
  eventType: 'ORDER_ACCEPTED';
  eventVersion: 1;
  occurredAt: string;
  aggregateId: string;
  aggregateType: 'ORDER';
  partitionKey: string;
  data: ExternalExecutionRequest;
}
