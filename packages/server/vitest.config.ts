import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      ORDER_EXPIRATION_MS: '600000',
      SIMULATE_EMAIL_FAILURE_ONCE: 'false',
    },
  },
});