export interface ProcessOrderEventResult {
  eventId: string;
  status: 'SUCCEEDED' | 'FAILED';
  duplicate: boolean;
}
