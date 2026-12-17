import { existsSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../../src/db/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}

/**
 * Rebuilds the test database schema from the migrations before the run.
 * Refuses to touch any database whose name does not end in "_test".
 */
export default async function setup(project: TestProject) {
  const envFile = path.resolve(import.meta.dirname, '../../../../.env');
  if (!process.env.TEST_DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set (see .env.example)');
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to reset "${dbName}": TEST_DATABASE_URL must name a database ending in _test`,
    );
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS qa CASCADE');
    await client.query('DROP SCHEMA IF EXISTS los CASCADE');
    await client.query('DROP TABLE IF EXISTS public.pgmigrations');
  } finally {
    await client.end();
  }
  await runMigrations(url, 'up');
  project.provide('testDatabaseUrl', url);
}
