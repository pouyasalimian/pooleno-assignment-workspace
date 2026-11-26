import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ConsumerModule } from './infrastructure/kafka/consumer.module.js';
import {
  CONFIG_DEFAULTS,
  CONFIG_KEYS,
} from './configs/configuration.constants.js';

const app = await NestFactory.create(ConsumerModule);
app.enableShutdownHooks();
const config = app.get(ConfigService);
const port = Number(
  config.get(
    CONFIG_KEYS.CONSUMER_HEALTH_PORT,
    CONFIG_DEFAULTS.CONSUMER_HEALTH_PORT,
  ),
);
await app.listen(port);
new Logger('OrderConsumer').log('Kafka order consumer process started');
