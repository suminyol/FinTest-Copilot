import { expect, signIn, test } from '../../src/fixtures/index.js';
import {
  expectConsistentBalances,
  expectConsistentSchedule,
  formatINR,
  type Repayments,
} from '../../src/utils/assertions.js';

test.describe('Repayment (UI)', () => {
  test(
    'successful simulated repayment',
    { tag: '@REPAY-UI-001' },
    async ({ page, api, approvedLoan, detailPage }) => {
      const { applicant, id } = approvedLoan;
      await signIn(page, applicant);
      await detailPage.goto(id);
      await expect(detailPage.scheduleRow(1)).toContainText('Due');
      await detailPage.payNextButton.click();
      await expect(detailPage.paymentMessage).toBeVisible();
      await expect(detailPage.scheduleRow(1)).toContainText('Paid');
      await expect(detailPage.scheduleRow(2)).toContainText('Due');
      await expect(detailPage.transactionRows).toHaveCount(1);
      await expect(detailPage.payNextButton).toContainText('Pay instalment 2');

      const r: Repayments = (await (await api.getRepayments(applicant.token, id)).json()).data;
      expect(r.transactions).toHaveLength(1);
      expect(r.transactions[0]!.installmentNo).toBe(1);
      expectConsistentBalances(r);
    },
  );

  test(
    'repayment schedule is complete and consistent',
    { tag: '@REPAY-UI-002' },
    async ({ page, api, approvedLoan, detailPage }) => {
      const { applicant, id, loanAmount, tenureMonths } = approvedLoan;
      const r: Repayments = (await (await api.getRepayments(applicant.token, id)).json()).data;
      expectConsistentSchedule(r, loanAmount, tenureMonths);

      await signIn(page, applicant);
      await detailPage.goto(id);
      await expect(detailPage.scheduleRows).toHaveCount(tenureMonths);
      // The UI shows the same figures the API computed.
      for (const row of [r.schedule[0]!, r.schedule.at(-1)!]) {
        const ui = detailPage.scheduleRow(row.installmentNo);
        await expect(ui).toContainText(formatINR(row.emiAmount));
        await expect(ui).toContainText(formatINR(row.principal));
      }
      await expect(detailPage.scheduleRow(tenureMonths)).toContainText('₹0');
    },
  );
});
