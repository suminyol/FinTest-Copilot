import type pg from 'pg';
import { withTransaction, type Queryable } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../../los/auth/types.js';
import { can } from '../permissions.js';
import { isSupportedScenario } from '../registry/scenarios.js';
import type {
  CreateTestCaseInput,
  ListTestCasesQuery,
  Priority,
  TestCaseStatus,
  TestType,
  UpdateTestCaseInput,
} from '../schemas.js';
import { likePattern, SqlBuilder, type Page } from '../sql.js';

export interface TestCase {
  id: string;
  code: string;
  title: string;
  description: string;
  feature: string;
  objective: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  priority: Priority;
  testType: TestType;
  automationEligible: boolean;
  scenarioKey: string | null;
  /** True when the case is linked to an active allowlisted automation scenario. */
  automated: boolean;
  status: TestCaseStatus;
  source: 'MANUAL' | 'AI';
  generationId: string | null;
  reviewNote: string | null;
  reviewedBy: { id: string; fullName: string } | null;
  reviewedAt: string | null;
  version: number;
  createdBy: { id: string; fullName: string };
  createdAt: string;
  updatedAt: string;
  lastExecution: { id: string; code: string; status: string; finishedAt: string | null } | null;
}

interface Row {
  id: string;
  code: string;
  title: string;
  description: string;
  feature: string;
  objective: string;
  preconditions: string;
  steps: string[];
  test_data: string;
  expected_result: string;
  priority: Priority;
  test_type: TestType;
  automation_eligible: boolean;
  scenario_key: string | null;
  scenario_active: boolean | null;
  status: TestCaseStatus;
  source: 'MANUAL' | 'AI';
  generation_id: string | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: Date | null;
  version: number;
  created_by: string;
  creator_name: string;
  created_at: Date;
  updated_at: Date;
  last_exec: { id: string; code: string; status: string; finished_at: string | null } | null;
}

export const SELECT_TEST_CASE = `
  SELECT tc.*, s.is_active AS scenario_active,
         cu.full_name AS creator_name, ru.full_name AS reviewer_name,
         (SELECT json_build_object('id', e.id, 'code', e.code, 'status', e.status, 'finished_at', e.finished_at)
            FROM qa.test_executions e WHERE e.test_case_id = tc.id
           ORDER BY e.created_at DESC LIMIT 1) AS last_exec
    FROM qa.test_cases tc
    JOIN los.users cu ON cu.id = tc.created_by
    LEFT JOIN los.users ru ON ru.id = tc.reviewed_by
    LEFT JOIN qa.automation_scenarios s ON s.key = tc.scenario_key`;

export const toTestCase = (r: Row): TestCase => ({
  id: r.id,
  code: r.code,
  title: r.title,
  description: r.description,
  feature: r.feature,
  objective: r.objective,
  preconditions: r.preconditions,
  steps: r.steps,
  testData: r.test_data,
  expectedResult: r.expected_result,
  priority: r.priority,
  testType: r.test_type,
  automationEligible: r.automation_eligible,
  scenarioKey: r.scenario_key,
  automated: !!r.scenario_key && r.scenario_active === true,
  status: r.status,
  source: r.source,
  generationId: r.generation_id,
  reviewNote: r.review_note,
  reviewedBy: r.reviewed_by ? { id: r.reviewed_by, fullName: r.reviewer_name ?? '' } : null,
  reviewedAt: r.reviewed_at?.toISOString() ?? null,
  version: r.version,
  createdBy: { id: r.created_by, fullName: r.creator_name },
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  lastExecution: r.last_exec
    ? {
        id: r.last_exec.id,
        code: r.last_exec.code,
        status: r.last_exec.status,
        finishedAt: r.last_exec.finished_at,
      }
    : null,
});

export const testCaseNotFound = () =>
  new AppError(404, 'TEST_CASE_NOT_FOUND', 'Test case not found');

/** Users without draft access (VIEWER) only ever see approved test cases. */
const visibleStatuses = (user: AuthUser): TestCaseStatus[] | null =>
  can(user.role, 'testcases:read-drafts') ? null : ['APPROVED'];

export async function findTestCase(db: Queryable, id: string): Promise<TestCase | null> {
  const { rows } = await db.query<Row>(`${SELECT_TEST_CASE} WHERE tc.id = $1`, [id]);
  return rows[0] ? toTestCase(rows[0]) : null;
}

export async function getTestCase(pool: pg.Pool, user: AuthUser, id: string): Promise<TestCase> {
  const tc = await findTestCase(pool, id);
  const allowed = visibleStatuses(user);
  if (!tc || (allowed && !allowed.includes(tc.status))) throw testCaseNotFound();
  return tc;
}

export async function listTestCases(
  pool: pg.Pool,
  user: AuthUser,
  q: ListTestCasesQuery,
): Promise<Page<TestCase>> {
  const sql = new SqlBuilder();
  const allowed = visibleStatuses(user);
  const statuses = q.status?.length ? q.status : null;
  if (allowed) sql.where(`tc.status = ANY(${sql.param(allowed)})`);
  if (statuses) sql.where(`tc.status = ANY(${sql.param(statuses)})`);
  else if (!allowed) sql.where(`tc.status <> 'ARCHIVED'`);
  if (q.q) {
    const p = sql.param(likePattern(q.q));
    sql.where(`(tc.title ILIKE ${p} OR tc.code ILIKE ${p} OR tc.objective ILIKE ${p})`);
  }
  if (q.feature) sql.where(`tc.feature = ${sql.param(q.feature)}`);
  if (q.priority?.length) sql.where(`tc.priority = ANY(${sql.param(q.priority)})`);
  if (q.testType?.length) sql.where(`tc.test_type = ANY(${sql.param(q.testType)})`);
  if (q.source) sql.where(`tc.source = ${sql.param(q.source)}`);
  if (q.automated !== undefined)
    sql.where(
      q.automated ? `s.is_active IS TRUE` : `(tc.scenario_key IS NULL OR s.is_active IS NOT TRUE)`,
    );

  const count = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM qa.test_cases tc
       LEFT JOIN qa.automation_scenarios s ON s.key = tc.scenario_key ${sql.whereSql}`,
    sql.params,
  );
  const limit = sql.param(q.pageSize);
  const offset = sql.param((q.page - 1) * q.pageSize);
  const { rows } = await pool.query<Row>(
    `${SELECT_TEST_CASE} ${sql.whereSql}
      ORDER BY tc.feature, tc.code LIMIT ${limit} OFFSET ${offset}`,
    sql.params,
  );
  return {
    items: rows.map(toTestCase),
    total: count.rows[0]!.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/** Test case counts per feature and status, for grouping in the UI. */
export async function featureSummary(pool: pg.Pool, user: AuthUser) {
  const allowed = visibleStatuses(user);
  const { rows } = await pool.query<{
    feature: string;
    total: number;
    approved: number;
    draft: number;
    automated: number;
  }>(
    `SELECT tc.feature, count(*)::int AS total,
            count(*) FILTER (WHERE tc.status = 'APPROVED')::int AS approved,
            count(*) FILTER (WHERE tc.status = 'DRAFT')::int AS draft,
            count(*) FILTER (WHERE s.is_active)::int AS automated
       FROM qa.test_cases tc LEFT JOIN qa.automation_scenarios s ON s.key = tc.scenario_key
      WHERE tc.status <> 'ARCHIVED' AND ($1::text[] IS NULL OR tc.status = ANY($1))
      GROUP BY tc.feature ORDER BY tc.feature`,
    [allowed],
  );
  return rows;
}

function assertScenario(key: string | null | undefined) {
  if (key && !isSupportedScenario(key)) {
    throw new AppError(
      400,
      'UNSUPPORTED_SCENARIO',
      `Scenario ${key} is not in the automation registry`,
      {
        scenarioKey: key,
      },
    );
  }
}

async function writeRevision(db: Queryable, id: string, action: string, userId: string) {
  const tc = await findTestCase(db, id);
  await db.query(
    `INSERT INTO qa.test_case_revisions (test_case_id, version, action, snapshot, changed_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, tc!.version, action, JSON.stringify({ ...tc, lastExecution: undefined }), userId],
  );
}

export async function createTestCase(
  pool: pg.Pool,
  user: AuthUser,
  input: CreateTestCaseInput,
): Promise<TestCase> {
  assertScenario(input.scenarioKey);
  const id = await withTransaction(pool, async (tx) => {
    if (input.generationId) {
      const gen = await tx.query(
        `SELECT 1 FROM qa.ai_generations WHERE id = $1 AND status = 'SUCCEEDED'`,
        [input.generationId],
      );
      if (!gen.rowCount)
        throw new AppError(
          400,
          'GENERATION_NOT_FOUND',
          'AI generation not found or not successful',
        );
    }
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO qa.test_cases (title, description, feature, objective, preconditions, steps, test_data,
         expected_result, priority, test_type, automation_eligible, scenario_key, source, generation_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [
        input.title,
        input.description,
        input.feature,
        input.objective,
        input.preconditions,
        JSON.stringify(input.steps),
        input.testData,
        input.expectedResult,
        input.priority,
        input.testType,
        input.automationEligible,
        input.scenarioKey,
        input.generationId ? 'AI' : 'MANUAL',
        input.generationId ?? null,
        user.id,
      ],
    );
    await writeRevision(tx, rows[0]!.id, 'CREATED', user.id);
    return rows[0]!.id;
  });
  return (await findTestCase(pool, id))!;
}

const COLUMN: Record<string, string> = {
  title: 'title',
  description: 'description',
  feature: 'feature',
  objective: 'objective',
  preconditions: 'preconditions',
  steps: 'steps',
  testData: 'test_data',
  expectedResult: 'expected_result',
  priority: 'priority',
  testType: 'test_type',
  automationEligible: 'automation_eligible',
  scenarioKey: 'scenario_key',
};

async function lockTestCase(tx: pg.PoolClient, id: string) {
  const { rows } = await tx.query<{
    status: TestCaseStatus;
    version: number;
    automation_eligible: boolean;
    scenario_key: string | null;
  }>(
    `SELECT status, version, automation_eligible, scenario_key FROM qa.test_cases WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw testCaseNotFound();
  return rows[0];
}

/**
 * Edits a test case. Editing an approved case sends it back to DRAFT, because
 * the approved content has changed and must be reviewed again.
 */
export async function updateTestCase(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  input: UpdateTestCaseInput,
): Promise<TestCase> {
  assertScenario(input.scenarioKey);
  await withTransaction(pool, async (tx) => {
    const current = await lockTestCase(tx, id);
    if (current.status === 'ARCHIVED')
      throw new AppError(409, 'TEST_CASE_ARCHIVED', 'Archived test cases cannot be edited');
    if (current.version !== input.version) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'The test case was changed by someone else. Reload and try again.',
        {
          currentVersion: current.version,
        },
      );
    }
    const eligible = input.automationEligible ?? current.automation_eligible;
    let scenario = input.scenarioKey !== undefined ? input.scenarioKey : current.scenario_key;
    if (!eligible) {
      if (input.scenarioKey)
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'A scenario key requires automation eligibility',
        );
      scenario = null;
    }
    const sql = new SqlBuilder();
    const sets: string[] = [];
    for (const [field, column] of Object.entries(COLUMN)) {
      const value = (input as Record<string, unknown>)[field];
      if (value === undefined || field === 'scenarioKey') continue;
      sets.push(`${column} = ${sql.param(field === 'steps' ? JSON.stringify(value) : value)}`);
    }
    sets.push(`scenario_key = ${sql.param(scenario)}`);
    if (current.status !== 'DRAFT') {
      sets.push(
        `status = 'DRAFT'`,
        'reviewed_by = NULL',
        'reviewed_at = NULL',
        'review_note = NULL',
      );
    }
    sets.push('version = version + 1', `updated_by = ${sql.param(user.id)}`, 'updated_at = now()');
    await tx.query(
      `UPDATE qa.test_cases SET ${sets.join(', ')} WHERE id = ${sql.param(id)}`,
      sql.params,
    );
    await writeRevision(tx, id, 'UPDATED', user.id);
  });
  return (await findTestCase(pool, id))!;
}

async function review(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  to: 'APPROVED' | 'REJECTED',
  note: string | null,
): Promise<TestCase> {
  await withTransaction(pool, async (tx) => {
    const current = await lockTestCase(tx, id);
    if (current.status !== 'DRAFT') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Only DRAFT test cases can be reviewed (this one is ${current.status})`,
      );
    }
    if (to === 'APPROVED' && current.scenario_key) {
      const s = await tx.query(
        `SELECT 1 FROM qa.automation_scenarios WHERE key = $1 AND is_active`,
        [current.scenario_key],
      );
      if (!s.rowCount)
        throw new AppError(
          409,
          'UNSUPPORTED_SCENARIO',
          `Scenario ${current.scenario_key} is not active in the registry`,
        );
    }
    await tx.query(
      `UPDATE qa.test_cases SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now(),
              updated_by = $4, updated_at = now() WHERE id = $1`,
      [id, to, note, user.id],
    );
    await writeRevision(tx, id, to, user.id);
  });
  return (await findTestCase(pool, id))!;
}

export const approveTestCase = (pool: pg.Pool, user: AuthUser, id: string, note?: string) =>
  review(pool, user, id, 'APPROVED', note ?? null);
export const rejectTestCase = (pool: pg.Pool, user: AuthUser, id: string, note: string) =>
  review(pool, user, id, 'REJECTED', note);

export async function archiveTestCase(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
): Promise<TestCase> {
  await withTransaction(pool, async (tx) => {
    const current = await lockTestCase(tx, id);
    if (current.status === 'ARCHIVED')
      throw new AppError(409, 'TEST_CASE_ARCHIVED', 'Already archived');
    await tx.query(
      `UPDATE qa.test_cases SET status = 'ARCHIVED', updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, user.id],
    );
    await writeRevision(tx, id, 'ARCHIVED', user.id);
  });
  return (await findTestCase(pool, id))!;
}

/** Restores an archived case as a DRAFT, which must be approved again before execution. */
export async function restoreTestCase(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
): Promise<TestCase> {
  await withTransaction(pool, async (tx) => {
    const current = await lockTestCase(tx, id);
    if (current.status !== 'ARCHIVED')
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Only archived test cases can be restored',
      );
    await tx.query(
      `UPDATE qa.test_cases SET status = 'DRAFT', reviewed_by = NULL, reviewed_at = NULL, review_note = NULL,
              version = version + 1, updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, user.id],
    );
    await writeRevision(tx, id, 'RESTORED', user.id);
  });
  return (await findTestCase(pool, id))!;
}

/**
 * Permanently deletes a test case. Only allowed when it has never been
 * executed and has no defects, so no execution history is ever lost;
 * otherwise archive it instead.
 */
export async function deleteTestCase(pool: pg.Pool, id: string): Promise<void> {
  await withTransaction(pool, async (tx) => {
    await lockTestCase(tx, id);
    const used = await tx.query(
      `SELECT (SELECT count(*) FROM qa.test_executions WHERE test_case_id = $1)
            + (SELECT count(*) FROM qa.defects WHERE test_case_id = $1) AS n`,
      [id],
    );
    if (Number(used.rows[0].n) > 0) {
      throw new AppError(
        409,
        'TEST_CASE_IN_USE',
        'This test case has executions or defects. Archive it instead.',
      );
    }
    await tx.query('DELETE FROM qa.test_cases WHERE id = $1', [id]);
  });
}

export async function listRevisions(pool: pg.Pool, id: string) {
  const { rows } = await pool.query(
    `SELECT r.id, r.version, r.action, r.snapshot, r.changed_at AS "changedAt",
            json_build_object('id', u.id, 'fullName', u.full_name) AS "changedBy"
       FROM qa.test_case_revisions r JOIN los.users u ON u.id = r.changed_by
      WHERE r.test_case_id = $1 ORDER BY r.id DESC`,
    [id],
  );
  return rows;
}
