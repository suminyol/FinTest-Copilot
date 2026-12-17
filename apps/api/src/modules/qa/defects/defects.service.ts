import type pg from 'pg';
import { withTransaction, type Queryable } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../../los/auth/types.js';
import type {
  CreateDefectInput,
  DefectStatus,
  ListDefectsQuery,
  UpdateDefectInput,
} from '../schemas.js';
import { dateRange, isUniqueViolation, likePattern, SqlBuilder, type Page } from '../sql.js';

/**
 * Defect lifecycle. NEW/OPEN can also be closed directly (not a defect,
 * duplicate, cannot reproduce), which requires a note.
 */
export const DEFECT_TRANSITIONS: Record<DefectStatus, DefectStatus[]> = {
  NEW: ['ASSIGNED', 'OPEN', 'CLOSED'],
  ASSIGNED: ['OPEN', 'IN_PROGRESS'],
  OPEN: ['ASSIGNED', 'IN_PROGRESS', 'CLOSED'],
  IN_PROGRESS: ['FIXED'],
  FIXED: ['RETEST'],
  RETEST: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['ASSIGNED', 'IN_PROGRESS'],
};

const NOTE_REQUIRED = (from: DefectStatus, to: DefectStatus) =>
  to === 'REOPENED' || (to === 'CLOSED' && from !== 'RETEST');

export interface Defect {
  id: string;
  code: string;
  title: string;
  description: string;
  feature: string;
  testCase: { id: string; code: string; title: string } | null;
  executionId: string | null;
  executionCode: string | null;
  preconditions: string;
  stepsToReproduce: string;
  expectedResult: string;
  actualResult: string;
  environment: string;
  severity: string;
  priority: string;
  status: DefectStatus;
  assignee: { id: string; fullName: string } | null;
  reporter: { id: string; fullName: string };
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  linkedExecutionCount: number;
  allowedTransitions: DefectStatus[];
}

interface Row {
  id: string;
  code: string;
  title: string;
  description: string;
  feature: string;
  test_case_id: string | null;
  tc_code: string | null;
  tc_title: string | null;
  execution_id: string | null;
  exe_code: string | null;
  preconditions: string;
  steps_to_reproduce: string;
  expected_result: string;
  actual_result: string;
  environment: string;
  severity: string;
  priority: string;
  status: DefectStatus;
  assignee_id: string | null;
  assignee_name: string | null;
  reporter_id: string;
  reporter_name: string;
  closed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  linked: number;
}

const SELECT_DEFECT = `
  SELECT d.*, tc.code AS tc_code, tc.title AS tc_title, e.code AS exe_code,
         au.full_name AS assignee_name, ru.full_name AS reporter_name,
         (SELECT count(*)::int FROM qa.defect_executions de WHERE de.defect_id = d.id) AS linked
    FROM qa.defects d
    LEFT JOIN qa.test_cases tc ON tc.id = d.test_case_id
    LEFT JOIN qa.test_executions e ON e.id = d.execution_id
    LEFT JOIN los.users au ON au.id = d.assignee_id
    JOIN los.users ru ON ru.id = d.reporter_id`;

const toDefect = (r: Row): Defect => ({
  id: r.id,
  code: r.code,
  title: r.title,
  description: r.description,
  feature: r.feature,
  testCase: r.test_case_id ? { id: r.test_case_id, code: r.tc_code!, title: r.tc_title! } : null,
  executionId: r.execution_id,
  executionCode: r.exe_code,
  preconditions: r.preconditions,
  stepsToReproduce: r.steps_to_reproduce,
  expectedResult: r.expected_result,
  actualResult: r.actual_result,
  environment: r.environment,
  severity: r.severity,
  priority: r.priority,
  status: r.status,
  assignee: r.assignee_id ? { id: r.assignee_id, fullName: r.assignee_name ?? '' } : null,
  reporter: { id: r.reporter_id, fullName: r.reporter_name },
  closedAt: r.closed_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  linkedExecutionCount: r.linked,
  allowedTransitions: DEFECT_TRANSITIONS[r.status],
});

const notFound = () => new AppError(404, 'DEFECT_NOT_FOUND', 'Defect not found');

export async function findDefect(db: Queryable, id: string): Promise<Defect | null> {
  const { rows } = await db.query<Row>(`${SELECT_DEFECT} WHERE d.id = $1`, [id]);
  return rows[0] ? toDefect(rows[0]) : null;
}

export async function getDefect(pool: pg.Pool, id: string) {
  const defect = await findDefect(pool, id);
  if (!defect) throw notFound();
  const [history, executions] = await Promise.all([
    pool.query(
      `SELECT h.id, h.action, h.field,
              -- Assignee changes store user ids; show names instead.
              coalesce(fu.full_name, h.from_value) AS "fromValue",
              coalesce(tu.full_name, h.to_value) AS "toValue", h.note,
              h.changed_at AS "changedAt", json_build_object('id', u.id, 'fullName', u.full_name) AS "changedBy"
         FROM qa.defect_history h JOIN los.users u ON u.id = h.changed_by
         LEFT JOIN los.users fu ON h.field = 'assignee' AND fu.id::text = h.from_value
         LEFT JOIN los.users tu ON h.field = 'assignee' AND tu.id::text = h.to_value
        WHERE h.defect_id = $1 ORDER BY h.id`,
      [id],
    ),
    pool.query(
      `SELECT e.id, e.code, e.status, e.execution_type AS "executionType", e.error_message AS "errorMessage",
              e.finished_at AS "finishedAt", r.code AS "runCode", de.linked_at AS "linkedAt"
         FROM qa.defect_executions de
         JOIN qa.test_executions e ON e.id = de.execution_id
         LEFT JOIN qa.test_runs r ON r.id = e.run_id
        WHERE de.defect_id = $1 ORDER BY de.linked_at DESC`,
      [id],
    ),
  ]);
  return { ...defect, history: history.rows, executions: executions.rows };
}

export async function listDefects(pool: pg.Pool, q: ListDefectsQuery): Promise<Page<Defect>> {
  const sql = new SqlBuilder();
  if (q.q) {
    const p = sql.param(likePattern(q.q));
    sql.where(`(d.title ILIKE ${p} OR d.code ILIKE ${p} OR d.description ILIKE ${p})`);
  }
  if (q.status?.length) sql.where(`d.status = ANY(${sql.param(q.status)})`);
  if (q.severity?.length) sql.where(`d.severity = ANY(${sql.param(q.severity)})`);
  if (q.priority?.length) sql.where(`d.priority = ANY(${sql.param(q.priority)})`);
  if (q.feature) sql.where(`d.feature = ${sql.param(q.feature)}`);
  if (q.assigneeId) sql.where(`d.assignee_id = ${sql.param(q.assigneeId)}`);
  if (q.testCaseId) sql.where(`d.test_case_id = ${sql.param(q.testCaseId)}`);
  dateRange(sql, 'd.created_at', q.from, q.to);
  const count = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM qa.defects d ${sql.whereSql}`,
    sql.params,
  );
  const limit = sql.param(q.pageSize);
  const offset = sql.param((q.page - 1) * q.pageSize);
  const { rows } = await pool.query<Row>(
    `${SELECT_DEFECT} ${sql.whereSql} ORDER BY d.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    sql.params,
  );
  return { items: rows.map(toDefect), total: count.rows[0]!.n, page: q.page, pageSize: q.pageSize };
}

async function history(
  db: Queryable,
  defectId: string,
  userId: string,
  entry: {
    action: string;
    field?: string;
    from?: string | null;
    to?: string | null;
    note?: string | null;
  },
) {
  await db.query(
    `INSERT INTO qa.defect_history (defect_id, action, field, from_value, to_value, note, changed_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      defectId,
      entry.action,
      entry.field ?? null,
      entry.from ?? null,
      entry.to ?? null,
      entry.note ?? null,
      userId,
    ],
  );
}

async function assertAssignable(db: Queryable, userId: string) {
  const { rows } = await db.query<{ role: string; is_active: boolean }>(
    'SELECT role, is_active FROM los.users WHERE id = $1',
    [userId],
  );
  const u = rows[0];
  if (!u || !u.is_active || !['ADMIN', 'QA_ENGINEER'].includes(u.role)) {
    throw new AppError(
      400,
      'INVALID_ASSIGNEE',
      'Defects can only be assigned to active admins or QA engineers',
    );
  }
}

async function failedExecution(db: Queryable, executionId: string) {
  const { rows } = await db.query<{ test_case_id: string; status: string }>(
    'SELECT test_case_id, status FROM qa.test_executions WHERE id = $1',
    [executionId],
  );
  if (!rows[0]) throw new AppError(404, 'EXECUTION_NOT_FOUND', 'Execution not found');
  if (rows[0].status !== 'FAILED')
    throw new AppError(
      409,
      'EXECUTION_NOT_FAILED',
      'Only failed executions can be linked to a defect',
    );
  return rows[0];
}

async function activeDefectFor(db: Queryable, testCaseId: string) {
  const { rows } = await db.query<{ id: string; code: string; status: string }>(
    `SELECT id, code, status FROM qa.defects WHERE test_case_id = $1 AND status <> 'CLOSED'`,
    [testCaseId],
  );
  return rows[0] ?? null;
}

const duplicateError = (existing: { id: string; code: string; status: string }) =>
  new AppError(
    409,
    'DUPLICATE_DEFECT',
    `${existing.code} is already open for this test case. Link the failure to it instead.`,
    { defectId: existing.id, code: existing.code, status: existing.status },
  );

/**
 * Creates a defect. When it comes from a failed execution, the test case is
 * taken from the execution. A test case can have only one active defect: a
 * repeated failure is linked to the existing one (see linkExecution), which
 * keeps the full failure history without duplicate defects.
 */
export async function createDefect(
  pool: pg.Pool,
  user: AuthUser,
  input: CreateDefectInput,
): Promise<Defect> {
  try {
    const id = await withTransaction(pool, async (tx) => {
      let testCaseId = input.testCaseId ?? null;
      if (input.executionId) {
        const exe = await failedExecution(tx, input.executionId);
        if (testCaseId && testCaseId !== exe.test_case_id)
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'The execution belongs to a different test case',
          );
        testCaseId = exe.test_case_id;
      } else if (testCaseId) {
        const tc = await tx.query('SELECT 1 FROM qa.test_cases WHERE id = $1', [testCaseId]);
        if (!tc.rowCount) throw new AppError(404, 'TEST_CASE_NOT_FOUND', 'Test case not found');
      }
      if (testCaseId) {
        const existing = await activeDefectFor(tx, testCaseId);
        if (existing) throw duplicateError(existing);
      }
      if (input.assigneeId) await assertAssignable(tx, input.assigneeId);
      const status: DefectStatus = input.assigneeId ? 'ASSIGNED' : 'NEW';
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO qa.defects (title, description, feature, test_case_id, execution_id, preconditions,
           steps_to_reproduce, expected_result, actual_result, environment, severity, priority, status,
           assignee_id, reporter_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          input.title,
          input.description,
          input.feature,
          testCaseId,
          input.executionId ?? null,
          input.preconditions,
          input.stepsToReproduce,
          input.expectedResult,
          input.actualResult,
          input.environment,
          input.severity,
          input.priority,
          status,
          input.assigneeId ?? null,
          user.id,
        ],
      );
      const defectId = rows[0]!.id;
      await history(tx, defectId, user.id, { action: 'CREATED', field: 'status', to: status });
      if (input.executionId) {
        await tx.query(
          'INSERT INTO qa.defect_executions (defect_id, execution_id, linked_by) VALUES ($1, $2, $3)',
          [defectId, input.executionId, user.id],
        );
      }
      return defectId;
    });
    return (await findDefect(pool, id))!;
  } catch (err) {
    if (isUniqueViolation(err, 'defects_one_active_per_case_uq') && input.testCaseId) {
      const existing = await activeDefectFor(pool, input.testCaseId);
      if (existing) throw duplicateError(existing);
    }
    throw err;
  }
}

const FIELD_COLUMNS: Record<keyof UpdateDefectInput, string> = {
  title: 'title',
  description: 'description',
  feature: 'feature',
  preconditions: 'preconditions',
  stepsToReproduce: 'steps_to_reproduce',
  expectedResult: 'expected_result',
  actualResult: 'actual_result',
  environment: 'environment',
  severity: 'severity',
  priority: 'priority',
};

async function lockDefect(tx: Queryable, id: string) {
  const { rows } = await tx.query<
    Record<string, unknown> & {
      status: DefectStatus;
      assignee_id: string | null;
      test_case_id: string | null;
    }
  >('SELECT * FROM qa.defects WHERE id = $1 FOR UPDATE', [id]);
  if (!rows[0]) throw notFound();
  return rows[0];
}

export async function updateDefect(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  input: UpdateDefectInput,
) {
  await withTransaction(pool, async (tx) => {
    const current = await lockDefect(tx, id);
    const sql = new SqlBuilder();
    const sets: string[] = [];
    for (const [field, column] of Object.entries(FIELD_COLUMNS)) {
      const value = input[field as keyof UpdateDefectInput];
      if (value === undefined || value === current[column]) continue;
      sets.push(`${column} = ${sql.param(value)}`);
      // Long text fields are recorded without their values to keep history readable.
      const short = ['severity', 'priority', 'feature', 'title', 'environment'].includes(field);
      await history(tx, id, user.id, {
        action: 'UPDATED',
        field,
        from: short ? String(current[column]) : null,
        to: short ? String(value) : null,
      });
    }
    if (!sets.length) return;
    sets.push('updated_at = now()');
    await tx.query(
      `UPDATE qa.defects SET ${sets.join(', ')} WHERE id = ${sql.param(id)}`,
      sql.params,
    );
  });
  return getDefect(pool, id);
}

export async function transitionDefect(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  input: { to: DefectStatus; note?: string; assigneeId?: string },
) {
  try {
    await withTransaction(pool, async (tx) => {
      const current = await lockDefect(tx, id);
      const from = current.status;
      if (!DEFECT_TRANSITIONS[from].includes(input.to)) {
        throw new AppError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Cannot move a defect from ${from} to ${input.to}`,
          {
            allowed: DEFECT_TRANSITIONS[from],
          },
        );
      }
      if (NOTE_REQUIRED(from, input.to) && !input.note) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `A note is required to move a defect to ${input.to}`,
        );
      }
      let assignee = current.assignee_id;
      if (input.assigneeId && input.assigneeId !== assignee) {
        await assertAssignable(tx, input.assigneeId);
        await history(tx, id, user.id, {
          action: 'ASSIGNED',
          field: 'assignee',
          from: assignee,
          to: input.assigneeId,
        });
        assignee = input.assigneeId;
      }
      if (input.to === 'ASSIGNED' && !assignee) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Choose an assignee to move the defect to ASSIGNED',
        );
      }
      await tx.query(
        `UPDATE qa.defects SET status = $2, assignee_id = $3,
                closed_at = CASE WHEN $2 = 'CLOSED' THEN now() ELSE NULL END, updated_at = now()
          WHERE id = $1`,
        [id, input.to, assignee],
      );
      await history(tx, id, user.id, {
        action: 'STATUS_CHANGED',
        field: 'status',
        from,
        to: input.to,
        note: input.note,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err, 'defects_one_active_per_case_uq')) {
      throw new AppError(
        409,
        'DUPLICATE_DEFECT',
        'Another defect is already open for this test case, so this one cannot be reopened',
      );
    }
    throw err;
  }
  return getDefect(pool, id);
}

export async function assignDefect(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  assigneeId: string | null,
) {
  await withTransaction(pool, async (tx) => {
    const current = await lockDefect(tx, id);
    if (current.status === 'CLOSED')
      throw new AppError(409, 'DEFECT_CLOSED', 'Closed defects cannot be reassigned');
    if (assigneeId === current.assignee_id) return;
    if (assigneeId) await assertAssignable(tx, assigneeId);
    else if (current.status === 'ASSIGNED')
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Move the defect out of ASSIGNED before removing the assignee',
      );
    await tx.query('UPDATE qa.defects SET assignee_id = $2, updated_at = now() WHERE id = $1', [
      id,
      assigneeId,
    ]);
    await history(tx, id, user.id, {
      action: 'ASSIGNED',
      field: 'assignee',
      from: current.assignee_id,
      to: assigneeId,
    });
  });
  return getDefect(pool, id);
}

/** Links a (repeated) failed execution of the same test case to an existing defect. */
export async function linkExecution(
  pool: pg.Pool,
  user: AuthUser,
  id: string,
  executionId: string,
) {
  await withTransaction(pool, async (tx) => {
    const current = await lockDefect(tx, id);
    const exe = await failedExecution(tx, executionId);
    if (current.test_case_id && current.test_case_id !== exe.test_case_id)
      throw new AppError(400, 'VALIDATION_ERROR', 'The execution belongs to a different test case');
    const res = await tx.query(
      `INSERT INTO qa.defect_executions (defect_id, execution_id, linked_by) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [id, executionId, user.id],
    );
    if (!res.rowCount)
      throw new AppError(409, 'ALREADY_LINKED', 'This execution is already linked to the defect');
    const code = await tx.query<{ code: string }>(
      'SELECT code FROM qa.test_executions WHERE id = $1',
      [executionId],
    );
    await history(tx, id, user.id, {
      action: 'EXECUTION_LINKED',
      to: code.rows[0]!.code,
      note: 'Failure recurred',
    });
    await tx.query('UPDATE qa.defects SET updated_at = now() WHERE id = $1', [id]);
  });
  return getDefect(pool, id);
}

export async function addComment(pool: pg.Pool, user: AuthUser, id: string, note: string) {
  await lockDefect(pool, id);
  await history(pool, id, user.id, { action: 'COMMENT', note });
  return getDefect(pool, id);
}
