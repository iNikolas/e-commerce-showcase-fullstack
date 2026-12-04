import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.pg-spec.ts'],
    fileParallelism: false,
    testTimeout: 15_000,
    env: {
      ORDER_EXPIRATION_MS: '600000',
      SIMULATE_EMAIL_FAILURE_ONCE: 'false',
    },
  },
});
