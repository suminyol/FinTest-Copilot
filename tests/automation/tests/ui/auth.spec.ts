import { expect, test } from '../../src/fixtures/index.js';

test.describe('Authentication (UI)', () => {
  test(
    'login with valid credentials',
    { tag: '@AUTH-LOGIN-001' },
    async ({ page, loginPage, shell, applicant }) => {
      await loginPage.goto();
      await loginPage.login(applicant.email, applicant.password);
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(shell.currentUser).toContainText(applicant.user.fullName);
      expect(await shell.sessionToken()).toBeTruthy();
    },
  );

  test(
    'login rejected with invalid credentials',
    { tag: '@AUTH-LOGIN-002' },
    async ({ page, loginPage, shell, applicant }) => {
      await loginPage.goto();
      await loginPage.login(applicant.email, `${applicant.password}x`);
      await expect(loginPage.error).toHaveText('Email or password is incorrect');
      await expect(page).toHaveURL(/\/login$/);
      expect(await shell.sessionToken()).toBeNull();
    },
  );

  test(
    'login blocked when fields are missing',
    { tag: '@AUTH-LOGIN-003' },
    async ({ page, loginPage, shell }) => {
      const loginCalls: string[] = [];
      page.on('request', (r) => r.url().includes('/auth/login') && loginCalls.push(r.url()));
      await loginPage.goto();
      await loginPage.submit.click();
      await expect(loginPage.fieldError('email')).toHaveText('Email is required');
      await expect(loginPage.fieldError('password')).toHaveText('Password is required');
      await loginPage.email.fill('someone@e2e.fintest.test');
      await loginPage.submit.click();
      await expect(loginPage.fieldError('email')).toBeHidden();
      await expect(loginPage.fieldError('password')).toHaveText('Password is required');
      expect(loginCalls).toEqual([]);
      expect(await shell.sessionToken()).toBeNull();
    },
  );

  test('protected pages require authentication', { tag: '@AUTH-ACCESS-001' }, async ({ page }) => {
    for (const path of ['/dashboard', '/admin', '/applications/new']) {
      await page.goto(path);
      await expect(page, `${path} should redirect`).toHaveURL(/\/login$/);
      await expect(page.getByTestId('login-form')).toBeVisible();
    }
  });

  test(
    'logout ends the session',
    { tag: '@AUTH-LOGOUT-001' },
    async ({ page, loginPage, shell, applicant }) => {
      await loginPage.goto();
      await loginPage.login(applicant.email, applicant.password);
      await expect(shell.currentUser).toContainText(applicant.user.fullName);
      await shell.logoutButton.click();
      await expect(page).toHaveURL(/\/login$/);
      expect(await shell.sessionToken()).toBeNull();
      await page.goto('/dashboard');
      await expect(page).toHaveURL(/\/login$/);
      await expect(shell.currentUser).toBeHidden();
    },
  );
});
