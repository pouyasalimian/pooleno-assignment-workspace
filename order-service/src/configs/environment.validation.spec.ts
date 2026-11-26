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
      KAFKA_CLIENT_ID: 'pooleno-order-service',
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
});
