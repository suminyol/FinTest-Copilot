import { expect, signIn, test } from '../../src/fixtures/index.js';
import { validApplication } from '../../src/data/factories.js';
import { expectedEmi, formatINR } from '../../src/utils/assertions.js';
import type { LoanApi } from '../../src/api/LoanApi.js';

test.describe('Loan application (UI)', () => {
  test.beforeEach(async ({ page, applicant, newApplicationPage }) => {
    await signIn(page, applicant);
    await newApplicationPage.goto();
  });

  test(
    'submit a valid loan application',
    { tag: '@LOAN-SUBMIT-001' },
    async ({ page, newApplicationPage, detailPage, api, applicant }) => {
      await newApplicationPage.fill(validApplication({ loanAmount: 250_000, tenureMonths: 24 }));
      await newApplicationPage.submit();
      await expect(page).toHaveURL(/\/applications\/[0-9a-f-]{36}$/);
      await expect(detailPage.reference).toHaveText(/^LN-\d{6}$/);
      await expect(detailPage.statusBadge).toHaveText('Under review');
      await expect(page.getByTestId('detail-amount')).toHaveText(formatINR(250_000));
      // The record really exists for this applicant.
      const list = await (await api.listApplications(applicant.token)).json();
      expect(list.data).toHaveLength(1);
      expect(list.data[0]).toMatchObject({
        status: 'SUBMITTED',
        loan: { amount: 250_000, tenureMonths: 24 },
      });
    },
  );

  const rejected = async (api: LoanApi, token: string) => {
    const list = await (await api.listApplications(token)).json();
    expect(list.data, 'no application must be created').toHaveLength(0);
  };

  test(
    'reject loan amount below minimum',
    { tag: '@LOAN-VALID-001' },
    async ({ newApplicationPage, api, applicant }) => {
      await newApplicationPage.fill(validApplication({ loanAmount: 9_999 }));
      await newApplicationPage.submit();
      await expect(newApplicationPage.fieldError('loanAmount')).toHaveText(
        'Loan amount must be at least ₹10,000',
      );
      await rejected(api, applicant.token);
    },
  );

  test(
    'reject loan amount above maximum',
    { tag: '@LOAN-VALID-002' },
    async ({ newApplicationPage, api, applicant }) => {
      await newApplicationPage.fill(validApplication({ loanAmount: 1_000_001 }));
      await newApplicationPage.submit();
      await expect(newApplicationPage.fieldError('loanAmount')).toHaveText(
        'Loan amount must be at most ₹10,00,000',
      );
      await rejected(api, applicant.token);
    },
  );

  test(
    'reject missing mandatory details',
    { tag: '@LOAN-VALID-003' },
    async ({ newApplicationPage, api, applicant }) => {
      await newApplicationPage.fill(validApplication());
      for (const f of ['fullName', 'employerName', 'city'])
        await newApplicationPage.field(f).fill('   ');
      await newApplicationPage.field('phone').fill('');
      await newApplicationPage.submit();
      await expect(newApplicationPage.fieldError('fullName')).toHaveText(
        'Full name cannot be empty',
      );
      await expect(newApplicationPage.fieldError('employerName')).toHaveText(
        'Employer / business name cannot be empty',
      );
      await expect(newApplicationPage.fieldError('city')).toHaveText('City cannot be empty');
      await expect(newApplicationPage.fieldError('phone')).toBeVisible();
      await rejected(api, applicant.token);
    },
  );

  test(
    'reject invalid tenure',
    { tag: '@LOAN-VALID-004' },
    async ({ newApplicationPage, api, applicant }) => {
      await newApplicationPage.fill(validApplication({ tenureMonths: 5 }));
      await newApplicationPage.submit();
      await expect(newApplicationPage.fieldError('tenureMonths')).toContainText(
        'at least 6 months',
      );
      await newApplicationPage.field('tenureMonths').fill('61');
      await newApplicationPage.submit();
      await expect(newApplicationPage.fieldError('tenureMonths')).toContainText(
        'at most 60 months',
      );
      await rejected(api, applicant.token);
    },
  );

  test(
    'eligibility preview shows correct rate and EMI',
    { tag: '@LOAN-ELIG-001' },
    async ({ newApplicationPage }) => {
      await newApplicationPage.fill(
        validApplication({ creditScore: 760, loanAmount: 300_000, tenureMonths: 36 }),
      );
      await newApplicationPage.checkEligibilityButton.click();
      const panel = newApplicationPage.eligibilityPanel;
      await expect(panel.getByTestId('eligibility-badge')).toHaveAttribute(
        'data-eligibility',
        'ELIGIBLE',
      );
      await expect(panel.getByTestId('eligibility-rate')).toHaveText('11.5% p.a.');
      await expect(panel.getByTestId('eligibility-emi')).toHaveText(
        formatINR(expectedEmi(300_000, 11.5, 36)),
      );
    },
  );
});

test.describe('Application status (UI)', () => {
  test(
    'application status updates after admin decision',
    { tag: '@LOAN-STATUS-001' },
    async ({ page, api, applicant, admin, detailPage }) => {
      const app = await api.createApplicationOrFail(applicant.token);
      await signIn(page, applicant);
      await detailPage.goto(app.id);
      await expect(detailPage.statusBadge).toHaveText('Under review');

      const decision = await api.approve(admin.token, app.id, 'Income verified for automated test');
      expect(decision.status()).toBe(200);

      await page.reload();
      await expect(detailPage.statusBadge).toHaveText('Approved');
      await expect(detailPage.decisionNote).toContainText('Income verified for automated test');
      await expect(detailPage.timelineEntries).toHaveCount(2);
      await expect(detailPage.repaymentSection).toBeVisible();
    },
  );
});
