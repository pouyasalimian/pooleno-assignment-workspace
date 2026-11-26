type Environment = Record<string, string | undefined>;

const allowedEnvironments = new Set(['development', 'test', 'production']);

export function validateEnvironment(config: Environment): Environment {
  const port = Number(config.APP_PORT ?? 3000);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error('APP_PORT must be an integer between 1 and 65535');
  }

  const appEnvironment = config.APP_ENV ?? 'development';
  if (!allowedEnvironments.has(appEnvironment)) {
    throw new Error('APP_ENV must be development, test, or production');
  }

  const databaseUrl = config.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }
  try {
    const parsedDatabaseUrl = new URL(databaseUrl);
    if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)) {
      throw new Error();
    }
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }

  const brokers = (config.KAFKA_BROKERS ?? '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
  if (brokers.length === 0) {
    throw new Error('KAFKA_BROKERS must contain at least one host:port');
  }
  for (const broker of brokers) {
    try {
      const parsedBroker = new URL(`tcp://${broker}`);
      if (!parsedBroker.hostname || !parsedBroker.port) throw new Error();
    } catch {
      throw new Error(`Invalid Kafka broker address: ${broker}`);
    }
  }

  const clientId = config.KAFKA_CLIENT_ID ?? 'pooleno-order-service';
  if (!clientId.trim()) {
    throw new Error('KAFKA_CLIENT_ID must not be empty');
  }

  return {
    ...config,
    APP_PORT: String(port),
    APP_ENV: appEnvironment,
    KAFKA_CLIENT_ID: clientId,
  };
}
