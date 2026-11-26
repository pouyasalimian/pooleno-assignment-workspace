import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Kafka,
  type Admin,
  type Consumer,
  type EachMessagePayload,
} from 'kafkajs';
import { HandleOrderEventMessage } from '../../application/consumer/handle-order-event-message.use-case.js';
import { RetryableConsumerError } from '../../application/consumer/consumer-errors.js';
import { ProcessMetricsService } from '../../observability/process-metrics.service.js';
import {
  CONFIG_KEYS,
  CONFIG_DEFAULTS,
  KAFKA_CONSUMER_CLIENT_SUFFIX,
} from '../../configs/configuration.constants.js';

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
  private ready = false;
  private readonly shutdownGraceMs: number;
  private readonly lagPollIntervalMs: number;
  private admin?: Admin;
  private lagTimer?: NodeJS.Timeout;

  constructor(
    private readonly handler: HandleOrderEventMessage,
    config: ConfigService,
    private readonly metrics: ProcessMetricsService,
  ) {
    this.shutdownGraceMs = Number(
      config.getOrThrow(CONFIG_KEYS.SHUTDOWN_GRACE_PERIOD_MS),
    );
    this.lagPollIntervalMs = Number(
      config.getOrThrow(CONFIG_KEYS.CONSUMER_LAG_POLL_INTERVAL_MS),
    );
    this.groupId = config.getOrThrow<string>(
      CONFIG_KEYS.KAFKA_CONSUMER_GROUP_ID,
    );
    this.topic = config.getOrThrow<string>(
      CONFIG_KEYS.KAFKA_ORDER_EVENTS_TOPIC,
    );
    this.kafka = new Kafka({
      clientId: `${config.get<string>(CONFIG_KEYS.KAFKA_CLIENT_ID, CONFIG_DEFAULTS.KAFKA_CLIENT_ID)}${KAFKA_CONSUMER_CLIENT_SUFFIX}`,
      brokers: config
        .getOrThrow<string>(CONFIG_KEYS.KAFKA_BROKERS)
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
    this.ready = false;
    if (this.lagTimer) clearInterval(this.lagTimer);
    if (this.consumer) {
      try {
        const stopped = await settlesWithin(
          this.consumer.stop(),
          this.shutdownGraceMs,
        );
        if (!stopped)
          this.logger.warn(
            'Consumer did not drain within shutdown grace; unfinished offsets remain uncommitted',
          );
      } catch (error) {
        this.logger.warn(`Consumer stop failed: ${errorMessage(error)}`);
      }
    }
    if (this.admin) await this.admin.disconnect().catch(() => undefined);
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
        consumer.on(consumer.events.GROUP_JOIN, () => {
          this.ready = true;
          this.metrics.setGauge('consumer.ready', 1);
        });
        consumer.on(consumer.events.CRASH, () => {
          this.ready = false;
          this.metrics.setGauge('consumer.ready', 0);
          this.metrics.increment('consumer.restarts_total');
        });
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
        this.ready = true;
        this.metrics.setGauge('consumer.ready', 1);
        this.admin = this.kafka.admin();
        await this.admin.connect();
        void this.refreshLag();
        this.lagTimer = setInterval(
          () => void this.refreshLag(),
          this.lagPollIntervalMs,
        );
        this.logger.log(
          `Consuming ${this.topic} in group ${this.groupId} (manual commits)`,
        );
        return;
      } catch (error) {
        this.ready = false;
        this.metrics.setGauge('consumer.ready', 0);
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

  isReady(): boolean {
    return this.ready && !this.stopping;
  }

  private async refreshLag(): Promise<void> {
    if (!this.admin || this.stopping) return;
    try {
      const [committed, highWatermarks] = await Promise.all([
        this.admin.fetchOffsets({
          groupId: this.groupId,
          topics: [this.topic],
        }),
        this.admin.fetchTopicOffsets(this.topic),
      ]);
      const watermarkByPartition = new Map(
        highWatermarks.map((partition) => [
          partition.partition,
          { high: BigInt(partition.offset), low: BigInt(partition.low) },
        ]),
      );
      let lag = 0n;
      for (const topic of committed) {
        for (const partition of topic.partitions) {
          const watermark = watermarkByPartition.get(partition.partition);
          if (!watermark) continue;
          const committedOffset =
            partition.offset === '-1'
              ? watermark.low
              : BigInt(partition.offset);
          const difference = watermark.high - committedOffset;
          if (difference > 0n) lag += difference;
        }
      }
      this.metrics.setGauge('consumer.lag', Number(lag));
    } catch (error) {
      this.logger.warn(`Consumer lag poll failed: ${errorMessage(error)}`);
      this.metrics.setGauge('consumer.lag', -1);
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
      const result = await this.handler.execute(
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
      this.metrics.increment(`consumer.${result.outcome}_total`);
      this.metrics.increment(
        'consumer.retry_attempts_total',
        Math.max(0, result.attempts - 1),
      );
      this.logger.log(
        JSON.stringify({
          event: 'consumer_message_handled',
          eventId: result.eventId,
          outcome: result.outcome,
          attempts: result.attempts,
          topic,
          partition,
          offset: message.offset,
        }),
      );
    } catch (error) {
      this.metrics.increment('consumer.failures_total');
      if (error instanceof RetryableConsumerError) {
        this.metrics.increment(
          'consumer.retry_attempts_total',
          Math.max(0, error.attempts - 1),
        );
        this.logger.error(
          JSON.stringify({
            event: 'consumer_message_failed',
            eventId: headerValue(message.headers?.eventId),
            topic,
            partition,
            offset: message.offset,
            attempts: error.attempts,
            error: error.message,
          }),
        );
        throw error;
      }
      throw new RetryableConsumerError(
        `Consumer handler failed for ${topic}[${partition}]@${message.offset}: ${errorMessage(error)}`,
        1,
      );
    } finally {
      clearInterval(heartbeatTimer);
    }
  }
}

async function settlesWithin(
  promise: Promise<unknown>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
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
