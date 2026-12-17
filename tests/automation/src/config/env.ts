import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Environment configuration for the automation suite. Values come from
 * environment variables (CI secrets or the repository .env); nothing is
 * hardcoded except local defaults that point at a developer machine.
 */
const envFile = path.resolve(import.meta.dirname, '../../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

function required(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`${name} must be set for the automation suite (see .env.example)`);
  return value;
}

export const env = {
  baseUrl: process.env.E2E_BASE_URL || 'http://localhost:5173',
  /** Defaults to the API_PORT the API listens on (4000 when unset). */
  apiUrl: process.env.E2E_API_URL || `http://localhost:${process.env.API_PORT || 4000}`,
  /** Seeded admin used where a test needs an admin decision. */
  adminEmail: process.env.E2E_ADMIN_EMAIL || 'neha.kapoor@fintest.test',
  get adminPassword() {
    return required('E2E_ADMIN_PASSWORD', process.env.SEED_USER_PASSWORD);
  },
  /** Seeded QA engineer used by the database-integrity scenario. */
  qaEmail: process.env.E2E_QA_EMAIL || 'sana.qureshi@fintest.test',
  get qaPassword() {
    return required('E2E_QA_PASSWORD', process.env.SEED_USER_PASSWORD);
  },
};
