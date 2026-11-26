import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { SwaggerConfig } from './configs/swagger.config.js';
import { HttpErrorFilter } from './presentation/shared/http-error.filter.js';
import {
  API_GLOBAL_PREFIX,
  APPLICATION_ENVIRONMENTS,
  CONFIG_DEFAULTS,
  CONFIG_KEYS,
} from './configs/configuration.constants.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.useGlobalFilters(new HttpErrorFilter());

  app.setGlobalPrefix(API_GLOBAL_PREFIX);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const configService = app.get(ConfigService);
  app.getHttpServer().requestTimeout = Number(
    configService.getOrThrow(CONFIG_KEYS.HTTP_REQUEST_TIMEOUT_MS),
  );

  const appEnv = configService.get<string>(
    CONFIG_KEYS.APP_ENV,
    CONFIG_DEFAULTS.APP_ENV,
  );
  if (appEnv === APPLICATION_ENVIRONMENTS.DEVELOPMENT) {
    app.enableCors();
    SwaggerConfig.configure(app);
  }

  const port = Number(
    configService.get(CONFIG_KEYS.APP_PORT, CONFIG_DEFAULTS.APP_PORT),
  );
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error('APP_PORT must be an integer between 1 and 65535');
  }

  await app.listen(port);
  logger.log(`Application listening on port ${port}`);
}
await bootstrap();
