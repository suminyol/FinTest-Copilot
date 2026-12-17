import type { Locator, Page } from '@playwright/test';

/** Header and navigation shared by every signed-in page. */
export class AppShell {
  readonly currentUser: Locator;
  readonly logoutButton: Locator;
  readonly navAdmin: Locator;
  readonly navDashboard: Locator;
  readonly navNewApplication: Locator;

  constructor(readonly page: Page) {
    this.currentUser = page.getByTestId('current-user');
    this.logoutButton = page.getByTestId('logout-button');
    this.navAdmin = page.getByTestId('nav-admin');
    this.navDashboard = page.getByTestId('nav-dashboard');
    this.navNewApplication = page.getByTestId('nav-new-application');
  }

  sessionToken() {
    return this.page.evaluate(() => sessionStorage.getItem('fintest.token'));
  }
}
