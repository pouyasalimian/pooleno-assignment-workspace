import { defineConfig } from 'vitest/config';
import { config as loadEnvironment } from 'dotenv';

loadEnvironment({ path: '.env.test', override: false });

export default defineConfig({
  test: {
    globals: true,
    include: ['test/e2e/**/*.e2e.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
