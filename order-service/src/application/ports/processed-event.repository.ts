export type ProcessedEventRecord = {
  eventId: string;
  eventType: string;
  status: 'SUCCEEDED';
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
}
