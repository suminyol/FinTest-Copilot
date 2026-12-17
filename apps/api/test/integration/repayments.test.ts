import { describe, expect, it } from 'vitest';
import { bearer, useIntegrationApp } from './harness.js';

const t = useIntegrationApp();

const pay = (id: string, token: string, installmentNo: number, key: string) =>
  t
    .api()
    .post(`/api/los/applications/${id}/repayments`)
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send({ installmentNo });

const repayments = (id: string, token: string) =>
  t.api().get(`/api/los/applications/${id}/repayments`).set(bearer(token));

describe('repayments before approval', () => {
  it('has no schedule and refuses payments', async () => {
    const { token } = await t.registerApplicant();
    const id = (await t.submit(token)).body.data.id;
    const view = await repayments(id, token);
    expect(view.body.data.schedule).toEqual([]);
    const res = await pay(id, token, 1, 'key-before-approval');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('LOAN_NOT_ACTIVE');
  });
});

describe('POST /api/los/applications/:id/repayments', () => {
  it('records a simulated payment for the next instalment', async () => {
    const { applicant, id } = await t.approvedLoan({ tenureMonths: 6, loanAmount: 100_000 });
    const res = await pay(id, applicant.token, 1, 'pay-inst-1-aaaa');
    expect(res.status).toBe(201);
    expect(res.headers['idempotent-replayed']).toBe('false');
    expect(res.body.data).toMatchObject({
      replayed: false,
      loanClosed: false,
      transaction: {
        installmentNo: 1,
        simulated: true,
        transactionRef: expect.stringMatching(/^SIMTXN-[0-9A-F]{12}$/),
      },
    });

    const view = (await repayments(id, applicant.token)).body.data;
    expect(view.schedule[0].status).toBe('PAID');
    expect(view.summary.paidInstallments).toBe(1);
    expect(view.summary.totalPaid).toBe(view.schedule[0].emiAmount);
    expect(view.summary.nextDue.installmentNo).toBe(2);
    expect(view.transactions).toHaveLength(1);
  });

  it('requires a well-formed Idempotency-Key header', async () => {
    const { applicant, id } = await t.approvedLoan();
    const missing = await t
      .api()
      .post(`/api/los/applications/${id}/repayments`)
      .set(bearer(applicant.token))
      .send({ installmentNo: 1 });
    expect(missing.status).toBe(400);
    expect((await pay(id, applicant.token, 1, 'short')).status).toBe(400);
    expect(await t.count('los.repayment_transactions')).toBe(0);
  });

  describe('duplicate protection', () => {
    it('replays a repeated request with the same Idempotency-Key without a new transaction', async () => {
      const { applicant, id } = await t.approvedLoan();
      const first = await pay(id, applicant.token, 1, 'same-key-12345');
      const second = await pay(id, applicant.token, 1, 'same-key-12345');
      expect(first.status).toBe(201);
      expect(second.status).toBe(200);
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(second.body.data.transaction).toEqual(first.body.data.transaction);
      expect(await t.count('los.repayment_transactions')).toBe(1);
    });

    it('rejects paying an already-paid instalment with a new key', async () => {
      const { applicant, id } = await t.approvedLoan();
      await pay(id, applicant.token, 1, 'first-key-1234').expect(201);
      const res = await pay(id, applicant.token, 1, 'second-key-1234');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSTALLMENT_ALREADY_PAID');
      expect(await t.count('los.repayment_transactions')).toBe(1);
    });

    it('rejects reusing a key for a different instalment', async () => {
      const { applicant, id } = await t.approvedLoan();
      await pay(id, applicant.token, 1, 'reused-key-1234').expect(201);
      const res = await pay(id, applicant.token, 2, 'reused-key-1234');
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await t.count('los.repayment_transactions')).toBe(1);
    });

    it('creates exactly one transaction for 5 concurrent requests with the same key', async () => {
      const { applicant, id } = await t.approvedLoan();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => pay(id, applicant.token, 1, 'concurrent-same-key')),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
      const refs = new Set(results.map((r) => r.body.data.transaction.transactionRef));
      expect(refs.size).toBe(1);
      expect(await t.count('los.repayment_transactions')).toBe(1);
    });

    it('creates exactly one transaction for 5 concurrent requests with different keys', async () => {
      const { applicant, id } = await t.approvedLoan();
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) => pay(id, applicant.token, 1, `concurrent-key-${i}`)),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(4);
      expect(await t.count('los.repayment_transactions')).toBe(1);
    });
  });

  it('enforces paying instalments in order', async () => {
    const { applicant, id } = await t.approvedLoan();
    const res = await pay(id, applicant.token, 3, 'out-of-order-key');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSTALLMENT_OUT_OF_ORDER');
    expect(res.body.error.message).toBe('Instalment 1 must be paid first');
  });

  it('returns 404 for an instalment that does not exist', async () => {
    const { applicant, id } = await t.approvedLoan({ tenureMonths: 6, loanAmount: 100_000 });
    const res = await pay(id, applicant.token, 99, 'no-such-instalment');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('INSTALLMENT_NOT_FOUND');
  });

  it('closes the loan when the last instalment is paid', async () => {
    const { applicant, id } = await t.approvedLoan({ tenureMonths: 6, loanAmount: 10_000 });
    let last;
    for (let i = 1; i <= 6; i++) last = await pay(id, applicant.token, i, `close-loan-key-${i}`);
    expect(last!.status).toBe(201);
    expect(last!.body.data.loanClosed).toBe(true);

    const view = (await repayments(id, applicant.token)).body.data;
    expect(view.status).toBe('CLOSED');
    expect(view.summary).toMatchObject({ paidInstallments: 6, outstanding: 0, nextDue: null });
    expect(view.summary.totalPaid).toBeCloseTo(view.summary.totalPayable, 2);

    const history = await t
      .api()
      .get(`/api/los/applications/${id}/history`)
      .set(bearer(applicant.token));
    expect(history.body.data.at(-1)).toMatchObject({ fromStatus: 'APPROVED', toStatus: 'CLOSED' });

    const after = await pay(id, applicant.token, 1, 'after-closed-key');
    expect(after.status).toBe(409);
  });

  it('forbids admins from paying and hides the loan from other applicants', async () => {
    const { admin, id } = await t.approvedLoan();
    expect((await pay(id, admin.token, 1, 'admin-pay-key-1')).status).toBe(403);
    const stranger = await t.registerApplicant();
    expect((await pay(id, stranger.token, 1, 'stranger-key-12')).status).toBe(404);
    expect(await t.count('los.repayment_transactions')).toBe(0);
  });
});
