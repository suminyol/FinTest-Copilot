import { describe, expect, it } from 'vitest';
import { ineligibleApplication, validApplication } from '../fixtures.js';
import { bearer, useIntegrationApp } from './harness.js';

const t = useIntegrationApp();

describe('POST /api/los/applications', () => {
  it('submits a valid application and evaluates eligibility', async () => {
    const { token, user } = await t.registerApplicant();
    const res = await t.submit(token);
    expect(res.status).toBe(201);
    const app = res.body.data;
    expect(res.headers.location).toBe(`/api/los/applications/${app.id}`);
    expect(app).toMatchObject({
      applicantId: user.id,
      status: 'SUBMITTED',
      referenceNo: expect.stringMatching(/^LN-\d{6}$/),
      loan: {
        amount: 300_000,
        tenureMonths: 36,
        annualInterestRate: 11.5,
        purpose: 'HOME_RENOVATION',
      },
      eligibility: { status: 'ELIGIBLE' },
      decision: null,
    });
    expect(app.loan.emiAmount).toBeGreaterThan(0);
    expect(app.eligibility.checks).toHaveLength(4);

    const history = await t.api().get(`/api/los/applications/${app.id}/history`).set(bearer(token));
    expect(history.body.data).toEqual([
      expect.objectContaining({ fromStatus: null, toStatus: 'SUBMITTED' }),
    ]);
  });

  it('stores an ineligible application with the failing rule', async () => {
    const { token } = await t.registerApplicant();
    const res = await t.submit(token, ineligibleApplication);
    expect(res.status).toBe(201);
    expect(res.body.data.eligibility.status).toBe('NOT_ELIGIBLE');
    const failed = res.body.data.eligibility.checks.filter((c: { passed: boolean }) => !c.passed);
    expect(failed.map((c: { rule: string }) => c.rule)).toEqual(['CREDIT_SCORE']);
  });

  it.each([
    ['loanAmount', 9_999, 'at least INR 10,000'],
    ['loanAmount', 1_000_001, 'at most INR 10,00,000'],
    ['loanAmount', -1, 'at least'],
    ['loanAmount', 'abc', 'must be a number'],
    ['tenureMonths', 5, 'at least 6 months'],
    ['tenureMonths', 61, 'at most 60 months'],
    ['city', '', 'cannot be empty'],
    ['fullName', '   ', 'cannot be empty'],
    ['employerName', null, 'is required'],
  ])('rejects %s = %j with 400 and stores nothing', async (field, value, message) => {
    const { token } = await t.registerApplicant();
    const res = await t.submit(token, { [field]: value });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([
      { path: field, message: expect.stringContaining(message) },
    ]);
    expect(await t.count('los.loan_applications')).toBe(0);
  });

  it('accepts the exact boundary amounts and tenures', async () => {
    for (const patch of [
      { loanAmount: 10_000, tenureMonths: 6 },
      { loanAmount: 1_000_000, tenureMonths: 60, monthlyIncome: 200_000 },
    ]) {
      const { token } = await t.registerApplicant();
      const res = await t.submit(token, patch);
      expect(res.status).toBe(201);
    }
  });

  it('rejects server-owned fields such as status (mass assignment)', async () => {
    const { token } = await t.registerApplicant();
    const res = await t.submit(token, { status: 'APPROVED', annualInterestRate: 1 });
    expect(res.status).toBe(400);
    expect(await t.count('los.loan_applications')).toBe(0);
  });

  it('allows only one application awaiting a decision per applicant', async () => {
    const { token } = await t.registerApplicant();
    await t.submit(token).expect(201);
    const res = await t.submit(token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PENDING_APPLICATION_EXISTS');
  });

  it('does not let an admin submit an application', async () => {
    const admin = await t.createAdmin();
    const res = await t.submit(admin.token);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('requires authentication', async () => {
    const res = await t.api().post('/api/los/applications').send(validApplication);
    expect(res.status).toBe(401);
  });

  it('is also protected by database constraints if validation were bypassed', async () => {
    const { user } = await t.registerApplicant();
    await expect(
      t.pool.query(
        `INSERT INTO los.loan_applications (applicant_id, full_name, date_of_birth, phone, address_line, city, state, pincode,
           employment_type, employer_name, monthly_income, credit_score, loan_purpose, loan_amount, tenure_months,
           annual_interest_rate, emi_amount, eligibility_status, eligibility_details)
         VALUES ($1,'X','1990-01-01','9876543210','addr','c','s','411001','SALARIED','e',50000,700,'PERSONAL',
           9999, 12, 13, 900, 'ELIGIBLE', '{}')`,
        [user.id],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe('access control on application records', () => {
  it('applicants list only their own applications; admins see all', async () => {
    const a = await t.registerApplicant('Applicant A');
    const b = await t.registerApplicant('Applicant B');
    const admin = await t.createAdmin();
    await t.submit(a.token);
    await t.submit(b.token, { fullName: 'Applicant B' });

    const listA = await t.api().get('/api/los/applications').set(bearer(a.token));
    expect(listA.body.data).toHaveLength(1);
    expect(listA.body.data[0].applicantId).toBe(a.user.id);

    const listAdmin = await t.api().get('/api/los/applications').set(bearer(admin.token));
    expect(listAdmin.body.data).toHaveLength(2);

    const filtered = await t
      .api()
      .get('/api/los/applications?status=APPROVED')
      .set(bearer(admin.token));
    expect(filtered.body.data).toHaveLength(0);
  });

  it("returns 404 for another applicant's application, history and repayments", async () => {
    const owner = await t.registerApplicant();
    const other = await t.registerApplicant();
    const id = (await t.submit(owner.token)).body.data.id;

    for (const path of ['', '/history', '/repayments']) {
      const res = await t.api().get(`/api/los/applications/${id}${path}`).set(bearer(other.token));
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('APPLICATION_NOT_FOUND');
    }
    const own = await t.api().get(`/api/los/applications/${id}`).set(bearer(owner.token));
    expect(own.status).toBe(200);
  });

  it('rejects a malformed id and an invalid status filter', async () => {
    const { token } = await t.registerApplicant();
    expect((await t.api().get('/api/los/applications/not-a-uuid').set(bearer(token))).status).toBe(
      400,
    );
    expect(
      (await t.api().get('/api/los/applications?status=HACKED').set(bearer(token))).status,
    ).toBe(400);
  });
});

describe('POST /api/los/eligibility/check', () => {
  it('returns a preview without storing anything', async () => {
    const { token } = await t.registerApplicant();
    const {
      dateOfBirth,
      monthlyIncome,
      existingMonthlyEmi,
      creditScore,
      loanAmount,
      tenureMonths,
    } = validApplication;
    const res = await t.api().post('/api/los/eligibility/check').set(bearer(token)).send({
      dateOfBirth,
      monthlyIncome,
      existingMonthlyEmi,
      creditScore,
      loanAmount,
      tenureMonths,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ELIGIBLE');
    expect(await t.count('los.loan_applications')).toBe(0);
  });
});
