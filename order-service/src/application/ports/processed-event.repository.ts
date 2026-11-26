export type ProcessedEventRecord = {
  eventId: string;
  eventType: string;
  status: 'SUCCEEDED' | 'FAILED';
  processedAt: Date;
  externalReference: string | null;
  lastError: string | null;
};

export interface ProcessedEventRepository {
  findById(eventId: string): Promise<ProcessedEventRecord | null>;
  recordSuccess(
    event: Pick<
      ProcessedEventRecord,
      'eventId' | 'eventType' | 'externalReference'
    >,
  ): Promise<void>;
  recordFailure(event: {
    eventId: string;
    eventType: string;
    lastError: string;
  }): Promise<void>;
}
