import { expect, type Locator, type Page } from '@playwright/test';
import type { ApplicationData } from '../data/factories.js';

const TEXT_FIELDS = [
  'fullName',
  'dateOfBirth',
  'phone',
  'addressLine',
  'city',
  'state',
  'pincode',
  'employerName',
] as const;
const NUMBER_FIELDS = [
  'monthlyIncome',
  'existingMonthlyEmi',
  'creditScore',
  'loanAmount',
  'tenureMonths',
] as const;

export class NewApplicationPage {
  readonly form: Locator;
  readonly submitButton: Locator;
  readonly checkEligibilityButton: Locator;
  readonly eligibilityPanel: Locator;
  readonly formError: Locator;

  constructor(readonly page: Page) {
    this.form = page.getByTestId('application-form');
    this.submitButton = page.getByTestId('submit-application');
    this.checkEligibilityButton = page.getByTestId('check-eligibility-button');
    this.eligibilityPanel = page.getByTestId('eligibility-panel');
    this.formError = page.getByTestId('form-error');
  }

  async goto() {
    await this.page.goto('/applications/new');
    await expect(this.form).toBeVisible();
  }

  field(name: string) {
    return this.page.locator(`#${name}`);
  }

  fieldError(name: string) {
    return this.page.getByTestId(`error-${name}`);
  }

  async fill(data: ApplicationData) {
    for (const name of TEXT_FIELDS) await this.field(name).fill(String(data[name]));
    for (const name of NUMBER_FIELDS) await this.field(name).fill(String(data[name]));
    await this.field('employmentType').selectOption(data.employmentType);
    await this.field('loanPurpose').selectOption(data.loanPurpose);
  }

  async submit() {
    await this.submitButton.click();
  }
}
