import type { ExternalExecutionRequest } from '../ports/external-execution.client.js';
import { PermanentOrderEventError } from './consumer-errors.js';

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

// TODO: fix this
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^(?=.*[1-9])\d+(?:\.\d{1,8})?$/;
const MARKET = /^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/;

export function parseOrderAcceptedEvent(
  value: string,
  headerEventId?: string,
): OrderAcceptedEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    throw new PermanentOrderEventError('Message is not valid JSON');
  }
  if (!isObject(raw)) {
    throw new PermanentOrderEventError('Event envelope must be an object');
  }

  const eventId =
    typeof raw.eventId === 'string' && UUID.test(raw.eventId)
      ? raw.eventId
      : undefined;
  const eventType =
    typeof raw.eventType === 'string' && raw.eventType.length <= 128
      ? raw.eventType
      : 'INVALID_EVENT';
  const data = raw.data;
  if (
    !eventId ||
    (headerEventId !== undefined && headerEventId !== eventId) ||
    raw.eventType !== 'ORDER_ACCEPTED' ||
    raw.eventVersion !== 1 ||
    raw.aggregateType !== 'ORDER' ||
    typeof raw.occurredAt !== 'string' ||
    !Number.isFinite(Date.parse(raw.occurredAt)) ||
    typeof raw.aggregateId !== 'string' ||
    !UUID.test(raw.aggregateId) ||
    typeof raw.partitionKey !== 'string' ||
    !MARKET.test(raw.partitionKey) ||
    !isObject(data) ||
    typeof data.orderId !== 'string' ||
    !UUID.test(data.orderId) ||
    data.orderId !== raw.aggregateId ||
    typeof data.market !== 'string' ||
    !MARKET.test(data.market) ||
    data.market !== raw.partitionKey ||
    (data.side !== 'BUY' && data.side !== 'SELL') ||
    data.type !== 'LIMIT' ||
    typeof data.price !== 'string' ||
    !DECIMAL.test(data.price) ||
    typeof data.quantity !== 'string' ||
    !DECIMAL.test(data.quantity)
  ) {
    throw new PermanentOrderEventError(
      'Event does not match the ORDER_ACCEPTED v1 contract',
      eventId,
      eventType,
    );
  }

  return {
    eventId,
    eventType: 'ORDER_ACCEPTED',
    eventVersion: 1,
    occurredAt: raw.occurredAt,
    aggregateId: raw.aggregateId,
    aggregateType: 'ORDER',
    partitionKey: raw.partitionKey,
    data: {
      orderId: data.orderId,
      market: data.market,
      side: data.side,
      type: 'LIMIT',
      price: data.price,
      quantity: data.quantity,
    },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
