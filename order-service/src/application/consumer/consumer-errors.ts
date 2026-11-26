export class PermanentOrderEventError extends Error {
  constructor(
    message: string,
    readonly eventId?: string,
    readonly eventType = 'INVALID_EVENT',
  ) {
    super(message);
    this.name = 'PermanentOrderEventError';
  }
}

export class PermanentExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentExecutionError';
  }
}

export class TransientExecutionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TransientExecutionError';
  }
}

/** KafkaJS treats this error as retriable, restarting from the committed offset. */
export class RetryableConsumerError extends Error {
  readonly retriable = true;

  constructor(
    message: string,
    readonly attempts: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RetryableConsumerError';
  }
}
