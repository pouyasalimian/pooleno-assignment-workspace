import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConsumerModule } from './infrastructure/kafka/consumer.module.js';

const app = await NestFactory.createApplicationContext(ConsumerModule);
app.enableShutdownHooks();
new Logger('OrderConsumer').log('Kafka order consumer process started');
