import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PublishOutboxBatch } from '../../application/outbox/publish-outbox-batch.use-case.js';

@Injectable()
export class OutboxPublisherWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(OutboxPublisherWorker.name);
  private readonly workerId = randomUUID();
  private readonly intervalMs: number;
  private readonly batchSize: number;
  private readonly leaseMs: number;
  private timer?: NodeJS.Timeout;
  private activePoll?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly publisher: PublishOutboxBatch,
    config: ConfigService,
  ) {
    this.intervalMs = Number(config.getOrThrow('OUTBOX_POLL_INTERVAL_MS'));
    this.batchSize = Number(config.getOrThrow('OUTBOX_BATCH_SIZE'));
    this.leaseMs = Number(config.getOrThrow('OUTBOX_LEASE_MS'));
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.poll(), this.intervalMs);
    this.poll();
    this.logger.log(`Outbox publisher started (worker ${this.workerId})`);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.activePoll;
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
        if (result.published || result.failed) {
          this.logger.log(
            `Outbox batch: ${result.published} published, ${result.failed} failed`,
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
