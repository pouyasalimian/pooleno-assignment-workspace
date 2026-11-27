import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { PersistenceModule } from './infrastructure/persistence/persistence.module.js';
import { ApiModule } from './api/api.module.js';
import { OutboxPublisherModule } from './infrastructure/outbox/outbox-publisher.module.js';
import { ProcessMetricsModule } from './observability/process-metrics.module.js';

@Module({
  imports: [
    InfrastructureModule,
    PersistenceModule,
    HealthModule,
    ApiModule,
    OutboxPublisherModule,
    ProcessMetricsModule,
  ],
})
export class AppModule {}
