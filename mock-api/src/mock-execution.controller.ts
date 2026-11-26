import { Body, Controller, Headers, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MockExecutionDto } from './mock-execution.dto.js';
import { MockExecutionService } from './mock-execution.service.js';

@Controller('executions')
export class MockExecutionController {
  constructor(private readonly executions: MockExecutionService) {}

  @Post()
  create(
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() request: MockExecutionDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = this.executions.execute(idempotencyKey, request);
    response.setHeader('Idempotency-Replayed', String(result.replayed));
    return result.result;
  }
}
