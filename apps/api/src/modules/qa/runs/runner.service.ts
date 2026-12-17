import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type pg from 'pg';
import type { Logger } from 'pino';
import { withTransaction } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../../los/auth/types.js';
import { addLog } from '../executions/executions.service.js';
import type { FaultService } from '../faults.js';
import { getScenario, SCENARIO_KEY_PATTERN } from '../registry/scenarios.js';
import { isUniqueViolation } from '../sql.js';
import { AUTOMATION_DIR } from './paths.js';
import { parseResults } from './playwrightResults.js';

export interface RunnerConfig {
  artifactsDir: string;
  timeoutMs: number;
  environment: string;
  /** Environment for the Playwright process. Built from an allowlist; never the API's secrets. */
  childEnv: Record<string, string>;
}

export interface RunnerDeps {
  pool: pg.Pool;
  logger: Logger;
  faults: FaultService;
  config: RunnerConfig;
}

/** Variables the test process may see. Database URLs, JWT and AI keys are never passed on. */
const PASSTHROUGH = ['PATH', 'HOME', 'LANG', 'TMPDIR', 'PLAYWRIGHT_BROWSERS_PATH', 'CI'];
const E2E_VARS = [
  'E2E_BASE_URL',
  'E2E_API_URL',
  'E2E_ADMIN_EMAIL',
  'E2E_ADMIN_PASSWORD',
  'E2E_QA_EMAIL',
  'E2E_QA_PASSWORD',
];

export function buildChildEnv(source: NodeJS.ProcessEnv, overrides: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const name of PASSTHROUGH) if (source[name]) out[name] = source[name]!;
  for (const name of E2E_VARS) if (source[name]) out[name] = source[name]!;
  // The seeded demo password doubles as the default E2E password (fictional users only).
  if (!out.E2E_ADMIN_PASSWORD && source.SEED_USER_PASSWORD)
    out.E2E_ADMIN_PASSWORD = source.SEED_USER_PASSWORD;
  if (!out.E2E_QA_PASSWORD && source.SEED_USER_PASSWORD)
    out.E2E_QA_PASSWORD = source.SEED_USER_PASSWORD;
  return { ...out, ...overrides };
}

/**
 * Builds the Playwright --grep pattern from scenario keys. Every key is
 * re-checked against the pattern and the registry, so nothing that reaches
 * the command line can come from user or AI input.
 */
export function buildGrep(keys: string[]): string {
  const safe = [...new Set(keys)].map((k) => {
    if (!SCENARIO_KEY_PATTERN.test(k) || !getScenario(k))
      throw new Error(`Refusing non-allowlisted scenario ${k}`);
    return k;
  });
  if (!safe.length) throw new Error('No scenarios to run');
  return `@(${safe.join('|')})(?![\\w-])`;
}

const RUN_FIELDS = `r.id, r.code, r.trigger, r.status, r.fault_flags AS "faultFlags", r.environment,
  r.exit_code AS "exitCode", r.error_message AS "errorMessage", r.report_dir AS "reportDir",
  r.started_at AS "startedAt", r.finished_at AS "finishedAt", r.created_at AS "createdAt",
  CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS "triggeredBy",
  (SELECT json_build_object(
     'total', count(*), 'passed', count(*) FILTER (WHERE e.status = 'PASSED'),
     'failed', count(*) FILTER (WHERE e.status = 'FAILED'), 'skipped', count(*) FILTER (WHERE e.status = 'SKIPPED'),
     'blocked', count(*) FILTER (WHERE e.status = 'BLOCKED'),
     'pending', count(*) FILTER (WHERE e.status IN ('PENDING', 'RUNNING')))
     FROM qa.test_executions e WHERE e.run_id = r.id) AS counts`;

export async function listRuns(pool: pg.Pool, limit = 50) {
  const { rows } = await pool.query(
    `SELECT ${RUN_FIELDS} FROM qa.test_runs r LEFT JOIN los.users u ON u.id = r.triggered_by
      ORDER BY r.created_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function findRun(pool: pg.Pool, id: string) {
  const { rows } = await pool.query(
    `SELECT ${RUN_FIELDS}, r.log_output AS "logOutput"
       FROM qa.test_runs r LEFT JOIN los.users u ON u.id = r.triggered_by WHERE r.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export interface StartRunInput {
  testCaseIds?: string[];
  all?: boolean;
  trigger: 'UI' | 'CLI' | 'CI';
}

/**
 * Queues an automated run of approved, allowlisted test cases. Cases without
 * an implemented scenario are reported back as manual-only and not executed.
 */
export async function createRun(deps: RunnerDeps, user: AuthUser | null, input: StartRunInput) {
  const { pool } = deps;
  const { rows: cases } = await pool.query<{
    id: string;
    code: string;
    status: string;
    version: number;
    expected_result: string;
    scenario_key: string | null;
    scenario_active: boolean | null;
  }>(
    `SELECT tc.id, tc.code, tc.status, tc.version, tc.expected_result, tc.scenario_key, s.is_active AS scenario_active
       FROM qa.test_cases tc LEFT JOIN qa.automation_scenarios s ON s.key = tc.scenario_key
      WHERE ($1::uuid[] IS NULL OR tc.id = ANY($1)) AND ($1::uuid[] IS NOT NULL OR tc.status = 'APPROVED')
      ORDER BY tc.code`,
    [input.all ? null : (input.testCaseIds ?? [])],
  );
  if (!input.all) {
    const found = new Set(cases.map((c) => c.id));
    const missing = (input.testCaseIds ?? []).filter((id) => !found.has(id));
    if (missing.length)
      throw new AppError(404, 'TEST_CASE_NOT_FOUND', 'Some test cases do not exist', { missing });
  }
  const notApproved = cases.filter((c) => c.status !== 'APPROVED');
  if (notApproved.length) {
    throw new AppError(409, 'TEST_CASE_NOT_APPROVED', 'Only approved test cases can be executed', {
      testCases: notApproved.map((c) => c.code),
    });
  }
  const runnable = cases.filter(
    (c) => c.scenario_key && c.scenario_active && getScenario(c.scenario_key),
  );
  const manualOnly = cases
    .filter((c) => !runnable.includes(c))
    .map((c) => ({ id: c.id, code: c.code }));
  if (!runnable.length) {
    throw new AppError(
      400,
      'NO_AUTOMATED_CASES',
      'None of the selected test cases has an automated scenario (Manual Only)',
      {
        manualOnly,
      },
    );
  }

  const faultFlags = deps.faults.allowed ? await deps.faults.active() : [];
  try {
    const runId = await withTransaction(pool, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO qa.test_runs (trigger, fault_flags, environment, triggered_by)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [input.trigger, JSON.stringify(faultFlags), deps.config.environment, user?.id ?? null],
      );
      const id = rows[0]!.id;
      for (const c of runnable) {
        await tx.query(
          `INSERT INTO qa.test_executions (run_id, test_case_id, test_case_version, execution_type, scenario_key,
             status, expected_result, executed_by)
           VALUES ($1, $2, $3, 'AUTOMATED', $4, 'PENDING', $5, $6)`,
          [id, c.id, c.version, c.scenario_key, c.expected_result, user?.id ?? null],
        );
      }
      return id;
    });
    return { runId, queued: runnable.length, manualOnly };
  } catch (err) {
    if (isUniqueViolation(err, 'test_runs_single_active_uq')) {
      throw new AppError(
        409,
        'RUN_IN_PROGRESS',
        'Another automated run is in progress. Wait for it to finish.',
      );
    }
    throw err;
  }
}

const MAX_LOG = 200_000;

/**
 * Executes a queued run: spawns Playwright (no shell, fixed arguments),
 * then records exactly what its JSON report says for each scenario.
 */
export async function executeRun(deps: RunnerDeps, runId: string): Promise<void> {
  const { pool, logger, config } = deps;
  const { rows: executions } = await pool.query<{ id: string; scenario_key: string }>(
    `SELECT id, scenario_key FROM qa.test_executions WHERE run_id = $1`,
    [runId],
  );
  const run = (
    await pool.query<{ code: string }>('SELECT code FROM qa.test_runs WHERE id = $1', [runId])
  ).rows[0]!;
  const runDir = path.join(config.artifactsDir, run.code);
  await mkdir(runDir, { recursive: true });
  await pool.query(
    `UPDATE qa.test_runs SET status = 'RUNNING', started_at = now(), report_dir = $2 WHERE id = $1`,
    [runId, run.code],
  );
  await pool.query(
    `UPDATE qa.test_executions SET status = 'RUNNING', updated_at = now() WHERE run_id = $1`,
    [runId],
  );

  let log = '';
  const append = (chunk: string) => {
    if (log.length < MAX_LOG) log += chunk.slice(0, MAX_LOG - log.length);
  };

  let exitCode: number | null = null;
  let spawnError: string | null = null;
  try {
    const grep = buildGrep(executions.map((e) => e.scenario_key));
    const cli = createRequire(path.join(AUTOMATION_DIR, 'package.json')).resolve(
      '@playwright/test/cli',
    );
    const args = [cli, 'test', '--grep', grep];
    append(`$ playwright test --grep "${grep}"\n`);
    exitCode = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd: AUTOMATION_DIR,
        env: { ...config.childEnv, PW_OUTPUT_DIR: runDir, FORCE_COLOR: '0' },
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => {
        append(`\n[runner] Timed out after ${config.timeoutMs} ms; stopping Playwright.\n`);
        child.kill('SIGTERM');
      }, config.timeoutMs);
      child.stdout.on('data', (d: Buffer) => append(d.toString()));
      child.stderr.on('data', (d: Buffer) => append(d.toString()));
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
  } catch (err) {
    spawnError = err instanceof Error ? err.message : String(err);
    append(`\n[runner] ${spawnError}\n`);
  }

  const reportFile = path.join(runDir, 'results.json');
  let results = new Map<
    string,
    ReturnType<typeof parseResults> extends Map<string, infer V> ? V : never
  >();
  let reportError: string | null = null;
  if (existsSync(reportFile)) {
    try {
      results = parseResults(JSON.parse(await readFile(reportFile, 'utf8')), runDir);
    } catch (err) {
      reportError = `Could not read the Playwright report: ${(err as Error).message}`;
    }
  } else if (!spawnError) {
    reportError = 'Playwright did not produce a results.json report';
  }

  for (const exe of executions) {
    const r = results.get(exe.scenario_key);
    if (!r) {
      // Not run, or the report is missing: never assume a result.
      const reason =
        spawnError ??
        reportError ??
        `Scenario ${exe.scenario_key} produced no result in the Playwright report`;
      await pool.query(
        `UPDATE qa.test_executions SET status = 'BLOCKED', error_message = $2, finished_at = now(), updated_at = now()
          WHERE id = $1`,
        [exe.id, reason],
      );
      await addLog(pool, exe.id, 'ERROR', reason);
      continue;
    }
    const actual =
      r.status === 'PASSED'
        ? `All assertions passed (${r.project} project, ${r.durationMs} ms).`
        : r.status === 'SKIPPED'
          ? 'Skipped by the test runner.'
          : (r.errorMessage?.split('\n')[0] ?? `Playwright status: ${r.playwrightStatus}`);
    await pool.query(
      `UPDATE qa.test_executions
          SET status = $2, actual_result = $3, error_message = $4, error_stack = $5, artifacts = $6,
              started_at = $7, finished_at = $8, duration_ms = $9, updated_at = now()
        WHERE id = $1`,
      [
        exe.id,
        r.status,
        actual,
        r.status === 'PASSED' ? null : r.errorMessage,
        r.errorStack,
        JSON.stringify(r.attachments),
        r.startedAt,
        r.finishedAt,
        r.durationMs,
      ],
    );
    await addLog(
      pool,
      exe.id,
      'INFO',
      `Playwright ${r.project} test "${r.title}" finished: ${r.playwrightStatus}`,
    );
    for (const line of r.stdout) await addLog(pool, exe.id, 'STDOUT', line.slice(0, 4000));
    for (const line of r.stderr) await addLog(pool, exe.id, 'STDERR', line.slice(0, 4000));
    if (r.errorMessage) await addLog(pool, exe.id, 'ERROR', r.errorMessage);
  }

  const status =
    spawnError || reportError || (exitCode !== 0 && exitCode !== 1) ? 'ERROR' : 'COMPLETED';
  await pool.query(
    `UPDATE qa.test_runs SET status = $2, exit_code = $3, error_message = $4, log_output = $5, finished_at = now()
      WHERE id = $1`,
    [runId, status, exitCode, spawnError ?? reportError, log],
  );
  logger.info({ runId, code: run.code, status, exitCode }, 'Automated run finished');
}

/** After a restart, runs that were in flight can never finish: record that honestly. */
export async function recoverStaleRuns(pool: pg.Pool): Promise<number> {
  const reason =
    'The runner stopped before this execution finished (server restart). Re-run to get a result.';
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `UPDATE qa.test_runs SET status = 'ERROR', error_message = $1, finished_at = now()
        WHERE status IN ('PENDING', 'RUNNING') RETURNING id`,
      [reason],
    );
    if (rows.length) {
      await tx.query(
        `UPDATE qa.test_executions SET status = 'BLOCKED', error_message = $2, finished_at = now(), updated_at = now()
          WHERE run_id = ANY($1) AND status IN ('PENDING', 'RUNNING')`,
        [rows.map((r) => r.id), reason],
      );
    }
    return rows.length;
  });
}

/** Queues and executes in the background; failures to execute are recorded on the run. */
export async function startRun(deps: RunnerDeps, user: AuthUser | null, input: StartRunInput) {
  const queued = await createRun(deps, user, input);
  void executeRun(deps, queued.runId).catch(async (err: unknown) => {
    deps.logger.error({ err, runId: queued.runId }, 'Automated run crashed');
    await recoverStaleRuns(deps.pool).catch(() => {});
  });
  return queued;
}
