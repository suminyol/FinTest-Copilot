import type { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../../lib/errors.js';
import { currentUser } from '../../../middleware/auth.js';
import { requirePermission } from '../permissions.js';
import { idParamSchema, uuidSchema } from '../schemas.js';
import type { ArtifactSigner } from './artifacts.js';
import { findRun, listRuns, startRun, type RunnerDeps } from './runner.service.js';

export const startRunSchema = z.union([
  z.strictObject({ all: z.literal(true) }),
  z.strictObject({
    testCaseIds: z.array(uuidSchema).min(1, 'Select at least one test case').max(200),
  }),
]);

export function mountRunRoutes(router: Router, runner: RunnerDeps, signer: ArtifactSigner) {
  router.get('/runs', async (_req, res) => {
    const runs = await listRuns(runner.pool);
    res.json({ data: runs });
  });

  router.post('/runs', requirePermission('executions:run'), async (req, res) => {
    const input = startRunSchema.parse(req.body);
    const result = await startRun(runner, currentUser(req), { ...input, trigger: 'UI' });
    res.status(202).json({ data: result });
  });

  router.get('/runs/:id', async (req, res) => {
    const run = await findRun(runner.pool, idParamSchema.parse(req.params).id);
    if (!run) throw new AppError(404, 'RUN_NOT_FOUND', 'Run not found');
    const hasReport = run.reportDir && run.status !== 'PENDING';
    res.json({
      data: {
        ...run,
        artifactBaseUrl: hasReport ? signer.baseUrl(run.code) : null,
        reportUrl: hasReport ? `${signer.baseUrl(run.code)}html/index.html` : null,
      },
    });
  });
}
