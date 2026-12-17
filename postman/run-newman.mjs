#!/usr/bin/env node
/**
 * Runs the Postman collection with Newman.
 *
 *   node postman/run-newman.mjs [dev|test]
 *
 * The admin password is read from NEWMAN_ADMIN_PASSWORD or SEED_USER_PASSWORD
 * and passed in memory; it is never written to the exported files. Only the CLI
 * and JUnit reporters are used: the JSON/HTML reporters would embed environment
 * values in the artifacts.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const newman = require('newman');

const here = dirname(fileURLToPath(import.meta.url));
const target = process.argv[2] ?? 'dev';
const envFile = { dev: 'FinTest_Dev', test: 'FinTest_Test' }[target];
if (!envFile) {
  console.error(`Unknown environment "${target}". Use dev or test.`);
  process.exit(2);
}
// Read the repository .env like the API and the Playwright suite do; variables
// already set in the shell (or by CI) take precedence.
const dotEnv = join(here, '..', '.env');
if (existsSync(dotEnv)) process.loadEnvFile(dotEnv);

const password = process.env.NEWMAN_ADMIN_PASSWORD ?? process.env.SEED_USER_PASSWORD;
if (!password) {
  console.error('Set NEWMAN_ADMIN_PASSWORD (or SEED_USER_PASSWORD) to the seeded admin password.');
  process.exit(2);
}
const outDir = join(here, '..', 'artifacts', 'newman');
mkdirSync(outDir, { recursive: true });

const envVar = [{ key: 'adminPassword', value: password }];
// NEWMAN_BASE_URL wins; otherwise the dev environment follows API_PORT when it is set.
const baseUrl =
  process.env.NEWMAN_BASE_URL ||
  (target === 'dev' && process.env.API_PORT ? `http://localhost:${process.env.API_PORT}` : '');
if (baseUrl) envVar.push({ key: 'baseUrl', value: baseUrl });

newman.run(
  {
    collection: join(here, 'FinTest_Loan_API_Collection.json'),
    environment: join(here, 'environments', `${envFile}.postman_environment.json`),
    envVar,
    reporters: ['cli', 'junit'],
    reporter: { junit: { export: join(outDir, `newman-${target}.xml`) } },
    timeoutRequest: 15000,
  },
  (err, summary) => {
    if (err) {
      console.error(err.message);
      process.exit(2);
    }
    const failures = summary.run.failures.length;
    process.stdout.write(`JUnit report: artifacts/newman/newman-${target}.xml\n`);
    process.exit(failures > 0 ? 1 : 0);
  },
);
