import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ConsumerModule } from './infrastructure/kafka/consumer.module.js';

const app = await NestFactory.create(ConsumerModule);
app.enableShutdownHooks();
const config = app.get(ConfigService);
const port = Number(config.get('CONSUMER_HEALTH_PORT', 3002));
await app.listen(port);
new Logger('OrderConsumer').log('Kafka order consumer process started');
