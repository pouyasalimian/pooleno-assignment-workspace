export interface EventMessage {
  key: string;
  value: string;
  headers: Record<string, string>;
}

export interface EventProducer {
  publish(topic: string, message: EventMessage): Promise<void>;
}
