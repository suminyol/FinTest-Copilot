import { expect, signIn, test } from '../../src/fixtures/index.js';

test.describe('Authorization (UI)', () => {
  test(
    "applicant cannot view another applicant's application",
    { tag: '@RBAC-UI-001' },
    async ({ page, api, detailPage }) => {
      const owner = await api.newApplicant('Owner Applicant');
      const intruder = await api.newApplicant('Other Applicant');
      const app = await api.createApplicationOrFail(owner.token);

      await signIn(page, intruder);
      await detailPage.goto(app.id);
      await expect(detailPage.error).toContainText('Application not found');
      await expect(detailPage.reference).toBeHidden();
      await expect(page.getByText(app.referenceNo)).toBeHidden();
    },
  );

  test(
    'applicant cannot access admin features',
    { tag: '@RBAC-UI-002' },
    async ({ page, shell, applicant }) => {
      await signIn(page, applicant);
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(shell.navAdmin).toHaveCount(0);
      await expect(page.getByTestId('admin-stats')).toHaveCount(0);
      // The QA platform is staff-only as well.
      await page.goto('/qa');
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByTestId('qa-content')).toHaveCount(0);
    },
  );

  test(
    'admin can access application management',
    { tag: '@RBAC-UI-003' },
    async ({ page, api, admin, adminDashboard, adminReview }) => {
      const applicant = await api.newApplicant();
      const app = await api.createApplicationOrFail(applicant.token);
      await signIn(page, admin);
      await adminDashboard.goto();
      await expect(adminDashboard.stats).toBeVisible();
      await expect(adminDashboard.row(app.referenceNo)).toBeVisible();
      await adminDashboard.reviewLink(app.referenceNo).click();
      await expect(adminReview.decisionPanel).toBeVisible();
      await expect(adminReview.approveButton).toBeEnabled();
      await expect(adminReview.rejectButton).toBeVisible();
    },
  );
});
