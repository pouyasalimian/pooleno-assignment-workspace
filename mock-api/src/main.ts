import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { MockApiErrorFilter } from './mock-api.error.filter.js';
import { MockApiModule } from './mock-api.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(MockApiModule);
  app.enableShutdownHooks();
  app.setGlobalPrefix('mock/v1');
  app.useGlobalFilters(new MockApiErrorFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const config = app.get(ConfigService);
  const port = Number(config.getOrThrow<string>('MOCK_API_PORT'));
  await app.listen(port);
  new Logger('MockApi').log(`Mock API listening on port ${port}`);
}

void bootstrap();
