import { Module } from '@nestjs/common';
import { InfrastructureModule } from '../infrastructure/infrastructure.module.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { PersistenceModule } from '../infrastructure/persistence/persistence.module.js';
import { ProcessMetricsModule } from '../observability/process-metrics.module.js';

@Module({
  imports: [InfrastructureModule, PersistenceModule, ProcessMetricsModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
