import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';
import { defectInput, qaHelpers } from './qaFixtures.js';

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

async function failure() {
  const tc = await qa.approvedCase(engineer.token, admin.token);
  const exe = await qa.failedExecution(engineer.token, tc.id);
  return { tc, exe };
}

const transition = (token: string, id: string, body: Record<string, unknown>) =>
  api().post(`/api/qa/defects/${id}/transition`).set(bearer(token)).send(body);

describe('Defect management', () => {
  it('creates a defect from a failed execution and links it', async () => {
    const { tc, exe } = await failure();
    const res = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: exe.id }))
      .expect(201);
    expect(res.body.data).toMatchObject({
      code: 'DEF-0001',
      status: 'NEW',
      testCase: { id: tc.id },
      executionId: exe.id,
      linkedExecutionCount: 1,
      allowedTransitions: ['ASSIGNED', 'OPEN', 'CLOSED'],
    });
    const exeDetail = await api()
      .get(`/api/qa/executions/${exe.id}`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(exeDetail.body.data.defects.map((d: { code: string }) => d.code)).toEqual(['DEF-0001']);
  });

  it('refuses to link a passing execution', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const start = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: tc.id });
    await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'PASSED', actualResult: 'ok' });
    const res = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: start.body.data.id }))
      .expect(409);
    expect(res.body.error.code).toBe('EXECUTION_NOT_FAILED');
  });

  it('prevents duplicate defects for the same failing test case, but keeps failure history', async () => {
    const { tc, exe } = await failure();
    const first = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: exe.id }));
    const repeat = await qa.failedExecution(engineer.token, tc.id);

    const dup = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: repeat.id }))
      .expect(409);
    expect(dup.body.error).toMatchObject({
      code: 'DUPLICATE_DEFECT',
      details: { code: 'DEF-0001' },
    });

    const linked = await api()
      .post(`/api/qa/defects/${first.body.data.id}/executions`)
      .set(bearer(engineer.token))
      .send({ executionId: repeat.id })
      .expect(200);
    expect(linked.body.data.linkedExecutionCount).toBe(2);
    expect(linked.body.data.executions).toHaveLength(2);
    expect(linked.body.data.history.map((x: { action: string }) => x.action)).toContain(
      'EXECUTION_LINKED',
    );

    await api()
      .post(`/api/qa/defects/${first.body.data.id}/executions`)
      .set(bearer(engineer.token))
      .send({ executionId: repeat.id })
      .expect(409);
  });

  it('walks the full lifecycle and records history', async () => {
    const { exe } = await failure();
    const created = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: exe.id }));
    const id = created.body.data.id as string;

    // ASSIGNED needs an assignee.
    await transition(engineer.token, id, { to: 'ASSIGNED' }).expect(400);
    await transition(engineer.token, id, { to: 'ASSIGNED', assigneeId: engineer.user.id }).expect(
      200,
    );
    await transition(engineer.token, id, { to: 'OPEN' }).expect(200);
    await transition(engineer.token, id, { to: 'IN_PROGRESS' }).expect(200);
    // Skipping steps is not allowed.
    const skip = await transition(engineer.token, id, { to: 'CLOSED' }).expect(409);
    expect(skip.body.error).toMatchObject({
      code: 'INVALID_STATUS_TRANSITION',
      details: { allowed: ['FIXED'] },
    });
    await transition(engineer.token, id, { to: 'FIXED' }).expect(200);
    await transition(engineer.token, id, { to: 'RETEST' }).expect(200);
    const closed = await transition(engineer.token, id, { to: 'CLOSED' }).expect(200);
    expect(closed.body.data.status).toBe('CLOSED');
    expect(closed.body.data.closedAt).not.toBeNull();

    // Reopening needs a reason.
    await transition(engineer.token, id, { to: 'REOPENED' }).expect(400);
    const reopened = await transition(engineer.token, id, {
      to: 'REOPENED',
      note: 'Failed again in RUN-0002',
    }).expect(200);
    expect(reopened.body.data).toMatchObject({ status: 'REOPENED', closedAt: null });

    const statuses = reopened.body.data.history
      .filter((x: { field: string }) => x.field === 'status')
      .map((x: { toValue: string }) => x.toValue);
    expect(statuses).toEqual([
      'NEW',
      'ASSIGNED',
      'OPEN',
      'IN_PROGRESS',
      'FIXED',
      'RETEST',
      'CLOSED',
      'REOPENED',
    ]);
  });

  it('allows a new defect after the previous one for that case is closed', async () => {
    const { tc, exe } = await failure();
    const d = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: exe.id }));
    await transition(engineer.token, d.body.data.id, { to: 'CLOSED', note: 'Not a defect' }).expect(
      200,
    );
    const again = await qa.failedExecution(engineer.token, tc.id);
    await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: again.id }))
      .expect(201);
    // The old one cannot be reopened while the new one is active.
    const res = await transition(engineer.token, d.body.data.id, {
      to: 'REOPENED',
      note: 'x',
    }).expect(409);
    expect(res.body.error.code).toBe('DUPLICATE_DEFECT');
  });

  it('only assigns to active staff who can work on defects', async () => {
    const d = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput())
      .expect(201);
    const bad = await api()
      .post(`/api/qa/defects/${d.body.data.id}/assign`)
      .set(bearer(engineer.token))
      .send({ assigneeId: viewer.user.id })
      .expect(400);
    expect(bad.body.error.code).toBe('INVALID_ASSIGNEE');
    const ok = await api()
      .post(`/api/qa/defects/${d.body.data.id}/assign`)
      .set(bearer(engineer.token))
      .send({ assigneeId: admin.user.id })
      .expect(200);
    expect(ok.body.data.assignee.id).toBe(admin.user.id);
    const assignees = await api().get('/api/qa/assignees').set(bearer(engineer.token)).expect(200);
    expect(assignees.body.data.map((a: { role: string }) => a.role).sort()).toEqual([
      'ADMIN',
      'QA_ENGINEER',
    ]);
  });

  it('edits fields with history, and comments', async () => {
    const d = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput())
      .expect(201);
    const edited = await api()
      .patch(`/api/qa/defects/${d.body.data.id}`)
      .set(bearer(engineer.token))
      .send({ severity: 'CRITICAL' })
      .expect(200);
    expect(edited.body.data.severity).toBe('CRITICAL');
    expect(edited.body.data.history).toContainEqual(
      expect.objectContaining({ field: 'severity', fromValue: 'HIGH', toValue: 'CRITICAL' }),
    );
    const commented = await api()
      .post(`/api/qa/defects/${d.body.data.id}/comments`)
      .set(bearer(engineer.token))
      .send({ note: 'Seen on Chrome too' })
      .expect(201);
    expect(commented.body.data.history.at(-1)).toMatchObject({
      action: 'COMMENT',
      note: 'Seen on Chrome too',
    });
  });

  it('lets viewers read defects but not change them', async () => {
    const d = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput())
      .expect(201);
    await api().get(`/api/qa/defects/${d.body.data.id}`).set(bearer(viewer.token)).expect(200);
    await transition(viewer.token, d.body.data.id, { to: 'OPEN' }).expect(403);
    await api()
      .patch(`/api/qa/defects/${d.body.data.id}`)
      .set(bearer(viewer.token))
      .send({ severity: 'LOW' })
      .expect(403);
  });

  it('filters by status, severity and search text', async () => {
    await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ title: 'Login button misaligned', severity: 'LOW', priority: 'LOW' }));
    await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ title: 'Duplicate repayment', severity: 'CRITICAL' }));
    const crit = await api()
      .get('/api/qa/defects?severity=CRITICAL')
      .set(bearer(viewer.token))
      .expect(200);
    expect(crit.body.data.items.map((d: { title: string }) => d.title)).toEqual([
      'Duplicate repayment',
    ]);
    const search = await api().get('/api/qa/defects?q=login').set(bearer(viewer.token)).expect(200);
    expect(search.body.data.total).toBe(1);
    const status = await api()
      .get('/api/qa/defects?status=NEW')
      .set(bearer(viewer.token))
      .expect(200);
    expect(status.body.data.total).toBe(2);
  });
});

describe('Reports', () => {
  it('returns zeros on an empty database (nothing is fabricated)', async () => {
    const res = await api().get('/api/qa/reports/summary').set(bearer(viewer.token)).expect(200);
    expect(res.body.data.executions).toMatchObject({
      total: 0,
      passed: 0,
      failed: 0,
      passRate: null,
    });
    expect(res.body.data.testCases.total).toBe(0);
    expect(res.body.data.trend).toEqual([]);
  });

  it('computes figures from recorded executions and defects', async () => {
    const tc1 = await qa.approvedCase(engineer.token, admin.token);
    const tc2 = await qa.approvedCase(engineer.token, admin.token, {
      feature: 'Authentication',
      scenarioKey: 'AUTH-LOGIN-001',
    });
    await qa.createCase(engineer.token, { title: 'Still a draft' });
    const exe = await qa.failedExecution(engineer.token, tc1.id);
    const start = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: tc2.id });
    await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(engineer.token))
      .send({ status: 'PASSED', actualResult: 'ok' });
    await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: exe.id }));

    const res = await api().get('/api/qa/reports/summary').set(bearer(viewer.token)).expect(200);
    const s = res.body.data;
    expect(s.testCases).toMatchObject({
      total: 3,
      approved: 2,
      draft: 1,
      automated: 2,
      executed: 2,
    });
    expect(s.executions).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
      manual: 2,
      automated: 0,
      passRate: 50,
    });
    expect(s.defects).toMatchObject({
      total: 1,
      open: 1,
      closed: 0,
      bySeverity: { HIGH: 1, CRITICAL: 0 },
    });
    expect(s.coverageByFeature).toEqual([
      expect.objectContaining({
        feature: 'Authentication',
        approved: 1,
        executed: 1,
        lastPassed: 1,
        coverage: 100,
      }),
      expect.objectContaining({
        feature: 'Loan Application',
        approved: 1,
        executed: 1,
        lastFailed: 1,
      }),
    ]);
    expect(s.trend).toHaveLength(1);
    expect(s.trend[0]).toMatchObject({ passed: 1, failed: 1 });

    const filtered = await api()
      .get('/api/qa/reports/summary?feature=Authentication')
      .set(bearer(viewer.token))
      .expect(200);
    expect(filtered.body.data.executions).toMatchObject({ total: 1, passed: 1, failed: 0 });
  });

  it('exports executions as CSV, neutralising formula cells', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token, { title: '=HYPERLINK("x")' });
    await qa.failedExecution(engineer.token, tc.id);
    const res = await api()
      .get('/api/qa/reports/executions.csv')
      .set(bearer(viewer.token))
      .expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="executions-\d{4}-\d{2}-\d{2}\.csv"/,
    );
    const lines = res.text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"Execution ID","Run","Test Case"');
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines[1]).toContain('"FAILED"');
  });

  it('renders summary and execution PDFs', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const exe = await qa.failedExecution(engineer.token, tc.id);
    const pdf = await api()
      .get('/api/qa/reports/summary.pdf')
      .set(bearer(viewer.token))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const report = await api()
      .get(`/api/qa/executions/${exe.id}/report`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(report.body.data).toMatchObject({
      execution: { status: 'FAILED' },
      testCase: { id: tc.id },
      defects: [],
      analyses: [],
    });
    const exePdf = await api()
      .get(`/api/qa/executions/${exe.id}/report.pdf`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(exePdf.headers['content-disposition']).toContain(`execution-${exe.code}.pdf`);
  });
});
