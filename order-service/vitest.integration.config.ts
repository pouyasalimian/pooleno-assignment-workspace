import { defineConfig } from 'vitest/config';
import { config as loadEnvironment } from 'dotenv';

loadEnvironment({ path: '.env.test', override: false });

export default defineConfig({
  test: {
    globals: true,
    include: ['test/integration/**/*.integration.test.ts'],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
