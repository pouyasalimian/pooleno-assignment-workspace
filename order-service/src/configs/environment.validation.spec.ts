import { validateEnvironment } from './environment.validation.js';

describe('validateEnvironment', () => {
  const validEnvironment = {
    DATABASE_URL: 'postgresql://pooleno:password@localhost:5432/pooleno_orders',
    KAFKA_BROKERS: 'localhost:9092,broker:9092',
  };

  it('applies defaults for optional application settings', () => {
    expect(validateEnvironment(validEnvironment)).toMatchObject({
      APP_PORT: '3000',
      APP_ENV: 'development',
      CONSUMER_HEALTH_PORT: '3002',
      SHUTDOWN_GRACE_PERIOD_MS: '30000',
      HTTP_REQUEST_TIMEOUT_MS: '30000',
      CONSUMER_LAG_POLL_INTERVAL_MS: '15000',
      KAFKA_CLIENT_ID: 'pooleno-order-service',
      KAFKA_ORDER_EVENTS_TOPIC: 'pooleno.order-events',
      KAFKA_ORDER_EVENTS_DLQ_TOPIC: 'pooleno.order-events.dlq',
      KAFKA_CONSUMER_GROUP_ID: 'pooleno-order-consumer',
      MOCK_API_BASE_URL: 'http://localhost:3001',
      CONSUMER_MAX_ATTEMPTS: '3',
      OUTBOX_BATCH_SIZE: '20',
    });
  });

  it('rejects invalid ports and missing infrastructure settings', () => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, APP_PORT: '70000' }),
    ).toThrow('APP_PORT');
    expect(() =>
      validateEnvironment({ ...validEnvironment, KAFKA_BROKERS: '' }),
    ).toThrow('KAFKA_BROKERS');
    expect(() =>
      validateEnvironment({ KAFKA_BROKERS: 'localhost:9092' }),
    ).toThrow('DATABASE_URL');
  });

  it('validates the event topic and bounded outbox settings', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        KAFKA_ORDER_EVENTS_TOPIC: 'bad topic',
      }),
    ).toThrow('KAFKA_ORDER_EVENTS_TOPIC');
    expect(() =>
      validateEnvironment({ ...validEnvironment, OUTBOX_BATCH_SIZE: '501' }),
    ).toThrow('OUTBOX_BATCH_SIZE');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        OUTBOX_BASE_BACKOFF_MS: '5000',
        OUTBOX_MAX_BACKOFF_MS: '1000',
      }),
    ).toThrow('must not exceed');
  });

  it('validates consumer, DLQ, and mock API settings', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        KAFKA_CONSUMER_GROUP_ID: ' ',
      }),
    ).toThrow('KAFKA_CONSUMER_GROUP_ID');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        MOCK_API_BASE_URL: 'ftp://localhost',
      }),
    ).toThrow('MOCK_API_BASE_URL');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CONSUMER_RETRY_BASE_DELAY_MS: '2000',
        CONSUMER_RETRY_MAX_DELAY_MS: '1000',
      }),
    ).toThrow('must not exceed');
  });

  it('bounds process lifecycle and lag settings', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        SHUTDOWN_GRACE_PERIOD_MS: '10',
      }),
    ).toThrow('SHUTDOWN_GRACE_PERIOD_MS');
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CONSUMER_LAG_POLL_INTERVAL_MS: '0',
      }),
    ).toThrow('CONSUMER_LAG_POLL_INTERVAL_MS');
  });
});
