import { describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';

const h = useIntegrationApp();
const { api } = h;
const patch = (token: string, id: string, body: Record<string, unknown>) =>
  api().patch(`/api/los/applications/${id}`).set(bearer(token)).send(body);

describe('PATCH /api/los/applications/:id', () => {
  it('lets the owner update a submitted application and re-evaluates eligibility', async () => {
    const applicant = await h.registerApplicant();
    const app = await h.submit(applicant.token);
    const res = await patch(applicant.token, app.body.data.id, { creditScore: 600 }).expect(200);
    expect(res.body.data).toMatchObject({
      financials: { creditScore: 600 },
      eligibility: { status: 'NOT_ELIGIBLE' },
      status: 'SUBMITTED',
    });
    const history = await api()
      .get(`/api/los/applications/${app.body.data.id}/history`)
      .set(bearer(applicant.token))
      .expect(200);
    expect(history.body.data.at(-1).note).toContain('Updated by applicant');
  });

  it('validates the merged application against the business rules', async () => {
    const applicant = await h.registerApplicant();
    const app = await h.submit(applicant.token);
    const res = await patch(applicant.token, app.body.data.id, { loanAmount: 9999 }).expect(400);
    expect(res.body.error.details[0].path).toBe('loanAmount');
    await patch(applicant.token, app.body.data.id, { tenureMonths: 61 }).expect(400);
    await patch(applicant.token, app.body.data.id, { fullName: '   ' }).expect(400);
    await patch(applicant.token, app.body.data.id, {}).expect(400);
    await patch(applicant.token, app.body.data.id, { status: 'APPROVED' }).expect(400);
  });

  it("hides other applicants' applications and blocks admins", async () => {
    const owner = await h.registerApplicant();
    const other = await h.registerApplicant();
    const admin = await h.createAdmin();
    const app = await h.submit(owner.token);
    await patch(other.token, app.body.data.id, { loanAmount: 20000 }).expect(404);
    await patch(admin.token, app.body.data.id, { loanAmount: 20000 }).expect(403);
  });

  it('refuses to update a decided application', async () => {
    const { applicant, id } = await h.approvedLoan();
    const res = await patch(applicant.token, id, { loanAmount: 20000 }).expect(409);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });
});
