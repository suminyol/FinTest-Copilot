import { expect, test } from '../../src/fixtures/index.js';
import { expectApiError } from '../../src/api/LoanApi.js';
import { idempotencyKey } from '../../src/data/factories.js';
import {
  expectConsistentBalances,
  expectConsistentSchedule,
  type Repayments,
} from '../../src/utils/assertions.js';

test.describe('Repayment API', () => {
  test(
    'duplicate repayment protection',
    { tag: '@REPAY-API-001' },
    async ({ api, approvedLoan }) => {
      const { applicant, id } = approvedLoan;
      const key = idempotencyKey();
      const first = await api.pay(applicant.token, id, 1, key);
      expect(first.status(), await first.text()).toBe(201);
      const original = (await first.json()).data.transaction;

      const repeat = await api.pay(applicant.token, id, 1, key);
      expect(repeat.status(), `repeat must replay, got ${await repeat.text()}`).toBe(200);
      expect(repeat.headers()['idempotent-replayed']).toBe('true');
      expect((await repeat.json()).data).toMatchObject({
        replayed: true,
        transaction: { id: original.id },
      });

      const r: Repayments = (await (await api.getRepayments(applicant.token, id)).json()).data;
      expect(r.transactions).toHaveLength(1);
      expect(r.summary.paidInstallments).toBe(1);
    },
  );

  test(
    'balance and transaction consistency',
    { tag: '@REPAY-API-002' },
    async ({ api, approvedLoan }) => {
      const { applicant, id, loanAmount, tenureMonths } = approvedLoan;
      for (const n of [1, 2, 3]) {
        const res = await api.pay(applicant.token, id, n, idempotencyKey());
        expect(res.status(), await res.text()).toBe(201);
      }
      const r: Repayments = (await (await api.getRepayments(applicant.token, id)).json()).data;
      expectConsistentSchedule(r, loanAmount, tenureMonths);
      expectConsistentBalances(r);
      expect(r.summary).toMatchObject({ paidInstallments: 3, nextDue: { installmentNo: 4 } });
    },
  );

  test(
    'invalid repayments are rejected',
    { tag: '@REPAY-API-003' },
    async ({ api, approvedLoan }) => {
      const { applicant, id } = approvedLoan;
      await expectApiError(
        await api.pay(applicant.token, id, 2, idempotencyKey()),
        409,
        'INSTALLMENT_OUT_OF_ORDER',
      );
      expect((await api.pay(applicant.token, id, 1, idempotencyKey())).status()).toBe(201);
      await expectApiError(
        await api.pay(applicant.token, id, 1, idempotencyKey()),
        409,
        'INSTALLMENT_ALREADY_PAID',
      );
      await expectApiError(
        await api.pay(applicant.token, id, 99, idempotencyKey()),
        404,
        'INSTALLMENT_NOT_FOUND',
      );
      await expectApiError(
        await api.pay(applicant.token, id, 0, idempotencyKey()),
        400,
        'VALIDATION_ERROR',
      );

      const pending = await api.newApplicant();
      const submitted = await api.createApplicationOrFail(pending.token);
      await expectApiError(
        await api.pay(pending.token, submitted.id, 1, idempotencyKey()),
        409,
        'LOAN_NOT_ACTIVE',
      );

      const r: Repayments = (await (await api.getRepayments(applicant.token, id)).json()).data;
      expect(r.transactions).toHaveLength(1);
      expectConsistentBalances(r);
    },
  );
});
