import { describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';

const h = useIntegrationApp();
const { api } = h;

const failing = (body: { data: { checks: { key: string; passed: boolean }[] } }) =>
  body.data.checks.filter((c) => !c.passed).map((c) => c.key);

describe('Database integrity checks (test database only)', () => {
  it('pass on consistent data produced through the API', async () => {
    const { applicant, id } = await h.approvedLoan();
    for (const n of [1, 2]) {
      await api()
        .post(`/api/los/applications/${id}/repayments`)
        .set(bearer(applicant.token))
        .set('Idempotency-Key', `integrity-key-${n}`)
        .send({ installmentNo: n })
        .expect(201);
    }
    const viewer = await h.createStaff('VIEWER');
    const res = await api().get('/api/qa/db-integrity').set(bearer(viewer.token)).expect(200);
    expect(failing(res.body)).toEqual([]);
    expect(res.body.data.passed).toBe(true);
    expect(res.body.data.checks.length).toBeGreaterThanOrEqual(10);
  });

  it('detect a broken balance chain and a paid instalment without a transaction', async () => {
    const { id } = await h.approvedLoan();
    await h.pool.query(
      `UPDATE los.repayment_schedule SET closing_balance = closing_balance + 1 WHERE application_id = $1 AND installment_no = 2`,
      [id],
    );
    await h.pool.query(
      `UPDATE los.repayment_schedule SET status = 'PAID', paid_at = now() WHERE application_id = $1 AND installment_no = 1`,
      [id],
    );
    const viewer = await h.createStaff('VIEWER');
    const res = await api().get('/api/qa/db-integrity').set(bearer(viewer.token)).expect(200);
    expect(res.body.data.passed).toBe(false);
    expect(failing(res.body)).toEqual(
      expect.arrayContaining(['schedule-balances-chain', 'paid-installments-have-transaction']),
    );
  });

  it('detect status history that does not match the application', async () => {
    const applicant = await h.registerApplicant();
    const app = await h.submit(applicant.token);
    await h.pool.query(`DELETE FROM los.application_status_history WHERE application_id = $1`, [
      app.body.data.id,
    ]);
    const viewer = await h.createStaff('VIEWER');
    const res = await api().get('/api/qa/db-integrity').set(bearer(viewer.token)).expect(200);
    expect(failing(res.body)).toEqual(['status-history-consistent']);
  });
});
