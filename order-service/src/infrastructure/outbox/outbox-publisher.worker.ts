import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PublishOutboxBatch } from '../../application/outbox/publish-outbox-batch.use-case.js';
import { ProcessMetricsService } from '../../observability/process-metrics.service.js';
import { CONFIG_KEYS } from '../../configs/configuration.constants.js';

@Injectable()
export class OutboxPublisherWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(OutboxPublisherWorker.name);
  private readonly workerId = randomUUID();
  private readonly intervalMs: number;
  private readonly batchSize: number;
  private readonly leaseMs: number;
  private readonly shutdownGraceMs: number;
  private timer?: NodeJS.Timeout;
  private activePoll?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly publisher: PublishOutboxBatch,
    config: ConfigService,
    private readonly metrics: ProcessMetricsService,
  ) {
    this.intervalMs = Number(
      config.getOrThrow(CONFIG_KEYS.OUTBOX_POLL_INTERVAL_MS),
    );
    this.batchSize = Number(config.getOrThrow(CONFIG_KEYS.OUTBOX_BATCH_SIZE));
    this.leaseMs = Number(config.getOrThrow(CONFIG_KEYS.OUTBOX_LEASE_MS));
    this.shutdownGraceMs = Number(
      config.getOrThrow(CONFIG_KEYS.SHUTDOWN_GRACE_PERIOD_MS),
    );
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.poll(), this.intervalMs);
    this.poll();
    this.logger.log(`Outbox publisher started (worker ${this.workerId})`);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    if (this.activePoll) {
      const drained = await settlesWithin(
        this.activePoll,
        this.shutdownGraceMs,
      );
      if (!drained) {
        this.logger.warn(
          'Outbox poll exceeded shutdown grace; its lease will recover after expiry',
        );
      }
    }
  }

  private poll(): void {
    if (this.stopping || this.activePoll) return;
    this.activePoll = this.publisher
      .execute({
        workerId: this.workerId,
        limit: this.batchSize,
        leaseMs: this.leaseMs,
      })
      .then((result) => {
        this.metrics.increment('outbox.published_total', result.published);
        this.metrics.increment('outbox.publish_failures_total', result.failed);
        this.metrics.setGauge('outbox.last_batch_size', result.claimed);
        for (const eventId of result.publishedEventIds) {
          this.logger.log(
            JSON.stringify({ event: 'outbox_published', eventId }),
          );
        }
        for (const failure of result.failures) {
          this.logger.error(
            JSON.stringify({
              event: 'outbox_publish_failed',
              eventId: failure.eventId,
              error: failure.error,
            }),
          );
        }
        if (result.published || result.failed) {
          this.logger.log(
            JSON.stringify({
              event: 'outbox_batch_complete',
              published: result.published,
              failed: result.failed,
              claimed: result.claimed,
            }),
          );
        }
      })
      .catch((error: unknown) => {
        this.logger.error(
          'Outbox polling failed; pending events will be retried',
          error instanceof Error ? error.stack : String(error),
        );
      })
      .finally(() => {
        this.activePoll = undefined;
      });
  }
}

async function settlesWithin(
  promise: Promise<void>,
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
