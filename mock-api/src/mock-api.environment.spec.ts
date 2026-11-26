import { describe, expect, it } from 'vitest';
import { validateMockApiEnvironment } from './mock-api.environment.js';

describe('validateMockApiEnvironment', () => {
  it('defaults to a local mock with failures disabled', () => {
    expect(validateMockApiEnvironment({})).toMatchObject({
      MOCK_API_PORT: '3001',
      MOCK_API_FAILURE_MODE: 'none',
      MOCK_API_TRANSIENT_FAILURES: '1',
    });
  });

  it('rejects unsupported modes and invalid failure counts', () => {
    expect(() =>
      validateMockApiEnvironment({ MOCK_API_FAILURE_MODE: 'timeout' }),
    ).toThrow('MOCK_API_FAILURE_MODE');
    expect(() =>
      validateMockApiEnvironment({ MOCK_API_TRANSIENT_FAILURES: '-1' }),
    ).toThrow('MOCK_API_TRANSIENT_FAILURES');
  });
});
