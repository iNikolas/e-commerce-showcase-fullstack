import { config } from 'dotenv';
import path from 'node:path';

config({ path: path.resolve(__dirname, '../../../../.env') });

function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3000',
  databaseUrl: required('DATABASE_URL'),
  redisHost: process.env.REDIS_HOST ?? 'localhost',
  redisPort: Number(process.env.REDIS_PORT ?? 6379),
  redisDb: Number(process.env.REDIS_DB ?? 0),
  orderExpirationMs: Number(process.env.ORDER_EXPIRATION_MS ?? 600_000),
  simulateEmailFailureOnce: process.env.SIMULATE_EMAIL_FAILURE_ONCE === 'true',
};
