import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PublishOutboxBatch } from '../../application/outbox/publish-outbox-batch.use-case.js';
import {
  EVENT_PRODUCER,
  OUTBOX_PUBLICATION_REPOSITORY,
} from '../../application/ports/persistence.tokens.js';
import { PrismaService } from '../database/prisma.service.js';
import { InfrastructureModule } from '../infrastructure.module.js';
import { KafkaEventProducer } from '../kafka/kafka-event.producer.js';
import { PrismaOutboxPublicationRepository } from '../persistence/repositories/prisma-outbox-publication.repository.js';
import { OutboxPublisherWorker } from './outbox-publisher.worker.js';
import { ProcessMetricsModule } from '../../observability/process-metrics.module.js';
import { ProcessMetricsService } from '../../observability/process-metrics.service.js';
import { CONFIG_KEYS } from '../../configs/configuration.constants.js';

@Module({
  imports: [InfrastructureModule, ProcessMetricsModule],
  providers: [
    KafkaEventProducer,
    { provide: EVENT_PRODUCER, useExisting: KafkaEventProducer },
    {
      provide: OUTBOX_PUBLICATION_REPOSITORY,
      useFactory: (prisma: PrismaService) =>
        new PrismaOutboxPublicationRepository(prisma),
      inject: [PrismaService],
    },
    {
      provide: PublishOutboxBatch,
      useFactory: (
        outbox: PrismaOutboxPublicationRepository,
        producer: KafkaEventProducer,
        config: ConfigService,
      ) =>
        new PublishOutboxBatch(
          outbox,
          producer,
          config.getOrThrow(CONFIG_KEYS.KAFKA_ORDER_EVENTS_TOPIC),
          {
            maxAttempts: Number(
              config.getOrThrow(CONFIG_KEYS.OUTBOX_MAX_ATTEMPTS),
            ),
            baseBackoffMs: Number(
              config.getOrThrow(CONFIG_KEYS.OUTBOX_BASE_BACKOFF_MS),
            ),
            maxBackoffMs: Number(
              config.getOrThrow(CONFIG_KEYS.OUTBOX_MAX_BACKOFF_MS),
            ),
          },
        ),
      inject: [OUTBOX_PUBLICATION_REPOSITORY, EVENT_PRODUCER, ConfigService],
    },
    {
      provide: OutboxPublisherWorker,
      useFactory: (
        publisher: PublishOutboxBatch,
        config: ConfigService,
        metrics: ProcessMetricsService,
      ) => new OutboxPublisherWorker(publisher, config, metrics),
      inject: [PublishOutboxBatch, ConfigService, ProcessMetricsService],
    },
  ],
})
export class OutboxPublisherModule {}
