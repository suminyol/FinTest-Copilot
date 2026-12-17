import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';
import { qaHelpers, testCaseInput } from './qaFixtures.js';

const h = useIntegrationApp();
const { api } = h;
const qa = qaHelpers(api);

let admin: { token: string; user: { id: string } };
let engineer: { token: string; user: { id: string } };
let viewer: { token: string; user: { id: string } };

beforeEach(async () => {
  admin = await h.createAdmin();
  engineer = await h.createStaff('QA_ENGINEER');
  viewer = await h.createStaff('VIEWER');
});

describe('QA access control', () => {
  it('rejects unauthenticated requests with 401', async () => {
    await api().get('/api/qa/test-cases').expect(401);
  });

  it('denies applicants all QA endpoints', async () => {
    const applicant = await h.registerApplicant();
    const res = await api().get('/api/qa/test-cases').set(bearer(applicant.token)).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    await api().get('/api/qa/reports/summary').set(bearer(applicant.token)).expect(403);
  });

  it('returns the permission set for each role', async () => {
    const res = await api().get('/api/qa/me').set(bearer(viewer.token)).expect(200);
    expect(res.body.data.permissions).toEqual(['qa:read', 'reports:read']);
    const qaRes = await api().get('/api/qa/me').set(bearer(engineer.token)).expect(200);
    expect(qaRes.body.data.permissions).toContain('testcases:write');
    expect(qaRes.body.data.permissions).not.toContain('testcases:review');
  });

  it('lets viewers read but not write', async () => {
    await api()
      .post('/api/qa/test-cases')
      .set(bearer(viewer.token))
      .send(testCaseInput())
      .expect(403);
    await api().post('/api/qa/defects').set(bearer(viewer.token)).send({}).expect(403);
    await api().post('/api/qa/executions/manual').set(bearer(viewer.token)).send({}).expect(403);
    await api().get('/api/qa/users').set(bearer(viewer.token)).expect(403);
    await api().get('/api/qa/reports/summary').set(bearer(viewer.token)).expect(200);
  });

  it('only admins manage users and settings', async () => {
    await api().get('/api/qa/users').set(bearer(engineer.token)).expect(403);
    await api().get('/api/qa/settings/faults').set(bearer(engineer.token)).expect(403);
    const res = await api().get('/api/qa/users').set(bearer(admin.token)).expect(200);
    expect(res.body.data.map((u: { role: string }) => u.role).sort()).toEqual([
      'ADMIN',
      'QA_ENGINEER',
      'VIEWER',
    ]);
  });
});

describe('Test case management', () => {
  it('creates a test case as DRAFT with a TC code and a revision', async () => {
    const res = await api()
      .post('/api/qa/test-cases')
      .set(bearer(engineer.token))
      .send(testCaseInput())
      .expect(201);
    expect(res.body.data).toMatchObject({
      code: 'TC-0001',
      status: 'DRAFT',
      source: 'MANUAL',
      version: 1,
      scenarioKey: 'LOAN-VALID-001',
      automated: true,
      steps: testCaseInput().steps,
    });
    const revs = await api()
      .get(`/api/qa/test-cases/${res.body.data.id}/revisions`)
      .set(bearer(engineer.token))
      .expect(200);
    expect(revs.body.data).toHaveLength(1);
    expect(revs.body.data[0].action).toBe('CREATED');
  });

  it('validates required fields and enums', async () => {
    const res = await api()
      .post('/api/qa/test-cases')
      .set(bearer(engineer.token))
      .send(testCaseInput({ title: '  ', steps: [], priority: 'URGENT' }))
      .expect(400);
    const fields = res.body.error.details.map((d: { path: string }) => d.path);
    expect(fields).toEqual(expect.arrayContaining(['title', 'steps', 'priority']));
  });

  it('rejects scenario keys that are not in the allowlisted registry', async () => {
    const res = await api()
      .post('/api/qa/test-cases')
      .set(bearer(engineer.token))
      .send(testCaseInput({ scenarioKey: 'EVIL-CODE-999' }))
      .expect(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_SCENARIO');
  });

  it('rejects arbitrary code in place of a scenario key', async () => {
    const res = await api()
      .post('/api/qa/test-cases')
      .set(bearer(engineer.token))
      .send(testCaseInput({ scenarioKey: "test('x', () => require('child_process'))" }))
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('requires automation eligibility for a scenario key', async () => {
    await api()
      .post('/api/qa/test-cases')
      .set(bearer(engineer.token))
      .send(testCaseInput({ automationEligible: false }))
      .expect(400);
  });

  it('lets only admins approve, and records the reviewer', async () => {
    const tc = await qa.createCase(engineer.token);
    await api()
      .post(`/api/qa/test-cases/${tc.id}/approve`)
      .set(bearer(engineer.token))
      .send({})
      .expect(403);
    const res = await api()
      .post(`/api/qa/test-cases/${tc.id}/approve`)
      .set(bearer(admin.token))
      .send({ note: 'LGTM' })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'APPROVED', reviewNote: 'LGTM' });
    expect(res.body.data.reviewedBy.id).toBe(admin.user.id);
    // Cannot review twice.
    const again = await api()
      .post(`/api/qa/test-cases/${tc.id}/approve`)
      .set(bearer(admin.token))
      .send({})
      .expect(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('requires a reason to reject', async () => {
    const tc = await qa.createCase(engineer.token);
    await api()
      .post(`/api/qa/test-cases/${tc.id}/reject`)
      .set(bearer(admin.token))
      .send({})
      .expect(400);
    const res = await api()
      .post(`/api/qa/test-cases/${tc.id}/reject`)
      .set(bearer(admin.token))
      .send({ note: 'Duplicates TC-0002' })
      .expect(200);
    expect(res.body.data.status).toBe('REJECTED');
  });

  it('sends an edited approved case back to DRAFT and bumps the version', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const res = await api()
      .patch(`/api/qa/test-cases/${tc.id}`)
      .set(bearer(engineer.token))
      .send({ title: 'Reject INR 9,999', version: tc.version })
      .expect(200);
    expect(res.body.data).toMatchObject({
      status: 'DRAFT',
      version: 2,
      title: 'Reject INR 9,999',
      reviewedBy: null,
    });
  });

  it('rejects stale edits with a version conflict', async () => {
    const tc = await qa.createCase(engineer.token);
    await api()
      .patch(`/api/qa/test-cases/${tc.id}`)
      .set(bearer(engineer.token))
      .send({ title: 'A', version: 1 })
      .expect(200);
    const res = await api()
      .patch(`/api/qa/test-cases/${tc.id}`)
      .set(bearer(admin.token))
      .send({ title: 'B', version: 1 })
      .expect(409);
    expect(res.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('clears the scenario when automation eligibility is turned off', async () => {
    const tc = await qa.createCase(engineer.token);
    const res = await api()
      .patch(`/api/qa/test-cases/${tc.id}`)
      .set(bearer(engineer.token))
      .send({ automationEligible: false, version: 1 })
      .expect(200);
    expect(res.body.data).toMatchObject({ scenarioKey: null, automated: false });
  });

  it('shows viewers approved test cases only', async () => {
    const draft = await qa.createCase(engineer.token, { title: 'Draft case' });
    const approved = await qa.approvedCase(engineer.token, admin.token, { title: 'Approved case' });
    const list = await api().get('/api/qa/test-cases').set(bearer(viewer.token)).expect(200);
    expect(list.body.data.items.map((t: { id: string }) => t.id)).toEqual([approved.id]);
    await api().get(`/api/qa/test-cases/${draft.id}`).set(bearer(viewer.token)).expect(404);
    await api().get(`/api/qa/test-cases/${approved.id}`).set(bearer(viewer.token)).expect(200);
    await api()
      .get(`/api/qa/test-cases/${approved.id}/revisions`)
      .set(bearer(viewer.token))
      .expect(403);
  });

  it('filters and searches, and groups by feature', async () => {
    await qa.createCase(engineer.token, {
      title: 'Valid login',
      feature: 'Authentication',
      scenarioKey: 'AUTH-LOGIN-001',
      priority: 'CRITICAL',
      testType: 'FUNCTIONAL',
    });
    await qa.createCase(engineer.token, {
      title: 'Manual check',
      automationEligible: false,
      scenarioKey: null,
      priority: 'LOW',
    });
    const auth = await api()
      .get('/api/qa/test-cases?feature=Authentication')
      .set(bearer(engineer.token))
      .expect(200);
    expect(auth.body.data.total).toBe(1);
    const search = await api()
      .get('/api/qa/test-cases?q=manual')
      .set(bearer(engineer.token))
      .expect(200);
    expect(search.body.data.items[0].title).toBe('Manual check');
    const manualOnly = await api()
      .get('/api/qa/test-cases?automated=false')
      .set(bearer(engineer.token))
      .expect(200);
    expect(manualOnly.body.data.total).toBe(1);
    const prio = await api()
      .get('/api/qa/test-cases?priority=CRITICAL,HIGH')
      .set(bearer(engineer.token))
      .expect(200);
    expect(prio.body.data.total).toBe(1);
    const features = await api()
      .get('/api/qa/test-cases/features')
      .set(bearer(engineer.token))
      .expect(200);
    expect(features.body.data).toEqual([
      { feature: 'Authentication', total: 1, approved: 0, draft: 1, automated: 1 },
      { feature: 'Loan Application', total: 1, approved: 0, draft: 1, automated: 0 },
    ]);
  });

  it('archives and restores (restored cases need approval again)', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    await api().post(`/api/qa/test-cases/${tc.id}/archive`).set(bearer(engineer.token)).expect(200);
    const list = await api().get('/api/qa/test-cases').set(bearer(engineer.token)).expect(200);
    expect(list.body.data.total).toBe(0);
    await api()
      .patch(`/api/qa/test-cases/${tc.id}`)
      .set(bearer(engineer.token))
      .send({ title: 'x', version: 1 })
      .expect(409);
    const restored = await api()
      .post(`/api/qa/test-cases/${tc.id}/restore`)
      .set(bearer(engineer.token))
      .expect(200);
    expect(restored.body.data.status).toBe('DRAFT');
  });

  it('deletes unused cases but refuses to delete executed ones', async () => {
    const unused = await qa.createCase(engineer.token);
    await api().delete(`/api/qa/test-cases/${unused.id}`).set(bearer(engineer.token)).expect(403);
    await api().delete(`/api/qa/test-cases/${unused.id}`).set(bearer(admin.token)).expect(204);
    const used = await qa.approvedCase(engineer.token, admin.token);
    await qa.failedExecution(engineer.token, used.id);
    const res = await api()
      .delete(`/api/qa/test-cases/${used.id}`)
      .set(bearer(admin.token))
      .expect(409);
    expect(res.body.error.code).toBe('TEST_CASE_IN_USE');
  });

  it('lists the automation registry with linked cases', async () => {
    const tc = await qa.createCase(engineer.token);
    const res = await api().get('/api/qa/scenarios').set(bearer(viewer.token)).expect(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(30);
    const entry = res.body.data.find((s: { key: string }) => s.key === 'LOAN-VALID-001');
    expect(entry.synced).toBe(true);
    expect(entry.testCases.map((c: { id: string }) => c.id)).toEqual([tc.id]);
  });
});

describe('Manual executions', () => {
  it('runs only approved test cases', async () => {
    const draft = await qa.createCase(engineer.token);
    const res = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: draft.id })
      .expect(409);
    expect(res.body.error.code).toBe('TEST_CASE_NOT_APPROVED');
  });

  it('records a result once, with timing, and keeps history', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const start = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: tc.id })
      .expect(201);
    expect(start.body.data).toMatchObject({
      status: 'RUNNING',
      executionType: 'MANUAL',
      code: 'EXE-00001',
    });
    expect(start.body.data.startedAt).not.toBeNull();

    // A second concurrent manual run of the same case is refused.
    const dup = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(admin.token))
      .send({ testCaseId: tc.id })
      .expect(409);
    expect(dup.body.error.code).toBe('EXECUTION_IN_PROGRESS');

    const done = await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'PASSED', actualResult: 'Validation error shown as expected' })
      .expect(200);
    expect(done.body.data).toMatchObject({
      status: 'PASSED',
      actualResult: 'Validation error shown as expected',
    });
    expect(done.body.data.finishedAt).not.toBeNull();
    expect(done.body.data.durationMs).toBeGreaterThanOrEqual(0);

    // Results cannot be overwritten.
    const again = await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'FAILED', actualResult: 'x', errorMessage: 'y' })
      .expect(409);
    expect(again.body.error.code).toBe('EXECUTION_ALREADY_RECORDED');

    const detail = await api()
      .get(`/api/qa/executions/${start.body.data.id}`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(detail.body.data.logs.map((l: { message: string }) => l.message)).toEqual([
      expect.stringContaining('Manual execution started'),
      expect.stringContaining('Result recorded as PASSED'),
    ]);
    const history = await api()
      .get(`/api/qa/test-cases/${tc.id}/executions`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(history.body.data).toHaveLength(1);
  });

  it('requires an error description for a failure', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const start = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: tc.id });
    await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'FAILED', actualResult: 'Accepted' })
      .expect(400);
  });

  it('refuses a status that is not a final result', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const start = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: tc.id });
    await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'RUNNING', actualResult: 'x' })
      .expect(400);
  });

  it('blocks a PASSED row without start/end at the database level', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    await expect(
      h.pool.query(
        `INSERT INTO qa.test_executions (test_case_id, test_case_version, execution_type, status, expected_result)
         VALUES ($1, 1, 'MANUAL', 'PASSED', 'x')`,
        [tc.id],
      ),
    ).rejects.toMatchObject({ constraint: 'executions_final_chk' });
  });

  it('filters executions by status and type', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    await qa.failedExecution(engineer.token, tc.id);
    const failed = await api()
      .get('/api/qa/executions?status=FAILED&executionType=MANUAL')
      .set(bearer(viewer.token))
      .expect(200);
    expect(failed.body.data.total).toBe(1);
    const passed = await api()
      .get('/api/qa/executions?status=PASSED')
      .set(bearer(viewer.token))
      .expect(200);
    expect(passed.body.data.total).toBe(0);
  });
});
