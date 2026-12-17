import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';
import { qaHelpers } from './qaFixtures.js';
import { createRun, recoverStaleRuns } from '../../src/modules/qa/runs/runner.service.js';
import { noFaults } from '../../src/modules/qa/faults.js';
import { silentLogger } from '../helpers.js';

const h = useIntegrationApp();
const qa = qaHelpers(h.api);
const deps = () => ({
  pool: h.pool,
  logger: silentLogger,
  faults: noFaults,
  config: { artifactsDir: '/tmp/unused', timeoutMs: 10_000, environment: 'test', childEnv: {} },
});

let admin: { token: string; user: { id: string } };
let engineer: { token: string; user: { id: string } };
beforeEach(async () => {
  admin = await h.createAdmin();
  engineer = await h.createStaff('QA_ENGINEER');
});

describe('Automated run queueing', () => {
  it('queues only approved, automated cases and reports manual-only ones', async () => {
    const auto = await qa.approvedCase(engineer.token, admin.token);
    const manual = await qa.approvedCase(engineer.token, admin.token, {
      automationEligible: false,
      scenarioKey: null,
    });
    const run = await createRun(deps(), null, {
      testCaseIds: [auto.id, manual.id],
      trigger: 'CLI',
    });
    expect(run.queued).toBe(1);
    expect(run.manualOnly).toEqual([{ id: manual.id, code: manual.code }]);
    const { rows } = await h.pool.query(
      'SELECT status, execution_type, scenario_key, started_at FROM qa.test_executions',
    );
    expect(rows).toEqual([
      {
        status: 'PENDING',
        execution_type: 'AUTOMATED',
        scenario_key: 'LOAN-VALID-001',
        started_at: null,
      },
    ]);
  });

  it('refuses drafts and selections with nothing automated', async () => {
    const draft = await qa.createCase(engineer.token);
    await expect(
      createRun(deps(), null, { testCaseIds: [draft.id], trigger: 'CLI' }),
    ).rejects.toMatchObject({ code: 'TEST_CASE_NOT_APPROVED' });
    const manual = await qa.approvedCase(engineer.token, admin.token, {
      automationEligible: false,
      scenarioKey: null,
    });
    await expect(
      createRun(deps(), null, { testCaseIds: [manual.id], trigger: 'CLI' }),
    ).rejects.toMatchObject({ code: 'NO_AUTOMATED_CASES' });
  });

  it('allows only one active run, and recovery marks interrupted work BLOCKED (never passed)', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    await createRun(deps(), null, { all: true, trigger: 'CLI' });
    await expect(createRun(deps(), null, { all: true, trigger: 'CLI' })).rejects.toMatchObject({
      code: 'RUN_IN_PROGRESS',
    });
    expect(await recoverStaleRuns(h.pool)).toBe(1);
    const exe = await h.pool.query(
      'SELECT status, error_message FROM qa.test_executions WHERE test_case_id = $1',
      [tc.id],
    );
    expect(exe.rows[0].status).toBe('BLOCKED');
    expect(exe.rows[0].error_message).toMatch(/stopped before/);
    const run = await h.pool.query('SELECT status FROM qa.test_runs');
    expect(run.rows[0].status).toBe('ERROR');
  });

  it('rejects manual result recording on automated executions', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    await createRun(deps(), null, { testCaseIds: [tc.id], trigger: 'CLI' });
    const { rows } = await h.pool.query('SELECT id FROM qa.test_executions');
    const res = await h
      .api()
      .post(`/api/qa/executions/${rows[0].id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'PASSED', actualResult: 'trust me' })
      .expect(409);
    expect(res.body.error.code).toBe('AUTOMATED_EXECUTION');
  });
});
