import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, type Consumer, type EachMessagePayload } from 'kafkajs';
import { HandleOrderEventMessage } from '../../application/consumer/handle-order-event-message.use-case.js';
import { RetryableConsumerError } from '../../application/consumer/consumer-errors.js';

@Injectable()
export class KafkaOrderConsumerWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(KafkaOrderConsumerWorker.name);
  private readonly kafka: Kafka;
  private readonly groupId: string;
  private readonly topic: string;
  private consumer?: Consumer;
  private startPromise?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly handler: HandleOrderEventMessage,
    config: ConfigService,
  ) {
    this.groupId = config.getOrThrow<string>('KAFKA_CONSUMER_GROUP_ID');
    this.topic = config.getOrThrow<string>('KAFKA_ORDER_EVENTS_TOPIC');
    this.kafka = new Kafka({
      clientId: `${config.get<string>('KAFKA_CLIENT_ID', 'pooleno-order-service')}-consumer`,
      brokers: config
        .getOrThrow<string>('KAFKA_BROKERS')
        .split(',')
        .map((broker) => broker.trim()),
      retry: {
        initialRetryTime: 1_000,
        maxRetryTime: 30_000,
        retries: 8,
        restartOnFailure: async () => !this.stopping,
      },
    });
  }

  onApplicationBootstrap(): void {
    this.startPromise = this.connectAndStart();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.consumer) {
      try {
        await this.consumer.stop();
      } catch (error) {
        this.logger.warn(`Consumer stop failed: ${errorMessage(error)}`);
      }
    }
    await this.startPromise;
    if (this.consumer) {
      try {
        await this.consumer.disconnect();
      } catch (error) {
        this.logger.warn(`Consumer disconnect failed: ${errorMessage(error)}`);
      }
    }
  }

  private async connectAndStart(): Promise<void> {
    while (!this.stopping) {
      const consumer = this.kafka.consumer({ groupId: this.groupId });
      this.consumer = consumer;
      try {
        await consumer.connect();
        if (this.stopping) {
          await consumer.disconnect();
          return;
        }
        await consumer.subscribe({ topic: this.topic, fromBeginning: true });
        if (this.stopping) {
          await consumer.disconnect();
          return;
        }
        await consumer.run({
          autoCommit: false,
          partitionsConsumedConcurrently: 1,
          eachMessage: (payload) => this.handleMessage(consumer, payload),
        });
        this.logger.log(
          `Consuming ${this.topic} in group ${this.groupId} (manual commits)`,
        );
        return;
      } catch (error) {
        if (this.stopping) return;
        this.logger.error(
          `Kafka consumer startup failed; retrying: ${errorMessage(error)}`,
        );
        try {
          await consumer.disconnect();
        } catch {
          // A failed connection may not have a live session to disconnect.
        }
        if (this.consumer === consumer) this.consumer = undefined;
        await sleep(1_000);
      }
    }
  }

  private async handleMessage(
    consumer: Consumer,
    payload: EachMessagePayload,
  ): Promise<void> {
    const { topic, partition, message } = payload;
    let heartbeatRunning = false;
    const heartbeatTimer = setInterval(() => {
      if (heartbeatRunning) return;
      heartbeatRunning = true;
      void payload
        .heartbeat()
        .catch((error: unknown) => {
          this.logger.warn(`Kafka heartbeat failed: ${errorMessage(error)}`);
        })
        .finally(() => {
          heartbeatRunning = false;
        });
    }, 3_000);

    try {
      await this.handler.execute(
        {
          topic,
          partition,
          offset: message.offset,
          key: message.key?.toString() ?? null,
          value: message.value?.toString('utf8') ?? null,
          headerEventId: headerValue(message.headers?.eventId),
        },
        () =>
          consumer.commitOffsets([
            {
              topic,
              partition,
              offset: (BigInt(message.offset) + 1n).toString(),
            },
          ]),
      );
    } catch (error) {
      if (error instanceof RetryableConsumerError) throw error;
      throw new RetryableConsumerError(
        `Consumer handler failed for ${topic}[${partition}]@${message.offset}: ${errorMessage(error)}`,
      );
    } finally {
      clearInterval(heartbeatTimer);
    }
  }
}

function headerValue(
  value: Buffer | string | (Buffer | string)[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0]?.toString();
  return value?.toString();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
