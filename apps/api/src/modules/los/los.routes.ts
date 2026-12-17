import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import type pg from 'pg';
import { AppError } from '../../lib/errors.js';
import { currentUser, requireAuth, requireRole } from '../../middleware/auth.js';
import { approveSchema, rejectSchema } from './admin/admin.schemas.js';
import { approveApplication, getAdminStats, rejectApplication } from './admin/admin.service.js';
import {
  createApplicationSchema,
  eligibilityInputSchema,
  listApplicationsQuerySchema,
  updateApplicationSchema,
  uuidParamSchema,
} from './applications/schemas.js';
import {
  createApplication,
  getApplicationFor,
  getHistoryFor,
  listApplicationsFor,
  previewEligibility,
  updateApplication,
} from './applications/applications.service.js';
import { loginSchema, registerSchema } from './auth/auth.schemas.js';
import { login, register } from './auth/auth.service.js';
import type { TokenService } from './auth/tokens.js';
import type { FaultService } from '../qa/faults.js';
import { LOAN_RULES, INTEREST_RATE_BANDS } from './domain/rules.js';
import { idempotencyKeySchema, repaymentBodySchema } from './repayments/repayments.schemas.js';
import { getRepayments, payInstallment } from './repayments/repayments.service.js';

export interface LosDeps {
  pool: pg.Pool;
  tokens: TokenService;
  bcryptRounds: number;
  authRateLimitMax: number;
  now: () => Date;
  faults?: FaultService;
}

const idParam = (req: Request) => uuidParamSchema.parse(req.params).id;

export function losRouter(deps: LosDeps): Router {
  const router = Router();
  const authDeps = { pool: deps.pool, tokens: deps.tokens, bcryptRounds: deps.bcryptRounds };
  const svc = { pool: deps.pool, now: deps.now, faults: deps.faults };

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: deps.authRateLimitMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many attempts. Try again later.')),
  });

  // ---- Public ----
  router.get('/rules', (_req, res) => {
    res.json({ data: { ...LOAN_RULES, interestRateBands: INTEREST_RATE_BANDS } });
  });

  router.post('/auth/register', authLimiter, async (req, res) => {
    const result = await register(authDeps, registerSchema.parse(req.body));
    res.status(201).json({ data: result });
  });

  router.post('/auth/login', authLimiter, async (req, res) => {
    const result = await login(authDeps, loginSchema.parse(req.body));
    res.json({ data: result });
  });

  // ---- Authenticated ----
  router.use(requireAuth(deps.tokens, deps.pool));

  router.get('/auth/me', (req, res) => {
    res.json({ data: currentUser(req) });
  });

  router.post('/eligibility/check', async (req, res) => {
    res.json({ data: await previewEligibility(svc, eligibilityInputSchema.parse(req.body)) });
  });

  router.get('/applications', async (req, res) => {
    const { status } = listApplicationsQuerySchema.parse(req.query);
    res.json({ data: await listApplicationsFor(svc, currentUser(req), status) });
  });

  router.post('/applications', requireRole('APPLICANT'), async (req, res) => {
    const input = createApplicationSchema.parse(req.body);
    const application = await createApplication(svc, currentUser(req), input);
    res.status(201).location(`/api/los/applications/${application.id}`).json({ data: application });
  });

  router.get('/applications/:id', async (req, res) => {
    res.json({ data: await getApplicationFor(svc, currentUser(req), idParam(req)) });
  });

  router.patch('/applications/:id', requireRole('APPLICANT'), async (req, res) => {
    const patch = updateApplicationSchema.parse(req.body);
    res.json({ data: await updateApplication(svc, currentUser(req), idParam(req), patch) });
  });

  router.get('/applications/:id/history', async (req, res) => {
    res.json({ data: await getHistoryFor(svc, currentUser(req), idParam(req)) });
  });

  router.get('/applications/:id/repayments', async (req, res) => {
    res.json({ data: await getRepayments(svc, currentUser(req), idParam(req)) });
  });

  router.post('/applications/:id/repayments', requireRole('APPLICANT'), async (req, res) => {
    const id = idParam(req);
    const key = idempotencyKeySchema.parse(req.get('Idempotency-Key'));
    const { installmentNo } = repaymentBodySchema.parse(req.body);
    const outcome = await payInstallment(svc, currentUser(req), id, installmentNo, key);
    res
      .status(outcome.replayed ? 200 : 201)
      .set('Idempotent-Replayed', String(outcome.replayed))
      .json({ data: outcome });
  });

  // ---- Admin only ----
  router.get('/admin/stats', requireRole('ADMIN'), async (_req, res) => {
    res.json({ data: await getAdminStats(svc) });
  });

  router.post('/admin/applications/:id/approve', requireRole('ADMIN'), async (req, res) => {
    const { note } = approveSchema.parse(req.body ?? {});
    res.json({ data: await approveApplication(svc, currentUser(req), idParam(req), note) });
  });

  router.post('/admin/applications/:id/reject', requireRole('ADMIN'), async (req, res) => {
    const { note } = rejectSchema.parse(req.body ?? {});
    res.json({ data: await rejectApplication(svc, currentUser(req), idParam(req), note) });
  });

  return router;
}
