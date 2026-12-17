import { describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';
import { validApplication } from '../fixtures.js';

const eligibilityBody = (creditScore: number) => ({
  dateOfBirth: validApplication.dateOfBirth,
  monthlyIncome: validApplication.monthlyIncome,
  existingMonthlyEmi: validApplication.existingMonthlyEmi,
  creditScore,
  loanAmount: validApplication.loanAmount,
  tenureMonths: validApplication.tenureMonths,
});

describe('Controlled faults when fault injection is enabled', () => {
  const h = useIntegrationApp({ allowFaults: true });
  const { api } = h;

  const setFaults = async (token: string, active: string[]) =>
    api().put('/api/qa/settings/faults').set(bearer(token)).send({ active });

  it('lists the flags, all off by default', async () => {
    const admin = await h.createAdmin();
    const res = await api().get('/api/qa/settings/faults').set(bearer(admin.token)).expect(200);
    expect(res.body.data.allowed).toBe(true);
    expect(
      res.body.data.flags.map((f: { name: string; active: boolean }) => [f.name, f.active]),
    ).toEqual([
      ['ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE', false],
      ['MISSING_OWNERSHIP_CHECK', false],
      ['REPAYMENT_IDEMPOTENCY_DISABLED', false],
    ]);
  });

  it('rejects unknown flags and non-admins', async () => {
    const admin = await h.createAdmin();
    const engineer = await h.createStaff('QA_ENGINEER');
    expect((await setFaults(admin.token, ['DROP_TABLES'])).status).toBe(400);
    expect((await setFaults(engineer.token, [])).status).toBe(403);
  });

  it('credit score off-by-one makes 649 eligible, and switching it off restores the rule', async () => {
    const admin = await h.createAdmin();
    const applicant = await h.registerApplicant();
    const check = () =>
      api()
        .post('/api/los/eligibility/check')
        .set(bearer(applicant.token))
        .send(eligibilityBody(649));

    expect((await check()).body.data.status).toBe('NOT_ELIGIBLE');
    await setFaults(admin.token, ['ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE']).then((r) =>
      expect(r.status).toBe(200),
    );
    expect((await check()).body.data.status).toBe('ELIGIBLE');
    await setFaults(admin.token, []);
    expect((await check()).body.data.status).toBe('NOT_ELIGIBLE');
  });

  it("missing ownership check exposes another applicant's application", async () => {
    const admin = await h.createAdmin();
    const owner = await h.registerApplicant();
    const other = await h.registerApplicant();
    const app = await h.submit(owner.token);
    const read = () =>
      api().get(`/api/los/applications/${app.body.data.id}`).set(bearer(other.token));

    expect((await read()).status).toBe(404);
    await setFaults(admin.token, ['MISSING_OWNERSHIP_CHECK']);
    expect((await read()).status).toBe(200);
    await setFaults(admin.token, []);
  });

  it('disabled idempotency breaks the repeated-repayment replay', async () => {
    const { applicant, admin, id } = await h.approvedLoan();
    const pay = () =>
      api()
        .post(`/api/los/applications/${id}/repayments`)
        .set(bearer(applicant.token))
        .set('Idempotency-Key', 'fault-demo-key-1')
        .send({ installmentNo: 1 });
    expect((await pay()).status).toBe(201);
    expect((await pay()).status).toBe(200);
    await setFaults(admin.token, ['REPAYMENT_IDEMPOTENCY_DISABLED']);
    const broken = await pay();
    expect(broken.status).not.toBe(200);
    // Database constraints still prevent a duplicate transaction.
    expect(await h.count('los.repayment_transactions')).toBe(1);
    await setFaults(admin.token, []);
  });
});

describe('Fault injection disabled (default)', () => {
  const h = useIntegrationApp();

  it('refuses to enable faults', async () => {
    const admin = await h.createAdmin();
    const res = await h
      .api()
      .put('/api/qa/settings/faults')
      .set(bearer(admin.token))
      .send({ active: ['MISSING_OWNERSHIP_CHECK'] })
      .expect(409);
    expect(res.body.error.code).toBe('FAULT_INJECTION_DISABLED');
    const get = await h.api().get('/api/qa/settings/faults').set(bearer(admin.token)).expect(200);
    expect(get.body.data.allowed).toBe(false);
  });

  it('ignores a flag stored in the database', async () => {
    await h.pool.query(
      `INSERT INTO qa.settings (key, value) VALUES ('fault_flags', '["MISSING_OWNERSHIP_CHECK"]')`,
    );
    const owner = await h.registerApplicant();
    const other = await h.registerApplicant();
    const app = await h.submit(owner.token);
    await h
      .api()
      .get(`/api/los/applications/${app.body.data.id}`)
      .set(bearer(other.token))
      .expect(404);
  });
});
