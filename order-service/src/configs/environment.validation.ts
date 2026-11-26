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

  const topic = config.KAFKA_ORDER_EVENTS_TOPIC ?? 'pooleno.order-events';
  if (
    !/^[a-zA-Z0-9._-]{1,249}$/.test(topic) ||
    topic === '.' ||
    topic === '..'
  ) {
    throw new Error(
      'KAFKA_ORDER_EVENTS_TOPIC must be a valid Kafka topic name',
    );
  }

  const outboxPollIntervalMs = parseBoundedInteger(
    config.OUTBOX_POLL_INTERVAL_MS,
    1_000,
    100,
    60_000,
    'OUTBOX_POLL_INTERVAL_MS',
  );
  const outboxBatchSize = parseBoundedInteger(
    config.OUTBOX_BATCH_SIZE,
    20,
    1,
    500,
    'OUTBOX_BATCH_SIZE',
  );
  const outboxMaxAttempts = parseBoundedInteger(
    config.OUTBOX_MAX_ATTEMPTS,
    10,
    1,
    100,
    'OUTBOX_MAX_ATTEMPTS',
  );
  const outboxLeaseMs = parseBoundedInteger(
    config.OUTBOX_LEASE_MS,
    60_000,
    1_000,
    600_000,
    'OUTBOX_LEASE_MS',
  );
  const outboxBaseBackoffMs = parseBoundedInteger(
    config.OUTBOX_BASE_BACKOFF_MS,
    1_000,
    100,
    60_000,
    'OUTBOX_BASE_BACKOFF_MS',
  );
  const outboxMaxBackoffMs = parseBoundedInteger(
    config.OUTBOX_MAX_BACKOFF_MS,
    60_000,
    100,
    3_600_000,
    'OUTBOX_MAX_BACKOFF_MS',
  );
  if (outboxBaseBackoffMs > outboxMaxBackoffMs) {
    throw new Error(
      'OUTBOX_BASE_BACKOFF_MS must not exceed OUTBOX_MAX_BACKOFF_MS',
    );
  }

  return {
    ...config,
    APP_PORT: String(port),
    APP_ENV: appEnvironment,
    KAFKA_CLIENT_ID: clientId,
    KAFKA_ORDER_EVENTS_TOPIC: topic,
    OUTBOX_POLL_INTERVAL_MS: String(outboxPollIntervalMs),
    OUTBOX_BATCH_SIZE: String(outboxBatchSize),
    OUTBOX_MAX_ATTEMPTS: String(outboxMaxAttempts),
    OUTBOX_LEASE_MS: String(outboxLeaseMs),
    OUTBOX_BASE_BACKOFF_MS: String(outboxBaseBackoffMs),
    OUTBOX_MAX_BACKOFF_MS: String(outboxMaxBackoffMs),
  };
}

function parseBoundedInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(
      `${name} must be an integer between ${minimum} and ${maximum}`,
    );
  }
  return parsed;
}
