import { expect, type Locator, type Page } from '@playwright/test';

export class ApplicationDetailPage {
  readonly reference: Locator;
  readonly statusBadge: Locator;
  readonly error: Locator;
  readonly decisionNote: Locator;
  readonly timelineEntries: Locator;
  readonly repaymentSection: Locator;
  readonly scheduleRows: Locator;
  readonly payNextButton: Locator;
  readonly paymentMessage: Locator;
  readonly transactionRows: Locator;

  constructor(readonly page: Page) {
    this.reference = page.getByTestId('application-reference');
    this.statusBadge = page.getByTestId('status-badge').first();
    this.error = page.getByTestId('application-error');
    this.decisionNote = page.getByTestId('decision-note');
    this.timelineEntries = page.getByTestId('timeline-entry');
    this.repaymentSection = page.getByTestId('repayment-section');
    this.scheduleRows = page.locator('[data-testid^="schedule-row-"]');
    this.payNextButton = page.getByTestId('pay-next-button');
    this.paymentMessage = page.getByTestId('payment-message');
    this.transactionRows = page.getByTestId('transaction-row');
  }

  async goto(id: string) {
    await this.page.goto(`/applications/${id}`);
  }

  scheduleRow(n: number) {
    return this.page.getByTestId(`schedule-row-${n}`);
  }

  async expectLoaded() {
    await expect(this.reference).toBeVisible();
  }
}
