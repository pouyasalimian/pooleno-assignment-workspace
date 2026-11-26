import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka } from 'kafkajs';
import { PrismaService } from '../infrastructure/database/prisma.service.js';
import { DEPENDENCY_CHECK_TIMEOUT_MS } from './health.constants.js';
import type {
  HealthStatus,
  ReadinessStatus,
} from './health-status.interface.js';
import { OrderBookReadiness } from '../application/readiness/order-book-readiness.js';
import { ProcessMetricsService } from '../observability/process-metrics.service.js';
import {
  CONFIG_DEFAULTS,
  CONFIG_KEYS,
  KAFKA_HEALTH_CLIENT_SUFFIX,
} from '../configs/configuration.constants.js';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly orderBookReadiness: OrderBookReadiness,
    private readonly metrics: ProcessMetricsService,
  ) {}

  async status(): Promise<HealthStatus> {
    const [postgresqlUp, kafkaUp] = await Promise.all([
      this.isAvailable(() => this.prisma.$queryRaw`SELECT 1`),
      this.isAvailable(() => this.checkKafka()),
    ]);

    return {
      status: postgresqlUp && kafkaUp ? 'ok' : 'error',
      app: 'up',
      dependencies: {
        postgresql: { status: postgresqlUp ? 'up' : 'down' },
        kafka: { status: kafkaUp ? 'up' : 'down' },
      },
    };
  }

  async readiness(): Promise<ReadinessStatus> {
    const status = await this.status();
    const booksReady = this.orderBookReadiness.isReady();
    return {
      ...status,
      status: status.status === 'ok' && booksReady ? 'ok' : 'error',
      checks: { orderBooks: booksReady ? 'ready' : 'rebuilding' },
    };
  }

  live() {
    return { status: 'ok' as const };
  }

  async metricsSnapshot() {
    const outboxBacklog = await this.prisma.outboxEvent.count({
      where: { publishedAt: null },
    });
    return {
      process: this.metrics.snapshot(),
      outbox: { backlog: outboxBacklog },
    };
  }

  private async checkKafka(): Promise<void> {
    const brokers = this.config
      .getOrThrow<string>(CONFIG_KEYS.KAFKA_BROKERS)
      .split(',')
      .map((broker) => broker.trim())
      .filter(Boolean);
    const kafka = new Kafka({
      clientId: this.config.get<string>(
        CONFIG_KEYS.KAFKA_CLIENT_ID,
        `${CONFIG_DEFAULTS.KAFKA_CLIENT_ID}${KAFKA_HEALTH_CLIENT_SUFFIX}`,
      ),
      brokers,
      connectionTimeout: DEPENDENCY_CHECK_TIMEOUT_MS,
      requestTimeout: DEPENDENCY_CHECK_TIMEOUT_MS,
      retry: { retries: 0 },
    });
    const admin = kafka.admin();

    try {
      await admin.connect();
      await admin.describeCluster();
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }

  private async isAvailable(check: () => Promise<unknown>): Promise<boolean> {
    let timeout: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        check(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Dependency check timed out')),
            DEPENDENCY_CHECK_TIMEOUT_MS,
          );
        }),
      ]);

      return true;
    } catch {
      return false;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
}
