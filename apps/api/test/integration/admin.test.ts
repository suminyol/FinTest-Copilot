import { describe, expect, it } from 'vitest';
import { ineligibleApplication } from '../fixtures.js';
import { bearer, useIntegrationApp } from './harness.js';

const t = useIntegrationApp();

async function submitted(patch: Record<string, unknown> = {}) {
  const applicant = await t.registerApplicant();
  const admin = await t.createAdmin();
  const id = (await t.submit(applicant.token, patch)).body.data.id as string;
  return { applicant, admin, id };
}

const approve = (id: string, token: string, body: object = {}) =>
  t.api().post(`/api/los/admin/applications/${id}/approve`).set(bearer(token)).send(body);
const reject = (id: string, token: string, body: object) =>
  t.api().post(`/api/los/admin/applications/${id}/reject`).set(bearer(token)).send(body);

describe('admin authorization', () => {
  it('forbids applicants from approving, rejecting or viewing stats', async () => {
    const { applicant, id } = await submitted();
    expect((await approve(id, applicant.token)).status).toBe(403);
    expect((await reject(id, applicant.token, { note: 'Self rejection' })).status).toBe(403);
    expect((await t.api().get('/api/los/admin/stats').set(bearer(applicant.token))).status).toBe(
      403,
    );
    const app = await t.api().get(`/api/los/applications/${id}`).set(bearer(applicant.token));
    expect(app.body.data.status).toBe('SUBMITTED');
  });

  it('requires authentication', async () => {
    const { id } = await submitted();
    expect((await t.api().post(`/api/los/admin/applications/${id}/approve`).send({})).status).toBe(
      401,
    );
  });
});

describe('approve', () => {
  it('approves an eligible application and generates the repayment schedule', async () => {
    const { admin, applicant, id } = await submitted({ tenureMonths: 12 });
    const res = await approve(id, admin.token, { note: 'Documents verified' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('APPROVED');
    expect(res.body.data.decision).toMatchObject({
      note: 'Documents verified',
      decidedBy: 'Test Admin',
    });

    const repayments = await t
      .api()
      .get(`/api/los/applications/${id}/repayments`)
      .set(bearer(applicant.token));
    expect(repayments.body.data.schedule).toHaveLength(12);
    expect(repayments.body.data.summary).toMatchObject({
      installments: 12,
      paidInstallments: 0,
      totalPaid: 0,
    });

    const history = await t
      .api()
      .get(`/api/los/applications/${id}/history`)
      .set(bearer(applicant.token));
    expect(history.body.data.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      'SUBMITTED',
      'APPROVED',
    ]);
  });

  it('refuses to approve an application that is not eligible', async () => {
    const { admin, id } = await submitted(ineligibleApplication);
    const res = await approve(id, admin.token);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('APPLICANT_NOT_ELIGIBLE');
    expect(await t.count('los.repayment_schedule')).toBe(0);
  });

  it('refuses to decide the same application twice', async () => {
    const { admin, id } = await submitted();
    await approve(id, admin.token).expect(200);
    const again = await approve(id, admin.token);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await reject(id, admin.token, { note: 'Changed my mind' })).status).toBe(409);
  });

  it('lets exactly one of two concurrent approvals win and creates one schedule', async () => {
    const { admin, id } = await submitted({ tenureMonths: 24 });
    const results = await Promise.all([approve(id, admin.token), approve(id, admin.token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await t.count('los.repayment_schedule')).toBe(24);
  });

  it('returns 404 for an unknown application', async () => {
    const admin = await t.createAdmin();
    const res = await approve('00000000-0000-4000-8000-000000000000', admin.token);
    expect(res.status).toBe(404);
  });
});

describe('reject', () => {
  it('requires a reason of at least 5 characters', async () => {
    const { admin, id } = await submitted();
    expect((await reject(id, admin.token, {})).status).toBe(400);
    expect((await reject(id, admin.token, { note: 'no' })).status).toBe(400);
  });

  it('rejects with a reason and lets the applicant apply again', async () => {
    const { admin, applicant, id } = await submitted(ineligibleApplication);
    const res = await reject(id, admin.token, { note: 'Credit score below policy minimum' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'REJECTED',
      decision: { note: 'Credit score below policy minimum' },
    });
    expect((await t.submit(applicant.token)).status).toBe(201);
  });
});

describe('GET /api/los/admin/stats', () => {
  it('counts applications by status from the database', async () => {
    const { admin, id } = await submitted({ loanAmount: 200_000 });
    await approve(id, admin.token).expect(200);
    const second = await t.registerApplicant();
    await t.submit(second.token, ineligibleApplication);

    const res = await t.api().get('/api/los/admin/stats').set(bearer(admin.token));
    expect(res.body.data).toEqual({
      totalApplications: 2,
      byStatus: { SUBMITTED: 1, APPROVED: 1, REJECTED: 0, CLOSED: 0 },
      pendingReview: { eligible: 0, notEligible: 1 },
      sanctionedAmount: 200_000,
    });
  });
});
