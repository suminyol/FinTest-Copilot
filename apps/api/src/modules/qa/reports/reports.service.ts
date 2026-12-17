import type pg from 'pg';
import type { ReportFilter } from '../schemas.js';
import { SqlBuilder } from '../sql.js';
import { SELECT_EXECUTION, toExecution, type Execution } from '../executions/executions.service.js';

/**
 * All report figures are computed from stored records at request time.
 * Nothing is estimated or filled in: an empty database gives zeros.
 */

/** Conditions on test cases (feature, type, priority) shared by every query. */
function testCaseFilter(sql: SqlBuilder, f: ReportFilter, alias = 'tc') {
  if (f.feature) sql.where(`${alias}.feature = ${sql.param(f.feature)}`);
  if (f.testType?.length) sql.where(`${alias}.test_type = ANY(${sql.param(f.testType)})`);
  if (f.priority?.length) sql.where(`${alias}.priority = ANY(${sql.param(f.priority)})`);
}

function executionFilter(sql: SqlBuilder, f: ReportFilter) {
  testCaseFilter(sql, f);
  if (f.status?.length) sql.where(`e.status = ANY(${sql.param(f.status)})`);
  if (f.executionType) sql.where(`e.execution_type = ${sql.param(f.executionType)}`);
  if (f.from) sql.where(`e.created_at >= ${sql.param(f.from)}::date`);
  if (f.to) sql.where(`e.created_at < (${sql.param(f.to)}::date + 1)`);
}

function defectFilter(sql: SqlBuilder, f: ReportFilter) {
  if (f.feature) sql.where(`d.feature = ${sql.param(f.feature)}`);
  if (f.severity?.length) sql.where(`d.severity = ANY(${sql.param(f.severity)})`);
  if (f.from) sql.where(`d.created_at >= ${sql.param(f.from)}::date`);
  if (f.to) sql.where(`d.created_at < (${sql.param(f.to)}::date + 1)`);
}

const pct = (part: number, whole: number) =>
  whole === 0 ? null : Math.round((part / whole) * 1000) / 10;

export interface ReportSummary {
  generatedAt: string;
  filters: ReportFilter;
  testCases: {
    total: number;
    approved: number;
    draft: number;
    rejected: number;
    archived: number;
    automated: number;
    manualOnly: number;
    executed: number;
  };
  executions: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    blocked: number;
    running: number;
    pending: number;
    manual: number;
    automated: number;
    /** passed / (passed + failed), in percent; null when nothing has a pass/fail result. */
    passRate: number | null;
  };
  defects: {
    total: number;
    open: number;
    closed: number;
    bySeverity: Record<string, number>;
    byStatus: Record<string, number>;
  };
  coverageByFeature: {
    feature: string;
    approved: number;
    automated: number;
    executed: number;
    lastPassed: number;
    lastFailed: number;
    notRun: number;
    coverage: number | null;
  }[];
  trend: { date: string; passed: number; failed: number; skipped: number; blocked: number }[];
  recentExecutions: Execution[];
  recentDefects: {
    id: string;
    code: string;
    title: string;
    severity: string;
    status: string;
    createdAt: string;
  }[];
  recentRuns: {
    id: string;
    code: string;
    status: string;
    trigger: string;
    createdAt: string;
    passed: number;
    failed: number;
    total: number;
  }[];
}

export async function getSummary(pool: pg.Pool, f: ReportFilter): Promise<ReportSummary> {
  // Test cases (status filter here means execution status, so it is not applied).
  const tcSql = new SqlBuilder();
  testCaseFilter(tcSql, f);
  const tc = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE tc.status = 'APPROVED')::int AS approved,
            count(*) FILTER (WHERE tc.status = 'DRAFT')::int AS draft,
            count(*) FILTER (WHERE tc.status = 'REJECTED')::int AS rejected,
            count(*) FILTER (WHERE tc.status = 'ARCHIVED')::int AS archived,
            count(*) FILTER (WHERE tc.status = 'APPROVED' AND s.is_active)::int AS automated,
            count(*) FILTER (WHERE tc.status = 'APPROVED' AND s.is_active IS NOT TRUE)::int AS manual_only
       FROM qa.test_cases tc LEFT JOIN qa.automation_scenarios s ON s.key = tc.scenario_key ${tcSql.whereSql}`,
    tcSql.params,
  );

  const exSql = new SqlBuilder();
  executionFilter(exSql, f);
  const ex = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE e.status = 'PASSED')::int AS passed,
            count(*) FILTER (WHERE e.status = 'FAILED')::int AS failed,
            count(*) FILTER (WHERE e.status = 'SKIPPED')::int AS skipped,
            count(*) FILTER (WHERE e.status = 'BLOCKED')::int AS blocked,
            count(*) FILTER (WHERE e.status = 'RUNNING')::int AS running,
            count(*) FILTER (WHERE e.status = 'PENDING')::int AS pending,
            count(*) FILTER (WHERE e.execution_type = 'MANUAL')::int AS manual,
            count(*) FILTER (WHERE e.execution_type = 'AUTOMATED')::int AS automated,
            count(DISTINCT e.test_case_id) FILTER (WHERE e.status IN ('PASSED','FAILED','SKIPPED','BLOCKED'))::int AS executed_cases
       FROM qa.test_executions e JOIN qa.test_cases tc ON tc.id = e.test_case_id ${exSql.whereSql}`,
    exSql.params,
  );
  const e = ex.rows[0];

  const dSql = new SqlBuilder();
  defectFilter(dSql, f);
  const def = await pool.query<{ severity: string; status: string; n: number }>(
    `SELECT d.severity, d.status, count(*)::int AS n FROM qa.defects d ${dSql.whereSql} GROUP BY 1, 2`,
    dSql.params,
  );
  const bySeverity: Record<string, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  const byStatus: Record<string, number> = {};
  let open = 0;
  let closed = 0;
  for (const r of def.rows) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + r.n;
    if (r.status === 'CLOSED') closed += r.n;
    else {
      open += r.n;
      bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + r.n;
    }
  }

  // Coverage: approved cases per feature, and the outcome of each one's latest final execution.
  const covSql = new SqlBuilder();
  covSql.where(`tc.status = 'APPROVED'`);
  testCaseFilter(covSql, f);
  const dateCond: string[] = [];
  if (f.from) dateCond.push(`e.created_at >= ${covSql.param(f.from)}::date`);
  if (f.to) dateCond.push(`e.created_at < (${covSql.param(f.to)}::date + 1)`);
  if (f.executionType) dateCond.push(`e.execution_type = ${covSql.param(f.executionType)}`);
  const cov = await pool.query(
    `SELECT tc.feature, count(*)::int AS approved,
            count(*) FILTER (WHERE s.is_active)::int AS automated,
            count(last.status)::int AS executed,
            count(*) FILTER (WHERE last.status = 'PASSED')::int AS last_passed,
            count(*) FILTER (WHERE last.status = 'FAILED')::int AS last_failed
       FROM qa.test_cases tc
       LEFT JOIN qa.automation_scenarios s ON s.key = tc.scenario_key
       LEFT JOIN LATERAL (
         SELECT e.status FROM qa.test_executions e
          WHERE e.test_case_id = tc.id AND e.status IN ('PASSED','FAILED','SKIPPED','BLOCKED')
          ${dateCond.map((c) => `AND ${c}`).join(' ')}
          ORDER BY e.finished_at DESC NULLS LAST LIMIT 1) last ON true
      ${covSql.whereSql}
      GROUP BY tc.feature ORDER BY tc.feature`,
    covSql.params,
  );

  // Daily trend; defaults to the last 30 days.
  const trSql = new SqlBuilder();
  executionFilter(trSql, f);
  trSql.where(`e.status IN ('PASSED','FAILED','SKIPPED','BLOCKED')`);
  if (!f.from) trSql.where(`e.finished_at >= now() - interval '30 days'`);
  const trend = await pool.query(
    `SELECT to_char(date_trunc('day', e.finished_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
            count(*) FILTER (WHERE e.status = 'PASSED')::int AS passed,
            count(*) FILTER (WHERE e.status = 'FAILED')::int AS failed,
            count(*) FILTER (WHERE e.status = 'SKIPPED')::int AS skipped,
            count(*) FILTER (WHERE e.status = 'BLOCKED')::int AS blocked
       FROM qa.test_executions e JOIN qa.test_cases tc ON tc.id = e.test_case_id ${trSql.whereSql}
      GROUP BY 1 ORDER BY 1`,
    trSql.params,
  );

  const recentSql = new SqlBuilder();
  executionFilter(recentSql, f);
  const recent = await pool.query(
    `${SELECT_EXECUTION} ${recentSql.whereSql} ORDER BY e.created_at DESC LIMIT 8`,
    recentSql.params,
  );
  const rdSql = new SqlBuilder();
  defectFilter(rdSql, f);
  const recentDefects = await pool.query(
    `SELECT d.id, d.code, d.title, d.severity, d.status, d.created_at AS "createdAt"
       FROM qa.defects d ${rdSql.whereSql} ORDER BY d.created_at DESC LIMIT 8`,
    rdSql.params,
  );
  const runs = await pool.query(
    `SELECT r.id, r.code, r.status, r.trigger, r.created_at AS "createdAt",
            count(e.id) FILTER (WHERE e.status = 'PASSED')::int AS passed,
            count(e.id) FILTER (WHERE e.status = 'FAILED')::int AS failed,
            count(e.id)::int AS total
       FROM qa.test_runs r LEFT JOIN qa.test_executions e ON e.run_id = r.id
      GROUP BY r.id ORDER BY r.created_at DESC LIMIT 5`,
  );

  const t = tc.rows[0];
  return {
    generatedAt: new Date().toISOString(),
    filters: f,
    testCases: {
      total: t.total,
      approved: t.approved,
      draft: t.draft,
      rejected: t.rejected,
      archived: t.archived,
      automated: t.automated,
      manualOnly: t.manual_only,
      executed: e.executed_cases,
    },
    executions: {
      total: e.total,
      passed: e.passed,
      failed: e.failed,
      skipped: e.skipped,
      blocked: e.blocked,
      running: e.running,
      pending: e.pending,
      manual: e.manual,
      automated: e.automated,
      passRate: pct(e.passed, e.passed + e.failed),
    },
    defects: { total: open + closed, open, closed, bySeverity, byStatus },
    coverageByFeature: cov.rows.map((r) => ({
      feature: r.feature,
      approved: r.approved,
      automated: r.automated,
      executed: r.executed,
      lastPassed: r.last_passed,
      lastFailed: r.last_failed,
      notRun: r.approved - r.executed,
      coverage: pct(r.executed, r.approved),
    })),
    trend: trend.rows,
    recentExecutions: recent.rows.map(toExecution),
    recentDefects: recentDefects.rows,
    recentRuns: runs.rows,
  };
}

/** Executions matching the filter, oldest first, for CSV export. */
export async function executionsForExport(pool: pg.Pool, f: ReportFilter, limit = 10_000) {
  const sql = new SqlBuilder();
  executionFilter(sql, f);
  const { rows } = await pool.query(
    `${SELECT_EXECUTION} ${sql.whereSql} ORDER BY e.created_at, e.code LIMIT ${sql.param(limit)}`,
    sql.params,
  );
  return rows.map(toExecution);
}

/**
 * CSV cell: quoted, with quotes doubled. Cells starting with = + - @ (or tab/CR)
 * are prefixed with ' so spreadsheet apps do not evaluate them as formulas.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function executionsCsv(executions: Execution[]): string {
  const header = [
    'Execution ID',
    'Run',
    'Test Case',
    'Title',
    'Feature',
    'Priority',
    'Test Type',
    'Execution Type',
    'Scenario Key',
    'Status',
    'Started At',
    'Finished At',
    'Duration (ms)',
    'Expected Result',
    'Actual Result',
    'Error',
    'Executed By',
    'Linked Defects',
  ];
  const lines = executions.map((e) =>
    [
      e.code,
      e.runCode,
      e.testCase.code,
      e.testCase.title,
      e.testCase.feature,
      e.testCase.priority,
      e.testCase.testType,
      e.executionType,
      e.scenarioKey,
      e.status,
      e.startedAt,
      e.finishedAt,
      e.durationMs,
      e.expectedResult,
      e.actualResult,
      e.errorMessage,
      e.executedBy?.fullName,
      e.defects.map((d) => d.code).join(' '),
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n';
}
