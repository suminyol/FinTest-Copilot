/* eslint-disable no-console -- this CLI reports results on stdout */
/**
 * Runs approved automated test cases from the command line (local or CI) and
 * stores the results exactly as the web UI does.
 *
 *   npm run qa:run -w @fintest/api -- --all [--trigger CI]
 *   npm run qa:run -w @fintest/api -- --cases TC-0001,TC-0007
 *
 * Exit code: 0 when every execution passed (or was skipped by the runner),
 * 1 when any failed or was blocked, 2 when the run itself could not complete.
 */
import { parseArgs } from 'node:util';
import pino from 'pino';
import { loadEnv } from '../../../config/env.js';
import { createPool } from '../../../db/pool.js';
import { createFaultService } from '../faults.js';
import { syncScenarios } from '../registry/scenarios.js';
import { DEFAULT_ARTIFACTS_DIR } from './paths.js';
import {
  buildChildEnv,
  createRun,
  executeRun,
  findRun,
  recoverStaleRuns,
} from './runner.service.js';

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      all: { type: 'boolean', default: false },
      cases: { type: 'string' },
      trigger: { type: 'string', default: 'CLI' },
    },
  });
  const env = loadEnv();
  if (env.NODE_ENV === 'production') {
    console.error('Refusing to run automated tests when NODE_ENV=production');
    return 2;
  }
  const trigger = values.trigger === 'CI' ? 'CI' : 'CLI';
  const logger = pino({ level: 'info' });
  const pool = createPool(env.DATABASE_URL);
  try {
    await syncScenarios(pool);
    await recoverStaleRuns(pool);
    let testCaseIds: string[] | undefined;
    if (!values.all) {
      const codes = (values.cases ?? '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      if (!codes.length) {
        console.error('Pass --all or --cases TC-0001,TC-0002');
        return 2;
      }
      const { rows } = await pool.query<{ id: string; code: string }>(
        'SELECT id, code FROM qa.test_cases WHERE code = ANY($1)',
        [codes],
      );
      const unknown = codes.filter((c) => !rows.some((r) => r.code === c));
      if (unknown.length) {
        console.error(`Unknown test cases: ${unknown.join(', ')}`);
        return 2;
      }
      testCaseIds = rows.map((r) => r.id);
    }
    const artifactsDir = env.ARTIFACTS_DIR || DEFAULT_ARTIFACTS_DIR;
    const deps = {
      pool,
      logger,
      faults: createFaultService(pool, env.ALLOW_FAULT_INJECTION),
      config: {
        artifactsDir,
        timeoutMs: env.RUNNER_TIMEOUT_MS,
        environment: `${env.NODE_ENV} (${env.E2E_BASE_URL}) via ${trigger}`,
        childEnv: buildChildEnv(process.env, {
          E2E_BASE_URL: env.E2E_BASE_URL,
          E2E_API_URL: env.E2E_API_URL,
          E2E_ADMIN_EMAIL: env.E2E_ADMIN_EMAIL,
        }),
      },
    };
    const queued = await createRun(
      deps,
      null,
      values.all ? { all: true, trigger } : { testCaseIds, trigger },
    );
    if (queued.manualOnly.length) {
      console.log(`Manual only (not executed): ${queued.manualOnly.map((c) => c.code).join(', ')}`);
    }
    console.log(`Running ${queued.queued} automated test case(s)...`);
    await executeRun(deps, queued.runId);

    const run = await findRun(pool, queued.runId);
    const { rows } = await pool.query<{
      code: string;
      tc: string;
      scenario_key: string;
      status: string;
      error_message: string | null;
    }>(
      `SELECT e.code, tc.code AS tc, e.scenario_key, e.status, e.error_message
         FROM qa.test_executions e JOIN qa.test_cases tc ON tc.id = e.test_case_id
        WHERE e.run_id = $1 ORDER BY tc.code`,
      [queued.runId],
    );
    console.log(`\n${run.code} ${run.status} (exit ${run.exitCode})`);
    for (const r of rows) {
      console.log(
        `  ${r.status.padEnd(8)} ${r.tc}  ${r.scenario_key}${r.error_message ? `  - ${r.error_message.split('\n')[0]!.slice(0, 120)}` : ''}`,
      );
    }
    const c = run.counts as Record<string, number>;
    console.log(
      `\nTotal ${c.total}: ${c.passed} passed, ${c.failed} failed, ${c.skipped} skipped, ${c.blocked} blocked`,
    );
    console.log(`Artifacts: ${artifactsDir}/${run.code}`);
    if (run.status !== 'COMPLETED') return 2;
    return (c.failed ?? 0) > 0 || (c.blocked ?? 0) > 0 ? 1 : 0;
  } finally {
    await pool.end();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err);
    process.exitCode = 2;
  },
);
