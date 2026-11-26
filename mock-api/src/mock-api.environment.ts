export type MockFailureMode = 'none' | 'transient' | 'permanent';

type Environment = Record<string, string | undefined>;

export function validateMockApiEnvironment(config: Environment): Environment {
  const port = parseInteger(
    config.MOCK_API_PORT,
    3001,
    1,
    65_535,
    'MOCK_API_PORT',
  );
  const mode = config.MOCK_API_FAILURE_MODE ?? 'none';
  if (!['none', 'transient', 'permanent'].includes(mode)) {
    throw new Error(
      'MOCK_API_FAILURE_MODE must be none, transient, or permanent',
    );
  }
  const transientFailures = parseInteger(
    config.MOCK_API_TRANSIENT_FAILURES,
    1,
    0,
    1_000,
    'MOCK_API_TRANSIENT_FAILURES',
  );
  return {
    ...config,
    MOCK_API_PORT: String(port),
    MOCK_API_FAILURE_MODE: mode,
    MOCK_API_TRANSIENT_FAILURES: String(transientFailures),
  };
}

function parseInteger(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}
