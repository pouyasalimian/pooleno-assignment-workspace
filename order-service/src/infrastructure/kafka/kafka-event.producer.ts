import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, type Producer } from 'kafkajs';
import type {
  EventMessage,
  EventProducer,
} from '../../application/ports/event-producer.js';

@Injectable()
export class KafkaEventProducer
  implements EventProducer, OnApplicationShutdown
{
  private readonly producer: Producer;
  private readonly topic: string;
  private connected = false;
  private connecting?: Promise<void>;

  constructor(config: ConfigService) {
    const brokers = config
      .getOrThrow<string>('KAFKA_BROKERS')
      .split(',')
      .map((broker) => broker.trim());
    this.topic = config.get<string>(
      'KAFKA_ORDER_EVENTS_TOPIC',
      'pooleno.order-events',
    );
    const kafka = new Kafka({
      clientId: config.get<string>('KAFKA_CLIENT_ID', 'pooleno-order-service'),
      brokers,
      retry: { retries: 8 },
    });
    this.producer = kafka.producer({ allowAutoTopicCreation: true });
  }

  async publish(message: EventMessage): Promise<void> {
    await this.ensureConnected();
    await this.producer.send({
      topic: this.topic,
      acks: -1,
      timeout: 30_000,
      messages: [
        {
          key: message.key,
          value: message.value,
          headers: message.headers,
        },
      ],
    });
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.connected) return;
    await this.producer.disconnect();
    this.connected = false;
  }

  private async ensureConnected(): Promise<void> {
    if (this.connected) return;
    if (!this.connecting) {
      this.connecting = this.producer
        .connect()
        .then(() => {
          this.connected = true;
        })
        .finally(() => {
          this.connecting = undefined;
        });
    }
    await this.connecting;
  }
}
