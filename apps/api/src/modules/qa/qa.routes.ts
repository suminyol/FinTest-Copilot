import { Router, type Request, type Response } from 'express';
import type pg from 'pg';
import { runIntegrityChecks } from '../../db/integrity.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { TokenService } from '../los/auth/tokens.js';
import {
  createUser,
  createUserSchema,
  faultsSchema,
  getFaults,
  listAssignees,
  listScenarios,
  listUsers,
  setFaults,
  updateUser,
  updateUserSchema,
} from './admin/admin.service.js';
import {
  addComment,
  assignDefect,
  createDefect,
  getDefect,
  linkExecution,
  listDefects,
  transitionDefect,
  updateDefect,
} from './defects/defects.service.js';
import {
  executionHistory,
  getExecution,
  listExecutions,
  recordManualResult,
  startManualExecution,
} from './executions/executions.service.js';
import { noFaults, type FaultService } from './faults.js';
import { permissionsFor, requirePermission } from './permissions.js';
import type { ArtifactSigner } from './runs/artifacts.js';
import type { AiClient } from './ai/aiClient.js';
import { mountAiRoutes } from './ai/ai.routes.js';
import { mountRunRoutes } from './runs/runs.routes.js';
import type { RunnerDeps } from './runs/runner.service.js';
import { buildExecutionReport } from './reports/executionReport.js';
import { executionPdf, summaryPdf } from './reports/pdf.js';
import { executionsCsv, executionsForExport, getSummary } from './reports/reports.service.js';
import * as s from './schemas.js';
import {
  approveTestCase,
  archiveTestCase,
  createTestCase,
  deleteTestCase,
  featureSummary,
  getTestCase,
  listRevisions,
  listTestCases,
  rejectTestCase,
  restoreTestCase,
  updateTestCase,
} from './testCases/testCases.service.js';

export interface QaDeps {
  pool: pg.Pool;
  tokens: TokenService;
  bcryptRounds: number;
  faults?: FaultService;
  /** Automated execution. Without it, run endpoints are not mounted. */
  runner?: RunnerDeps;
  artifacts?: ArtifactSigner;
  /** AI service client. Without it, AI endpoints are not mounted. */
  ai?: AiClient;
  /** Extra routers (runner, AI) mounted after authentication. */
  extensions?: ((router: Router) => void)[];
}

const id = (req: Request) => s.idParamSchema.parse(req.params).id;
const stamp = () => new Date().toISOString().slice(0, 10);

function sendFile(res: Response, body: Buffer | string, type: string, filename: string) {
  res
    .status(200)
    .set('Content-Type', type)
    .set('Content-Disposition', `attachment; filename="${filename}"`)
    .set('Cache-Control', 'no-store')
    .send(body);
}

export function qaRouter(deps: QaDeps): Router {
  const router = Router();
  const { pool } = deps;
  const faults = deps.faults ?? noFaults;

  router.use(requireAuth(deps.tokens, pool));
  router.use(requirePermission('qa:read'));

  router.get('/me', (req, res) => {
    const user = currentUser(req);
    res.json({ data: { user, permissions: permissionsFor(user.role) } });
  });

  router.get('/meta', (_req, res) => {
    res.json({
      data: {
        priorities: s.PRIORITIES,
        testTypes: s.TEST_TYPES,
        testCaseStatuses: s.TEST_CASE_STATUSES,
        executionStatuses: s.EXECUTION_STATUSES,
        defectSeverities: s.DEFECT_SEVERITIES,
        defectPriorities: s.DEFECT_PRIORITIES,
        defectStatuses: s.DEFECT_STATUSES,
      },
    });
  });

  router.get('/scenarios', async (_req, res) => {
    res.json({ data: await listScenarios(pool) });
  });

  // ---- Test cases ----
  router.get('/test-cases', async (req, res) => {
    res.json({
      data: await listTestCases(
        pool,
        currentUser(req),
        s.listTestCasesQuerySchema.parse(req.query),
      ),
    });
  });
  router.get('/test-cases/features', async (req, res) => {
    res.json({ data: await featureSummary(pool, currentUser(req)) });
  });
  router.post('/test-cases', requirePermission('testcases:write'), async (req, res) => {
    const tc = await createTestCase(pool, currentUser(req), s.createTestCaseSchema.parse(req.body));
    res.status(201).location(`/api/qa/test-cases/${tc.id}`).json({ data: tc });
  });
  router.get('/test-cases/:id', async (req, res) => {
    res.json({ data: await getTestCase(pool, currentUser(req), id(req)) });
  });
  router.patch('/test-cases/:id', requirePermission('testcases:write'), async (req, res) => {
    res.json({
      data: await updateTestCase(
        pool,
        currentUser(req),
        id(req),
        s.updateTestCaseSchema.parse(req.body),
      ),
    });
  });
  router.post(
    '/test-cases/:id/approve',
    requirePermission('testcases:review'),
    async (req, res) => {
      const { note } = s.reviewSchema.parse(req.body ?? {});
      res.json({ data: await approveTestCase(pool, currentUser(req), id(req), note) });
    },
  );
  router.post('/test-cases/:id/reject', requirePermission('testcases:review'), async (req, res) => {
    const { note } = s.rejectReviewSchema.parse(req.body ?? {});
    res.json({ data: await rejectTestCase(pool, currentUser(req), id(req), note) });
  });
  router.post('/test-cases/:id/archive', requirePermission('testcases:write'), async (req, res) => {
    res.json({ data: await archiveTestCase(pool, currentUser(req), id(req)) });
  });
  router.post('/test-cases/:id/restore', requirePermission('testcases:write'), async (req, res) => {
    res.json({ data: await restoreTestCase(pool, currentUser(req), id(req)) });
  });
  router.delete('/test-cases/:id', requirePermission('testcases:review'), async (req, res) => {
    await deleteTestCase(pool, id(req));
    res.status(204).end();
  });
  router.get(
    '/test-cases/:id/revisions',
    requirePermission('testcases:read-drafts'),
    async (req, res) => {
      res.json({ data: await listRevisions(pool, id(req)) });
    },
  );
  router.get('/test-cases/:id/executions', async (req, res) => {
    const tc = await getTestCase(pool, currentUser(req), id(req));
    res.json({ data: await executionHistory(pool, tc.id) });
  });

  // ---- Executions ----
  router.get('/executions', async (req, res) => {
    res.json({ data: await listExecutions(pool, s.listExecutionsQuerySchema.parse(req.query)) });
  });
  router.post('/executions/manual', requirePermission('executions:run'), async (req, res) => {
    const { testCaseId } = s.startManualExecutionSchema.parse(req.body);
    res.status(201).json({ data: await startManualExecution(pool, currentUser(req), testCaseId) });
  });
  router.get('/executions/:id', async (req, res) => {
    const execution = await getExecution(pool, id(req));
    const artifactBaseUrl =
      deps.artifacts && execution.runCode ? deps.artifacts.baseUrl(execution.runCode) : null;
    res.json({ data: { ...execution, artifactBaseUrl } });
  });
  router.post('/executions/:id/result', requirePermission('executions:run'), async (req, res) => {
    const input = s.recordManualResultSchema.parse(req.body);
    res.json({ data: await recordManualResult(pool, currentUser(req), id(req), input) });
  });
  router.get('/executions/:id/report', requirePermission('reports:read'), async (req, res) => {
    res.json({ data: await buildExecutionReport(pool, id(req)) });
  });
  router.get('/executions/:id/report.pdf', requirePermission('reports:read'), async (req, res) => {
    const r = await buildExecutionReport(pool, id(req));
    const pdf = await executionPdf({ ...r, execution: { ...r.execution, logs: r.execution.logs } });
    sendFile(res, pdf, 'application/pdf', `execution-${r.execution.code}.pdf`);
  });

  // ---- Defects ----
  router.get('/defects', async (req, res) => {
    res.json({ data: await listDefects(pool, s.listDefectsQuerySchema.parse(req.query)) });
  });
  router.get('/assignees', requirePermission('defects:write'), async (_req, res) => {
    res.json({ data: await listAssignees(pool) });
  });
  router.post('/defects', requirePermission('defects:write'), async (req, res) => {
    const defect = await createDefect(pool, currentUser(req), s.createDefectSchema.parse(req.body));
    res.status(201).location(`/api/qa/defects/${defect.id}`).json({ data: defect });
  });
  router.get('/defects/:id', async (req, res) => {
    res.json({ data: await getDefect(pool, id(req)) });
  });
  router.patch('/defects/:id', requirePermission('defects:write'), async (req, res) => {
    res.json({
      data: await updateDefect(
        pool,
        currentUser(req),
        id(req),
        s.updateDefectSchema.parse(req.body),
      ),
    });
  });
  router.post('/defects/:id/transition', requirePermission('defects:write'), async (req, res) => {
    res.json({
      data: await transitionDefect(
        pool,
        currentUser(req),
        id(req),
        s.transitionDefectSchema.parse(req.body),
      ),
    });
  });
  router.post('/defects/:id/assign', requirePermission('defects:write'), async (req, res) => {
    const { assigneeId } = s.assignDefectSchema.parse(req.body);
    res.json({ data: await assignDefect(pool, currentUser(req), id(req), assigneeId) });
  });
  router.post('/defects/:id/executions', requirePermission('defects:write'), async (req, res) => {
    const { executionId } = s.linkExecutionSchema.parse(req.body);
    res.json({ data: await linkExecution(pool, currentUser(req), id(req), executionId) });
  });
  router.post('/defects/:id/comments', requirePermission('defects:write'), async (req, res) => {
    const { note } = s.commentSchema.parse(req.body);
    res.status(201).json({ data: await addComment(pool, currentUser(req), id(req), note) });
  });

  // ---- Reports ----
  router.get('/reports/summary', requirePermission('reports:read'), async (req, res) => {
    res.json({ data: await getSummary(pool, s.reportFilterSchema.parse(req.query)) });
  });
  router.get('/reports/executions.csv', requirePermission('reports:read'), async (req, res) => {
    const rows = await executionsForExport(pool, s.reportFilterSchema.parse(req.query));
    sendFile(res, executionsCsv(rows), 'text/csv; charset=utf-8', `executions-${stamp()}.csv`);
  });
  router.get('/reports/summary.pdf', requirePermission('reports:read'), async (req, res) => {
    const summary = await getSummary(pool, s.reportFilterSchema.parse(req.query));
    sendFile(res, await summaryPdf(summary), 'application/pdf', `qa-summary-${stamp()}.pdf`);
  });

  // ---- Database validation (read-only) ----
  router.get('/db-integrity', async (_req, res) => {
    res.json({ data: await runIntegrityChecks(pool) });
  });

  // ---- Administration ----
  router.get('/users', requirePermission('users:manage'), async (req, res) => {
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    res.json({ data: await listUsers(pool, role) });
  });
  router.post('/users', requirePermission('users:manage'), async (req, res) => {
    res
      .status(201)
      .json({ data: await createUser(pool, deps.bcryptRounds, createUserSchema.parse(req.body)) });
  });
  router.patch('/users/:id', requirePermission('users:manage'), async (req, res) => {
    res.json({
      data: await updateUser(pool, currentUser(req), id(req), updateUserSchema.parse(req.body)),
    });
  });
  router.get('/settings/faults', requirePermission('settings:manage'), async (_req, res) => {
    res.json({ data: await getFaults(faults) });
  });
  router.put('/settings/faults', requirePermission('settings:manage'), async (req, res) => {
    const { active } = faultsSchema.parse(req.body);
    res.json({ data: await setFaults(pool, faults, currentUser(req), active) });
  });

  if (deps.runner && deps.artifacts) mountRunRoutes(router, deps.runner, deps.artifacts);
  if (deps.ai) mountAiRoutes(router, pool, deps.ai);
  for (const extend of deps.extensions ?? []) extend(router);
  return router;
}
