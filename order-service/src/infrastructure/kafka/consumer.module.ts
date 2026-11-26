import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProcessOrderEventUseCase } from '../../application/consumer/process-order-event.use-case.js';
import { HandleOrderEventMessage } from '../../application/consumer/handle-order-event-message.use-case.js';
import { EVENT_PRODUCER } from '../../application/ports/persistence.tokens.js';
import { InfrastructureModule } from '../infrastructure.module.js';
import { MockExternalExecutionClient } from '../external-api/mock-external-execution.client.js';
import { KafkaEventProducer } from './kafka-event.producer.js';
import { KafkaOrderConsumerWorker } from './kafka-order-consumer.worker.js';
import { PersistenceModule } from '../persistence/persistence.module.js';
import { PrismaProcessedEventRepository } from '../persistence/repositories/prisma-processed-event.repository.js';
import { CONFIG_KEYS } from '../../configs/configuration.constants.js';
import { ProcessMetricsModule } from '../../observability/process-metrics.module.js';
import { ConsumerHealthController } from './consumer-health.controller.js';

@Module({
  imports: [InfrastructureModule, PersistenceModule, ProcessMetricsModule],
  controllers: [ConsumerHealthController],
  providers: [
    MockExternalExecutionClient,
    KafkaEventProducer,
    { provide: EVENT_PRODUCER, useExisting: KafkaEventProducer },
    {
      provide: ProcessOrderEventUseCase,
      useFactory: (
        processedEvents: PrismaProcessedEventRepository,
        externalApi: MockExternalExecutionClient,
      ) => new ProcessOrderEventUseCase(processedEvents, externalApi),
      inject: [PrismaProcessedEventRepository, MockExternalExecutionClient],
    },
    {
      provide: HandleOrderEventMessage,
      useFactory: (
        processor: ProcessOrderEventUseCase,
        processedEvents: PrismaProcessedEventRepository,
        producer: KafkaEventProducer,
        config: ConfigService,
      ) =>
        new HandleOrderEventMessage(
          processor,
          processedEvents,
          producer,
          config.getOrThrow(CONFIG_KEYS.KAFKA_ORDER_EVENTS_DLQ_TOPIC),
          {
            maxAttempts: Number(
              config.getOrThrow(CONFIG_KEYS.CONSUMER_MAX_ATTEMPTS),
            ),
            baseDelayMs: Number(
              config.getOrThrow(CONFIG_KEYS.CONSUMER_RETRY_BASE_DELAY_MS),
            ),
            maxDelayMs: Number(
              config.getOrThrow(CONFIG_KEYS.CONSUMER_RETRY_MAX_DELAY_MS),
            ),
          },
        ),
      inject: [
        ProcessOrderEventUseCase,
        PrismaProcessedEventRepository,
        EVENT_PRODUCER,
        ConfigService,
      ],
    },
    KafkaOrderConsumerWorker,
  ],
})
export class ConsumerModule {}
