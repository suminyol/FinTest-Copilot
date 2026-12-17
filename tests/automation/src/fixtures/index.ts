import { test as base, expect, request as playwrightRequest, type Page } from '@playwright/test';
import { LoanApi, type Session } from '../api/LoanApi.js';
import { env } from '../config/env.js';
import { AdminDashboardPage, AdminReviewPage } from '../pages/AdminPages.js';
import { AppShell } from '../pages/AppShell.js';
import { ApplicationDetailPage } from '../pages/ApplicationDetailPage.js';
import { LoginPage } from '../pages/LoginPage.js';
import { NewApplicationPage } from '../pages/NewApplicationPage.js';

interface ApprovedLoan {
  applicant: Session;
  id: string;
  referenceNo: string;
  loanAmount: number;
  tenureMonths: number;
}

interface TestFixtures {
  api: LoanApi;
  /** A freshly registered applicant, unique to this test. */
  applicant: Session;
  /** Fresh applicant with an approved 12-month INR 1,20,000 loan. */
  approvedLoan: ApprovedLoan;
  loginPage: LoginPage;
  shell: AppShell;
  newApplicationPage: NewApplicationPage;
  detailPage: ApplicationDetailPage;
  adminDashboard: AdminDashboardPage;
  adminReview: AdminReviewPage;
}

interface WorkerFixtures {
  /** Seeded admin session (credentials from the environment). */
  admin: Session;
  /** Seeded QA engineer session. */
  qaEngineer: Session;
}

/**
 * Starts the tab with an existing session token, skipping the login form.
 * The token is injected once per tab, so a later logout really ends the session.
 */
export async function signIn(page: Page, session: Session) {
  await page.addInitScript((token) => {
    if (sessionStorage.getItem('e2e.injected')) return;
    sessionStorage.setItem('e2e.injected', '1');
    sessionStorage.setItem('fintest.token', token);
  }, session.token);
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  // Always talks to the API host directly, whatever page baseURL the project uses.
  api: async ({}, use) => {
    const ctx = await playwrightRequest.newContext({ baseURL: env.apiUrl });
    await use(new LoanApi(ctx));
    await ctx.dispose();
  },
  admin: [
    async ({}, use) => {
      const ctx = await playwrightRequest.newContext({ baseURL: env.apiUrl });
      await use(await new LoanApi(ctx).loginOrFail(env.adminEmail, env.adminPassword));
      await ctx.dispose();
    },
    { scope: 'worker' },
  ],
  qaEngineer: [
    async ({}, use) => {
      const ctx = await playwrightRequest.newContext({ baseURL: env.apiUrl });
      await use(await new LoanApi(ctx).loginOrFail(env.qaEmail, env.qaPassword));
      await ctx.dispose();
    },
    { scope: 'worker' },
  ],
  applicant: async ({ api }, use) => {
    await use(await api.newApplicant());
  },
  approvedLoan: async ({ api, admin }, use) => {
    const applicant = await api.newApplicant();
    const loanAmount = 120_000;
    const tenureMonths = 12;
    const app = await api.createApplicationOrFail(applicant.token, { loanAmount, tenureMonths });
    const res = await api.approve(admin.token, app.id, 'Approved by automated test setup');
    expect(res.status(), await res.text()).toBe(200);
    await use({ applicant, id: app.id, referenceNo: app.referenceNo, loanAmount, tenureMonths });
  },
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  shell: async ({ page }, use) => use(new AppShell(page)),
  newApplicationPage: async ({ page }, use) => use(new NewApplicationPage(page)),
  detailPage: async ({ page }, use) => use(new ApplicationDetailPage(page)),
  adminDashboard: async ({ page }, use) => use(new AdminDashboardPage(page)),
  adminReview: async ({ page }, use) => use(new AdminReviewPage(page)),
});

export { expect };
