import { ApiProperty } from '@nestjs/swagger';

export class DependencyHealthDto {
  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  status!: 'up' | 'down';
}

export class DependenciesHealthDto {
  @ApiProperty({ type: DependencyHealthDto })
  postgresql!: DependencyHealthDto;

  @ApiProperty({ type: DependencyHealthDto })
  kafka!: DependencyHealthDto;
}

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'error'], example: 'ok' })
  status!: 'ok' | 'error';

  @ApiProperty({ enum: ['up'], example: 'up' })
  app!: 'up';

  @ApiProperty({ type: DependenciesHealthDto })
  dependencies!: DependenciesHealthDto;
}

export class ReadinessResponseDto extends HealthResponseDto {
  @ApiProperty({
    type: 'object',
    properties: {
      orderBooks: { type: 'string', enum: ['ready', 'rebuilding'] },
    },
  })
  checks!: { orderBooks: 'ready' | 'rebuilding' };
}

export class HealthMetricsResponseDto {
  @ApiProperty({
    type: 'object',
    properties: {
      counters: { type: 'object', additionalProperties: { type: 'number' } },
      gauges: { type: 'object', additionalProperties: { type: 'number' } },
    },
  })
  process!: {
    counters: Record<string, number>;
    gauges: Record<string, number>;
  };

  @ApiProperty({
    type: 'object',
    properties: { backlog: { type: 'number', example: 0 } },
  })
  outbox!: { backlog: number };
}
