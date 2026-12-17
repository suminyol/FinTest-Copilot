import { randomBytes } from 'node:crypto';

/** Fictional, unique test data. Each test creates its own applicant, so tests never share state. */
const unique = () => `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;

export const uniqueEmail = (prefix = 'e2e') => `${prefix}.${unique()}@e2e.fintest.test`;

/** A password that satisfies the rules, generated per run (no credentials in the repo). */
export const newPassword = () => `E2e${randomBytes(6).toString('hex')}9`;

const randomPhone = () => `9${Math.floor(100_000_000 + Math.random() * 899_999_999)}`;

export interface ApplicationData {
  fullName: string;
  dateOfBirth: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  employmentType: 'SALARIED' | 'SELF_EMPLOYED';
  employerName: string;
  monthlyIncome: number;
  existingMonthlyEmi: number;
  creditScore: number;
  loanPurpose: string;
  loanAmount: number;
  tenureMonths: number;
}

/** Meets every eligibility rule: 11.50% p.a. band (credit score 760). */
export const validApplication = (overrides: Partial<ApplicationData> = {}): ApplicationData => ({
  fullName: 'Kavya Iyer',
  dateOfBirth: '1990-05-10',
  phone: randomPhone(),
  addressLine: '14 Test Lane, Koramangala',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560034',
  employmentType: 'SALARIED',
  employerName: 'Fictional Systems Pvt Ltd',
  monthlyIncome: 80_000,
  existingMonthlyEmi: 5_000,
  creditScore: 760,
  loanPurpose: 'PERSONAL',
  loanAmount: 300_000,
  tenureMonths: 36,
  ...overrides,
});

export const eligibilityInput = (overrides: Partial<ApplicationData> = {}) => {
  const a = validApplication(overrides);
  return {
    dateOfBirth: a.dateOfBirth,
    monthlyIncome: a.monthlyIncome,
    existingMonthlyEmi: a.existingMonthlyEmi,
    creditScore: a.creditScore,
    loanAmount: a.loanAmount,
    tenureMonths: a.tenureMonths,
  };
};

export const idempotencyKey = () => `e2e-${unique()}`;
