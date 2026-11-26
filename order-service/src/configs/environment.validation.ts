import type { Environment } from './environment.types.js';
import {
  APPLICATION_ENVIRONMENTS,
  CONFIG_DEFAULTS,
  CONFIG_KEYS,
} from './configuration.constants.js';

const allowedEnvironments = new Set<string>(
  Object.values(APPLICATION_ENVIRONMENTS),
);

export function validateEnvironment(config: Environment): Environment {
  const port = Number(config[CONFIG_KEYS.APP_PORT] ?? CONFIG_DEFAULTS.APP_PORT);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `${CONFIG_KEYS.APP_PORT} must be an integer between 1 and 65535`,
    );
  }
  const consumerHealthPort = parseBoundedInteger(
    config[CONFIG_KEYS.CONSUMER_HEALTH_PORT],
    CONFIG_DEFAULTS.CONSUMER_HEALTH_PORT,
    1,
    65_535,
    CONFIG_KEYS.CONSUMER_HEALTH_PORT,
  );
  const shutdownGracePeriodMs = parseBoundedInteger(
    config[CONFIG_KEYS.SHUTDOWN_GRACE_PERIOD_MS],
    CONFIG_DEFAULTS.SHUTDOWN_GRACE_PERIOD_MS,
    1_000,
    300_000,
    CONFIG_KEYS.SHUTDOWN_GRACE_PERIOD_MS,
  );
  const httpRequestTimeoutMs = parseBoundedInteger(
    config[CONFIG_KEYS.HTTP_REQUEST_TIMEOUT_MS],
    CONFIG_DEFAULTS.HTTP_REQUEST_TIMEOUT_MS,
    1_000,
    120_000,
    CONFIG_KEYS.HTTP_REQUEST_TIMEOUT_MS,
  );
  const consumerLagPollIntervalMs = parseBoundedInteger(
    config[CONFIG_KEYS.CONSUMER_LAG_POLL_INTERVAL_MS],
    CONFIG_DEFAULTS.CONSUMER_LAG_POLL_INTERVAL_MS,
    1_000,
    120_000,
    CONFIG_KEYS.CONSUMER_LAG_POLL_INTERVAL_MS,
  );

  const appEnvironment =
    config[CONFIG_KEYS.APP_ENV] ?? APPLICATION_ENVIRONMENTS.DEVELOPMENT;
  if (!allowedEnvironments.has(appEnvironment)) {
    throw new Error(
      `${CONFIG_KEYS.APP_ENV} must be development, test, or production`,
    );
  }

  const databaseUrl = config[CONFIG_KEYS.DATABASE_URL];
  if (!databaseUrl) {
    throw new Error(`${CONFIG_KEYS.DATABASE_URL} is required`);
  }
  try {
    const parsedDatabaseUrl = new URL(databaseUrl);
    if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)) {
      throw new Error();
    }
  } catch {
    throw new Error(
      `${CONFIG_KEYS.DATABASE_URL} must be a valid PostgreSQL connection URL`,
    );
  }

  const brokers = (config[CONFIG_KEYS.KAFKA_BROKERS] ?? '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
  if (brokers.length === 0) {
    throw new Error(
      `${CONFIG_KEYS.KAFKA_BROKERS} must contain at least one host:port`,
    );
  }
  for (const broker of brokers) {
    try {
      const parsedBroker = new URL(`tcp://${broker}`);
      if (!parsedBroker.hostname || !parsedBroker.port) throw new Error();
    } catch {
      throw new Error(`Invalid Kafka broker address: ${broker}`);
    }
  }

  const clientId =
    config[CONFIG_KEYS.KAFKA_CLIENT_ID] ?? CONFIG_DEFAULTS.KAFKA_CLIENT_ID;
  if (!clientId.trim()) {
    throw new Error(`${CONFIG_KEYS.KAFKA_CLIENT_ID} must not be empty`);
  }

  const topic =
    config[CONFIG_KEYS.KAFKA_ORDER_EVENTS_TOPIC] ??
    CONFIG_DEFAULTS.KAFKA_ORDER_EVENTS_TOPIC;
  if (
    !/^[a-zA-Z0-9._-]{1,249}$/.test(topic) ||
    topic === '.' ||
    topic === '..'
  ) {
    throw new Error(
      `${CONFIG_KEYS.KAFKA_ORDER_EVENTS_TOPIC} must be a valid Kafka topic name`,
    );
  }
  const consumerGroupId =
    config[CONFIG_KEYS.KAFKA_CONSUMER_GROUP_ID] ??
    CONFIG_DEFAULTS.KAFKA_CONSUMER_GROUP_ID;
  if (!consumerGroupId.trim() || consumerGroupId.length > 255) {
    throw new Error(
      `${CONFIG_KEYS.KAFKA_CONSUMER_GROUP_ID} must contain 1 to 255 characters`,
    );
  }
  const deadLetterTopic =
    config[CONFIG_KEYS.KAFKA_ORDER_EVENTS_DLQ_TOPIC] ??
    `${topic}${CONFIG_DEFAULTS.KAFKA_ORDER_EVENTS_DLQ_SUFFIX}`;
  if (
    !/^[a-zA-Z0-9._-]{1,249}$/.test(deadLetterTopic) ||
    deadLetterTopic === '.' ||
    deadLetterTopic === '..'
  ) {
    throw new Error(
      `${CONFIG_KEYS.KAFKA_ORDER_EVENTS_DLQ_TOPIC} must be a valid Kafka topic name`,
    );
  }
  const mockApiBaseUrl =
    config[CONFIG_KEYS.MOCK_API_BASE_URL] ?? CONFIG_DEFAULTS.MOCK_API_BASE_URL;
  try {
    const parsedMockUrl = new URL(mockApiBaseUrl);
    if (!['http:', 'https:'].includes(parsedMockUrl.protocol))
      throw new Error();
  } catch {
    throw new Error(
      `${CONFIG_KEYS.MOCK_API_BASE_URL} must be a valid HTTP or HTTPS URL`,
    );
  }
  const mockApiTimeoutMs = parseBoundedInteger(
    config[CONFIG_KEYS.MOCK_API_TIMEOUT_MS],
    CONFIG_DEFAULTS.MOCK_API_TIMEOUT_MS,
    100,
    120_000,
    CONFIG_KEYS.MOCK_API_TIMEOUT_MS,
  );
  const consumerMaxAttempts = parseBoundedInteger(
    config[CONFIG_KEYS.CONSUMER_MAX_ATTEMPTS],
    CONFIG_DEFAULTS.CONSUMER_MAX_ATTEMPTS,
    1,
    20,
    CONFIG_KEYS.CONSUMER_MAX_ATTEMPTS,
  );
  const consumerRetryBaseDelayMs = parseBoundedInteger(
    config[CONFIG_KEYS.CONSUMER_RETRY_BASE_DELAY_MS],
    CONFIG_DEFAULTS.CONSUMER_RETRY_BASE_DELAY_MS,
    50,
    60_000,
    CONFIG_KEYS.CONSUMER_RETRY_BASE_DELAY_MS,
  );
  const consumerRetryMaxDelayMs = parseBoundedInteger(
    config[CONFIG_KEYS.CONSUMER_RETRY_MAX_DELAY_MS],
    CONFIG_DEFAULTS.CONSUMER_RETRY_MAX_DELAY_MS,
    50,
    300_000,
    CONFIG_KEYS.CONSUMER_RETRY_MAX_DELAY_MS,
  );
  if (consumerRetryBaseDelayMs > consumerRetryMaxDelayMs) {
    throw new Error(
      `${CONFIG_KEYS.CONSUMER_RETRY_BASE_DELAY_MS} must not exceed ${CONFIG_KEYS.CONSUMER_RETRY_MAX_DELAY_MS}`,
    );
  }

  const outboxPollIntervalMs = parseBoundedInteger(
    config[CONFIG_KEYS.OUTBOX_POLL_INTERVAL_MS],
    CONFIG_DEFAULTS.OUTBOX_POLL_INTERVAL_MS,
    100,
    60_000,
    CONFIG_KEYS.OUTBOX_POLL_INTERVAL_MS,
  );
  const outboxBatchSize = parseBoundedInteger(
    config[CONFIG_KEYS.OUTBOX_BATCH_SIZE],
    CONFIG_DEFAULTS.OUTBOX_BATCH_SIZE,
    1,
    500,
    CONFIG_KEYS.OUTBOX_BATCH_SIZE,
  );
  const outboxMaxAttempts = parseBoundedInteger(
    config[CONFIG_KEYS.OUTBOX_MAX_ATTEMPTS],
    CONFIG_DEFAULTS.OUTBOX_MAX_ATTEMPTS,
    1,
    100,
    CONFIG_KEYS.OUTBOX_MAX_ATTEMPTS,
  );
  const outboxLeaseMs = parseBoundedInteger(
    config[CONFIG_KEYS.OUTBOX_LEASE_MS],
    CONFIG_DEFAULTS.OUTBOX_LEASE_MS,
    1_000,
    600_000,
    CONFIG_KEYS.OUTBOX_LEASE_MS,
  );
  const outboxBaseBackoffMs = parseBoundedInteger(
    config[CONFIG_KEYS.OUTBOX_BASE_BACKOFF_MS],
    CONFIG_DEFAULTS.OUTBOX_BASE_BACKOFF_MS,
    100,
    60_000,
    CONFIG_KEYS.OUTBOX_BASE_BACKOFF_MS,
  );
  const outboxMaxBackoffMs = parseBoundedInteger(
    config[CONFIG_KEYS.OUTBOX_MAX_BACKOFF_MS],
    CONFIG_DEFAULTS.OUTBOX_MAX_BACKOFF_MS,
    100,
    3_600_000,
    CONFIG_KEYS.OUTBOX_MAX_BACKOFF_MS,
  );
  if (outboxBaseBackoffMs > outboxMaxBackoffMs) {
    throw new Error(
      `${CONFIG_KEYS.OUTBOX_BASE_BACKOFF_MS} must not exceed ${CONFIG_KEYS.OUTBOX_MAX_BACKOFF_MS}`,
    );
  }

  return {
    ...config,
    [CONFIG_KEYS.APP_PORT]: String(port),
    [CONFIG_KEYS.CONSUMER_HEALTH_PORT]: String(consumerHealthPort),
    [CONFIG_KEYS.SHUTDOWN_GRACE_PERIOD_MS]: String(shutdownGracePeriodMs),
    [CONFIG_KEYS.HTTP_REQUEST_TIMEOUT_MS]: String(httpRequestTimeoutMs),
    [CONFIG_KEYS.CONSUMER_LAG_POLL_INTERVAL_MS]: String(
      consumerLagPollIntervalMs,
    ),
    [CONFIG_KEYS.APP_ENV]: appEnvironment,
    [CONFIG_KEYS.KAFKA_CLIENT_ID]: clientId,
    [CONFIG_KEYS.KAFKA_ORDER_EVENTS_TOPIC]: topic,
    [CONFIG_KEYS.KAFKA_CONSUMER_GROUP_ID]: consumerGroupId,
    [CONFIG_KEYS.KAFKA_ORDER_EVENTS_DLQ_TOPIC]: deadLetterTopic,
    [CONFIG_KEYS.MOCK_API_BASE_URL]: mockApiBaseUrl.replace(/\/$/, ''),
    [CONFIG_KEYS.MOCK_API_TIMEOUT_MS]: String(mockApiTimeoutMs),
    [CONFIG_KEYS.CONSUMER_MAX_ATTEMPTS]: String(consumerMaxAttempts),
    [CONFIG_KEYS.CONSUMER_RETRY_BASE_DELAY_MS]: String(
      consumerRetryBaseDelayMs,
    ),
    [CONFIG_KEYS.CONSUMER_RETRY_MAX_DELAY_MS]: String(consumerRetryMaxDelayMs),
    [CONFIG_KEYS.OUTBOX_POLL_INTERVAL_MS]: String(outboxPollIntervalMs),
    [CONFIG_KEYS.OUTBOX_BATCH_SIZE]: String(outboxBatchSize),
    [CONFIG_KEYS.OUTBOX_MAX_ATTEMPTS]: String(outboxMaxAttempts),
    [CONFIG_KEYS.OUTBOX_LEASE_MS]: String(outboxLeaseMs),
    [CONFIG_KEYS.OUTBOX_BASE_BACKOFF_MS]: String(outboxBaseBackoffMs),
    [CONFIG_KEYS.OUTBOX_MAX_BACKOFF_MS]: String(outboxMaxBackoffMs),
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
