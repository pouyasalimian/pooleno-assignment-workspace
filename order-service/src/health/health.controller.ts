import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { HealthService } from './health.service.js';
import { API_ROUTES } from '../configs/configuration.constants.js';
import {
  HealthMetricsResponseDto,
  HealthResponseDto,
  ReadinessResponseDto,
} from './health-response.dto.js';

@ApiTags('Health')
@Controller(API_ROUTES.HEALTH)
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('check')
  @ApiOperation({ summary: 'Check that the application is responding' })
  @ApiOkResponse({ schema: { type: 'boolean', example: true } })
  check() {
    return true;
  }

  @Get('status')
  @ApiOperation({ summary: 'Check application and dependency status' })
  @ApiOkResponse({
    description: 'The application and dependencies are healthy.',
    type: HealthResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'The application is running but a dependency is unavailable.',
  })
  async status(@Res({ passthrough: true }) response: Response) {
    const status = await this.health.status();
    response.status(
      status.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE,
    );
    return status;
  }

  @Get('live')
  @ApiOkResponse({
    description: 'The API process is alive.',
    schema: {
      type: 'object',
      properties: { status: { type: 'string', example: 'ok' } },
    },
  })
  live() {
    return this.health.live();
  }

  @Get('ready')
  @ApiOkResponse({
    description: 'The API and its dependencies are ready.',
    type: ReadinessResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Order-book restoration or a dependency check is incomplete.',
  })
  async ready(@Res({ passthrough: true }) response: Response) {
    const status = await this.health.readiness();
    response.status(
      status.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE,
    );
    return status;
  }

  @Get('metrics')
  @ApiOkResponse({
    description: 'Basic API and outbox runtime counters.',
    type: HealthMetricsResponseDto,
  })
  metrics() {
    return this.health.metricsSnapshot();
  }
}
