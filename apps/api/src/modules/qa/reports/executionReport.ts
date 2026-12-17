import type pg from 'pg';
import { getExecution } from '../executions/executions.service.js';
import { findTestCase } from '../testCases/testCases.service.js';
import type { ExecutionReport } from './pdf.js';

/** Everything known about one execution: case, result, logs, defects and AI analyses. */
export async function buildExecutionReport(pool: pg.Pool, id: string) {
  const execution = await getExecution(pool, id);
  const testCase = (await findTestCase(pool, execution.testCase.id))!;
  const defects = await pool.query<{
    id: string;
    code: string;
    title: string;
    severity: string;
    status: string;
  }>(
    `SELECT d.id, d.code, d.title, d.severity, d.status
       FROM qa.defect_executions de JOIN qa.defects d ON d.id = de.defect_id
      WHERE de.execution_id = $1 ORDER BY d.code`,
    [id],
  );
  const analyses = await pool.query<{
    id: string;
    defectCode: string;
    createdAt: Date;
    output: ExecutionReport['analyses'][number]['output'];
  }>(
    `SELECT a.id, d.code AS "defectCode", a.created_at AS "createdAt", a.output
       FROM qa.ai_defect_analyses a JOIN qa.defects d ON d.id = a.defect_id
      WHERE a.status = 'SUCCEEDED'
        AND (a.execution_id = $1 OR a.defect_id IN (SELECT defect_id FROM qa.defect_executions WHERE execution_id = $1))
      ORDER BY a.created_at DESC`,
    [id],
  );
  return {
    execution,
    testCase,
    defects: defects.rows,
    analyses: analyses.rows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
  };
}
