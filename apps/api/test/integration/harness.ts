import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createPool, poolHealth } from '../../src/db/pool.js';
import { createTokenService } from '../../src/modules/los/auth/tokens.js';
import { createFaultService } from '../../src/modules/qa/faults.js';
import { syncScenarios } from '../../src/modules/qa/registry/scenarios.js';
import type { AiClient } from '../../src/modules/qa/ai/aiClient.js';
import { silentLogger } from '../helpers.js';
import { validApplication } from '../fixtures.js';

// Generated per run: no credential-like literals live in the repository.
export const TEST_JWT_SECRET = randomBytes(32).toString('hex');
export const PASSWORD = `T${randomBytes(9).toString('base64url')}9a`;

/**
 * Builds an app wired to the real test database and empties all tables before
 * each test, so every test starts from a known state.
 */
export function useIntegrationApp(
  opts: { authRateLimitMax?: number; allowFaults?: boolean; ai?: AiClient } = {},
) {
  const pool = createPool(inject('testDatabaseUrl'));
  const tokens = createTokenService(TEST_JWT_SECRET, 60);
  const clock = { now: new Date() };
  // No cache, so a fault switched on by a test takes effect on the next request.
  const faults = createFaultService(pool, opts.allowFaults ?? false, 0);
  const app = createApp({
    env: { CORS_ORIGINS: ['http://localhost:5173'] },
    logger: silentLogger,
    db: poolHealth(pool),
    los: {
      pool,
      tokens,
      bcryptRounds: 4,
      authRateLimitMax: opts.authRateLimitMax ?? 10_000,
      now: () => clock.now,
      faults,
    },
    qa: { pool, tokens, bcryptRounds: 4, faults, ai: opts.ai },
  });

  beforeAll(async () => {
    await syncScenarios(pool);
  });

  beforeEach(async () => {
    clock.now = new Date();
    // One statement (one round trip) for both schemas. The pool only ever points
    // at the database that globalSetup verified ends in "_test".
    await pool.query(
      `TRUNCATE qa.ai_defect_analyses, qa.defect_history, qa.defect_executions, qa.defects,
         qa.execution_logs, qa.test_executions, qa.test_runs, qa.test_case_revisions, qa.test_cases,
         qa.ai_generations, qa.settings,
         los.repayment_transactions, los.repayment_schedule, los.application_status_history,
         los.loan_applications, los.users RESTART IDENTITY CASCADE`,
    );
  });
  afterAll(() => pool.end());

  let counter = 0;
  const api = () => request(app);

  async function registerApplicant(name = 'Test Applicant') {
    counter += 1;
    const res = await api()
      .post('/api/los/auth/register')
      .send({ fullName: name, email: `applicant${counter}@example.test`, password: PASSWORD });
    if (res.status !== 201)
      throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
    return {
      token: res.body.data.token as string,
      user: res.body.data.user as { id: string; email: string },
    };
  }

  /** Staff cannot self-register, so tests insert one directly, then log in through the API. */
  async function createStaff(role: 'ADMIN' | 'QA_ENGINEER' | 'VIEWER', name = `Test ${role}`) {
    counter += 1;
    const email = `${role.toLowerCase()}${counter}@example.test`;
    await pool.query(
      `INSERT INTO los.users (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4)`,
      [email, name, await bcrypt.hash(PASSWORD, 4), role],
    );
    const res = await api().post('/api/los/auth/login').send({ email, password: PASSWORD });
    return { token: res.body.data.token as string, user: res.body.data.user as { id: string } };
  }
  const createAdmin = () => createStaff('ADMIN', 'Test Admin');

  function submit(token: string, patch: Record<string, unknown> = {}) {
    return api()
      .post('/api/los/applications')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...validApplication, ...patch });
  }

  async function approvedLoan(patch: Record<string, unknown> = {}) {
    const applicant = await registerApplicant();
    const admin = await createAdmin();
    const created = await submit(applicant.token, patch);
    const id = created.body.data.id as string;
    const approved = await api()
      .post(`/api/los/admin/applications/${id}/approve`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({});
    if (approved.status !== 200)
      throw new Error(`approve failed: ${JSON.stringify(approved.body)}`);
    return { applicant, admin, id };
  }

  const count = async (table: string) =>
    Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

  return {
    app,
    pool,
    tokens,
    clock,
    api,
    registerApplicant,
    createAdmin,
    createStaff,
    faults,
    submit,
    approvedLoan,
    count,
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
