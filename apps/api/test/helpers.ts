import { pino } from 'pino';
import type { DatabaseHealth } from '../src/db/pool.js';

export const silentLogger = pino({ level: 'silent' });

export const healthyDb: DatabaseHealth = { ping: async () => {} };

export const failingDb: DatabaseHealth = {
  ping: async () => {
    throw new Error('connection refused');
  },
};

export const validEnv = {
  NODE_ENV: 'test',
  API_PORT: '4001',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'http://localhost:5173, http://127.0.0.1:5173',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/fintest_test',
  JWT_SECRET: 'x'.repeat(32),
};
