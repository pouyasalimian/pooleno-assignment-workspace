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

export interface HandleOrderEventResult {
  outcome: 'processed' | 'duplicate' | 'dead-lettered';
  attempts: number;
  eventId?: string;
}
