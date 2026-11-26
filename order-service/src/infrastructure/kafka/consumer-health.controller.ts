import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ProcessMetricsService } from '../../observability/process-metrics.service.js';
import { KafkaOrderConsumerWorker } from './kafka-order-consumer.worker.js';
import { API_ROUTES } from '../../configs/configuration.constants.js';

@Controller(API_ROUTES.HEALTH)
export class ConsumerHealthController {
  constructor(
    private readonly worker: KafkaOrderConsumerWorker,
    private readonly metrics: ProcessMetricsService,
  ) {}

  @Get('live') live() {
    return { status: 'ok' };
  }

  @Get('ready') ready(@Res({ passthrough: true }) response: Response) {
    const ready = this.worker.isReady();
    response.status(ready ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ready ? 'ok' : 'starting' };
  }

  @Get('metrics') metricsSnapshot() {
    return this.metrics.snapshot();
  }
}
