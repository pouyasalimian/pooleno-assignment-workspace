import { Global, Module } from '@nestjs/common';
import { ProcessMetricsService } from './process-metrics.service.js';

@Global()
@Module({
  providers: [ProcessMetricsService],
  exports: [ProcessMetricsService],
})
export class ProcessMetricsModule {}
