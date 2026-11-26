export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface NewOutboxEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  eventVersion: number;
  payload: { [key: string]: JsonValue };
  occurredAt: Date;
}

export interface OutboxEventRepository {
  create(event: NewOutboxEvent): Promise<void>;
}
