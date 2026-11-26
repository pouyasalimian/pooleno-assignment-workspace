import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, type Producer } from 'kafkajs';
import type {
  EventMessage,
  EventProducer,
} from '../../application/ports/event-producer.js';
import {
  CONFIG_KEYS,
  CONFIG_DEFAULTS,
} from '../../configs/configuration.constants.js';

@Injectable()
export class KafkaEventProducer
  implements EventProducer, OnApplicationShutdown
{
  private readonly producer: Producer;
  private connected = false;
  private connecting?: Promise<void>;

  constructor(config: ConfigService) {
    const brokers = config
      .getOrThrow<string>(CONFIG_KEYS.KAFKA_BROKERS)
      .split(',')
      .map((broker) => broker.trim());
    const kafka = new Kafka({
      clientId: config.get<string>(
        CONFIG_KEYS.KAFKA_CLIENT_ID,
        CONFIG_DEFAULTS.KAFKA_CLIENT_ID,
      ),
      brokers,
      retry: { retries: 8 },
    });
    this.producer = kafka.producer({ allowAutoTopicCreation: true });
  }

  async publish(topic: string, message: EventMessage): Promise<void> {
    await this.ensureConnected();
    await this.producer.send({
      topic,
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
