import { expect, test } from '../../src/fixtures/index.js';
import { expectApiError } from '../../src/api/LoanApi.js';
import { eligibilityInput, validApplication } from '../../src/data/factories.js';

test.describe('Loan application API', () => {
  test('loan amount boundary values', { tag: '@LOAN-API-001' }, async ({ api }) => {
    for (const amount of [10_000, 1_000_000]) {
      const a = await api.newApplicant();
      const res = await api.createApplication(
        a.token,
        validApplication({ loanAmount: amount, monthlyIncome: 500_000 }),
      );
      expect(res.status(), `amount ${amount}: ${await res.text()}`).toBe(201);
      expect((await res.json()).data.loan.amount).toBe(amount);
    }
    for (const amount of [9_999, 1_000_001]) {
      const a = await api.newApplicant();
      const err = await expectApiError(
        await api.createApplication(a.token, validApplication({ loanAmount: amount })),
        400,
        'VALIDATION_ERROR',
      );
      expect(err.details!.map((d) => d.path)).toEqual(['loanAmount']);
      expect((await (await api.listApplications(a.token)).json()).data).toHaveLength(0);
    }
  });

  test('loan tenure boundary values', { tag: '@LOAN-API-002' }, async ({ api }) => {
    for (const tenure of [6, 60]) {
      const a = await api.newApplicant();
      const res = await api.createApplication(a.token, validApplication({ tenureMonths: tenure }));
      expect(res.status(), `tenure ${tenure}: ${await res.text()}`).toBe(201);
    }
    for (const tenure of [5, 61]) {
      const a = await api.newApplicant();
      const err = await expectApiError(
        await api.createApplication(a.token, validApplication({ tenureMonths: tenure })),
        400,
        'VALIDATION_ERROR',
      );
      expect(err.details!.map((d) => d.path)).toEqual(['tenureMonths']);
    }
  });

  test(
    'mandatory applicant fields cannot be empty',
    { tag: '@LOAN-API-003' },
    async ({ api, applicant }) => {
      const blank = await expectApiError(
        await api.createApplication(applicant.token, {
          ...validApplication(),
          fullName: '   ',
          employerName: '',
          city: ' ',
        }),
        400,
        'VALIDATION_ERROR',
      );
      expect(blank.details).toEqual(
        expect.arrayContaining([
          { path: 'fullName', message: 'Full name cannot be empty' },
          expect.objectContaining({ path: 'employerName' }),
          expect.objectContaining({ path: 'city' }),
        ]),
      );
      const { phone: _phone, ...withoutPhone } = validApplication();
      const missing = await expectApiError(
        await api.createApplication(applicant.token, withoutPhone),
        400,
        'VALIDATION_ERROR',
      );
      expect(missing.details).toContainEqual(expect.objectContaining({ path: 'phone' }));
      expect((await (await api.listApplications(applicant.token)).json()).data).toHaveLength(0);
    },
  );

  test(
    'duplicate pending submission is rejected',
    { tag: '@LOAN-API-004' },
    async ({ api, applicant }) => {
      await api.createApplicationOrFail(applicant.token);
      await expectApiError(
        await api.createApplication(applicant.token, validApplication()),
        409,
        'PENDING_APPLICATION_EXISTS',
      );
      const list = (await (await api.listApplications(applicant.token)).json()).data;
      expect(list.filter((a: { status: string }) => a.status === 'SUBMITTED')).toHaveLength(1);
    },
  );

  test(
    'credit score eligibility boundary (649 / 650)',
    { tag: '@LOAN-ELIG-002' },
    async ({ api, applicant }) => {
      const below = await api.checkEligibility(
        applicant.token,
        eligibilityInput({ creditScore: 649 }),
      );
      expect(below.status()).toBe(200);
      const b = (await below.json()).data;
      expect(b.status, 'credit score 649 must not be eligible').toBe('NOT_ELIGIBLE');
      expect(b.checks.find((c: { rule: string }) => c.rule === 'CREDIT_SCORE').passed).toBe(false);

      const at = (
        await (
          await api.checkEligibility(applicant.token, eligibilityInput({ creditScore: 650 }))
        ).json()
      ).data;
      expect(at.status, 'credit score 650 must be eligible').toBe('ELIGIBLE');
      expect(at.checks.every((c: { passed: boolean }) => c.passed)).toBe(true);
    },
  );
});
