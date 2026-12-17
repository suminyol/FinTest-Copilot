/**
 * Business rules for the simulated Loan Origination System.
 * Every rule is deterministic: the same input always gives the same result.
 * All values are fictional and for testing purposes only.
 */
export const LOAN_RULES = {
  currency: 'INR',
  minLoanAmount: 10_000,
  maxLoanAmount: 1_000_000,
  minTenureMonths: 6,
  maxTenureMonths: 60,
  minApplicantAge: 21,
  maxApplicantAge: 60,
  minMonthlyIncome: 25_000,
  minCreditScore: 650,
  /** (existing EMIs + new EMI) / monthly income must not exceed this. */
  maxDebtToIncomeRatio: 0.5,
} as const;

/** Annual interest rate by simulated credit score band (first match wins). */
export const INTEREST_RATE_BANDS: ReadonlyArray<{ minScore: number; annualRatePercent: number }> = [
  { minScore: 800, annualRatePercent: 10.5 },
  { minScore: 750, annualRatePercent: 11.5 },
  { minScore: 700, annualRatePercent: 13 },
  { minScore: 650, annualRatePercent: 14.5 },
  { minScore: 300, annualRatePercent: 18 },
];

export function interestRateFor(creditScore: number): number {
  const band = INTEREST_RATE_BANDS.find((b) => creditScore >= b.minScore);
  // Scores are validated to 300-900, so a band always matches.
  return (band ?? INTEREST_RATE_BANDS[INTEREST_RATE_BANDS.length - 1]!).annualRatePercent;
}

export const EMPLOYMENT_TYPES = ['SALARIED', 'SELF_EMPLOYED'] as const;
export const LOAN_PURPOSES = [
  'PERSONAL',
  'EDUCATION',
  'MEDICAL',
  'HOME_RENOVATION',
  'VEHICLE',
  'BUSINESS',
  'OTHER',
] as const;
export const APPLICATION_STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED', 'CLOSED'] as const;

export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export type LoanPurpose = (typeof LOAN_PURPOSES)[number];
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
