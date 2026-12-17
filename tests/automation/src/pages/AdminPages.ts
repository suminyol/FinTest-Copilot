import { expect, type Locator, type Page } from '@playwright/test';

export class AdminDashboardPage {
  readonly stats: Locator;
  readonly table: Locator;

  constructor(readonly page: Page) {
    this.stats = page.getByTestId('admin-stats');
    this.table = page.getByTestId('admin-applications-table');
  }

  async goto() {
    await this.page.goto('/admin');
    await expect(this.stats).toBeVisible();
  }

  row(referenceNo: string) {
    return this.page.getByTestId(`admin-row-${referenceNo}`);
  }

  reviewLink(referenceNo: string) {
    return this.page.getByTestId(`review-${referenceNo}`);
  }
}

export class AdminReviewPage {
  readonly decisionPanel: Locator;
  readonly approveButton: Locator;
  readonly rejectButton: Locator;
  readonly noteInput: Locator;
  readonly success: Locator;

  constructor(readonly page: Page) {
    this.decisionPanel = page.getByTestId('decision-panel');
    this.approveButton = page.getByTestId('approve-button');
    this.rejectButton = page.getByTestId('reject-button');
    this.noteInput = page.getByTestId('decision-note-input');
    this.success = page.getByTestId('decision-success');
  }
}
