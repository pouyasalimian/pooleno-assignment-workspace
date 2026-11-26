import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { validateMockApiEnvironment } from './mock-api.environment.js';
import { MockExecutionController } from './mock-execution.controller.js';
import { MockExecutionService } from './mock-execution.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateMockApiEnvironment,
    }),
  ],
  controllers: [MockExecutionController],
  providers: [
    {
      provide: MockExecutionService,
      useFactory: (config: ConfigService) =>
        new MockExecutionService(
          config.get('MOCK_API_FAILURE_MODE', 'none'),
          Number(config.get('MOCK_API_TRANSIENT_FAILURES', 1)),
        ),
      inject: [ConfigService],
    },
  ],
})
export class MockApiModule {}
