import type pg from 'pg';
import { withTransaction, type Queryable } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../../los/auth/types.js';
import type { ExecutionStatus, ListExecutionsQuery, RecordManualResultInput } from '../schemas.js';
import { dateRange, isUniqueViolation, SqlBuilder, type Page } from '../sql.js';

export interface Artifact {
  kind: 'screenshot' | 'trace' | 'video' | 'attachment';
  name: string;
  /** Path relative to the run's artifact directory. Served through a signed URL. */
  path: string;
  contentType: string;
}

export interface Execution {
  id: string;
  code: string;
  runId: string | null;
  runCode: string | null;
  testCase: {
    id: string;
    code: string;
    title: string;
    feature: string;
    priority: string;
    testType: string;
  };
  testCaseVersion: number;
  executionType: 'MANUAL' | 'AUTOMATED';
  scenarioKey: string | null;
  status: ExecutionStatus;
  expectedResult: string;
  actualResult: string | null;
  errorMessage: string | null;
  errorStack: string | null;
  artifacts: Artifact[];
  executedBy: { id: string; fullName: string } | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  defects: { id: string; code: string; status: string }[];
}

interface Row {
  id: string;
  code: string;
  run_id: string | null;
  run_code: string | null;
  test_case_id: string;
  tc_code: string;
  tc_title: string;
  tc_feature: string;
  tc_priority: string;
  tc_type: string;
  test_case_version: number;
  execution_type: 'MANUAL' | 'AUTOMATED';
  scenario_key: string | null;
  status: ExecutionStatus;
  expected_result: string;
  actual_result: string | null;
  error_message: string | null;
  error_stack: string | null;
  artifacts: Artifact[];
  executed_by: string | null;
  executor_name: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  duration_ms: number | null;
  created_at: Date;
  defects: { id: string; code: string; status: string }[];
}

export const SELECT_EXECUTION = `
  SELECT e.*, r.code AS run_code, tc.code AS tc_code, tc.title AS tc_title, tc.feature AS tc_feature,
         tc.priority AS tc_priority, tc.test_type AS tc_type, u.full_name AS executor_name,
         coalesce((SELECT json_agg(json_build_object('id', d.id, 'code', d.code, 'status', d.status) ORDER BY d.code)
                     FROM qa.defect_executions de JOIN qa.defects d ON d.id = de.defect_id
                    WHERE de.execution_id = e.id), '[]') AS defects
    FROM qa.test_executions e
    JOIN qa.test_cases tc ON tc.id = e.test_case_id
    LEFT JOIN qa.test_runs r ON r.id = e.run_id
    LEFT JOIN los.users u ON u.id = e.executed_by`;

export const toExecution = (r: Row): Execution => ({
  id: r.id,
  code: r.code,
  runId: r.run_id,
  runCode: r.run_code,
  testCase: {
    id: r.test_case_id,
    code: r.tc_code,
    title: r.tc_title,
    feature: r.tc_feature,
    priority: r.tc_priority,
    testType: r.tc_type,
  },
  testCaseVersion: r.test_case_version,
  executionType: r.execution_type,
  scenarioKey: r.scenario_key,
  status: r.status,
  expectedResult: r.expected_result,
  actualResult: r.actual_result,
  errorMessage: r.error_message,
  errorStack: r.error_stack,
  artifacts: r.artifacts,
  executedBy: r.executed_by ? { id: r.executed_by, fullName: r.executor_name ?? '' } : null,
  startedAt: r.started_at?.toISOString() ?? null,
  finishedAt: r.finished_at?.toISOString() ?? null,
  durationMs: r.duration_ms,
  createdAt: r.created_at.toISOString(),
  defects: r.defects,
});

const notFound = () => new AppError(404, 'EXECUTION_NOT_FOUND', 'Execution not found');

export async function findExecution(db: Queryable, id: string): Promise<Execution | null> {
  const { rows } = await db.query<Row>(`${SELECT_EXECUTION} WHERE e.id = $1`, [id]);
  return rows[0] ? toExecution(rows[0]) : null;
}

export async function getExecution(pool: pg.Pool, id: string) {
  const execution = await findExecution(pool, id);
  if (!execution) throw notFound();
  const logs = await pool.query(
    `SELECT id, level, message, created_at AS "createdAt" FROM qa.execution_logs
      WHERE execution_id = $1 ORDER BY id`,
    [id],
  );
  return { ...execution, logs: logs.rows };
}

export async function listExecutions(
  pool: pg.Pool,
  q: ListExecutionsQuery,
): Promise<Page<Execution>> {
  const sql = new SqlBuilder();
  if (q.status?.length) sql.where(`e.status = ANY(${sql.param(q.status)})`);
  if (q.executionType) sql.where(`e.execution_type = ${sql.param(q.executionType)}`);
  if (q.testCaseId) sql.where(`e.test_case_id = ${sql.param(q.testCaseId)}`);
  if (q.runId) sql.where(`e.run_id = ${sql.param(q.runId)}`);
  if (q.feature) sql.where(`tc.feature = ${sql.param(q.feature)}`);
  dateRange(sql, 'e.created_at', q.from, q.to);
  const count = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM qa.test_executions e JOIN qa.test_cases tc ON tc.id = e.test_case_id ${sql.whereSql}`,
    sql.params,
  );
  const limit = sql.param(q.pageSize);
  const offset = sql.param((q.page - 1) * q.pageSize);
  const { rows } = await pool.query<Row>(
    `${SELECT_EXECUTION} ${sql.whereSql} ORDER BY e.created_at DESC, e.code DESC LIMIT ${limit} OFFSET ${offset}`,
    sql.params,
  );
  return {
    items: rows.map(toExecution),
    total: count.rows[0]!.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function addLog(db: Queryable, executionId: string, level: string, message: string) {
  await db.query(
    `INSERT INTO qa.execution_logs (execution_id, level, message) VALUES ($1, $2, $3)`,
    [executionId, level, message],
  );
}

/** Starts a manual execution of an approved test case (status RUNNING). */
export async function startManualExecution(
  pool: pg.Pool,
  user: AuthUser,
  testCaseId: string,
): Promise<Execution> {
  try {
    const id = await withTransaction(pool, async (tx) => {
      const tc = await tx.query<{ status: string; version: number; expected_result: string }>(
        `SELECT status, version, expected_result FROM qa.test_cases WHERE id = $1 FOR SHARE`,
        [testCaseId],
      );
      if (!tc.rows[0]) throw new AppError(404, 'TEST_CASE_NOT_FOUND', 'Test case not found');
      if (tc.rows[0].status !== 'APPROVED')
        throw new AppError(
          409,
          'TEST_CASE_NOT_APPROVED',
          'Only approved test cases can be executed',
        );
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO qa.test_executions (test_case_id, test_case_version, execution_type, status,
           expected_result, executed_by, started_at)
         VALUES ($1, $2, 'MANUAL', 'RUNNING', $3, $4, now()) RETURNING id`,
        [testCaseId, tc.rows[0].version, tc.rows[0].expected_result, user.id],
      );
      await addLog(tx, rows[0]!.id, 'INFO', `Manual execution started by ${user.fullName}`);
      return rows[0]!.id;
    });
    return (await findExecution(pool, id))!;
  } catch (err) {
    if (isUniqueViolation(err, 'test_executions_manual_active_uq')) {
      throw new AppError(
        409,
        'EXECUTION_IN_PROGRESS',
        'A manual execution of this test case is already in progress',
      );
    }
    throw err;
  }
}

/**
 * Records the outcome of a manual execution. The tester attests the result;
 * it can be recorded only once, and only while the execution is RUNNING.
 */
export async function recordManualResult(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  input: RecordManualResultInput,
): Promise<Execution> {
  await withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ execution_type: string; status: string }>(
      `SELECT execution_type, status FROM qa.test_executions WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const current = rows[0];
    if (!current) throw notFound();
    if (current.execution_type !== 'MANUAL')
      throw new AppError(
        409,
        'AUTOMATED_EXECUTION',
        'Automated results come only from the test runner',
      );
    if (current.status !== 'RUNNING')
      throw new AppError(
        409,
        'EXECUTION_ALREADY_RECORDED',
        `This execution is already ${current.status}`,
      );
    await tx.query(
      `UPDATE qa.test_executions
          SET status = $2, actual_result = $3, error_message = $4, finished_at = now(),
              duration_ms = (extract(epoch FROM (now() - started_at)) * 1000)::int, updated_at = now()
        WHERE id = $1`,
      [id, input.status, input.actualResult, input.errorMessage ?? null],
    );
    await addLog(tx, id, 'INFO', `Result recorded as ${input.status} by ${user.fullName}`);
    if (input.notes) await addLog(tx, id, 'INFO', `Notes: ${input.notes}`);
  });
  return (await findExecution(pool, id))!;
}

/** History of a test case: all its executions, newest first. */
export async function executionHistory(pool: pg.Pool, testCaseId: string, limit = 50) {
  const { rows } = await pool.query<Row>(
    `${SELECT_EXECUTION} WHERE e.test_case_id = $1 ORDER BY e.created_at DESC LIMIT $2`,
    [testCaseId, limit],
  );
  return rows.map(toExecution);
}
