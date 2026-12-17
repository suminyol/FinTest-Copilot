import { ageOn } from './dates.js';
import { calculateEmiPaise } from './emi.js';
import { toPaise, toRupees } from './money.js';
import { interestRateFor, LOAN_RULES } from './rules.js';

export interface EligibilityInput {
  dateOfBirth: string;
  monthlyIncome: number;
  existingMonthlyEmi: number;
  creditScore: number;
  loanAmount: number;
  tenureMonths: number;
}

export type EligibilityRule = 'AGE' | 'MIN_INCOME' | 'CREDIT_SCORE' | 'DEBT_TO_INCOME';

export interface EligibilityCheck {
  rule: EligibilityRule;
  passed: boolean;
  message: string;
}

export interface EligibilityResult {
  status: 'ELIGIBLE' | 'NOT_ELIGIBLE';
  annualInterestRate: number;
  emiAmount: number;
  debtToIncomeRatio: number;
  applicantAge: number;
  evaluatedOn: string;
  checks: EligibilityCheck[];
}

const inr = (n: number) => `INR ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Deterministic eligibility decision. Amount/tenure ranges are input
 * validation (rejected before this runs); this function decides whether a
 * valid request meets the lending rules. All rules are evaluated so the
 * applicant sees every reason, not only the first.
 */
export function evaluateEligibility(
  input: EligibilityInput,
  asOf: string,
  overrides: { minCreditScore?: number } = {},
): EligibilityResult {
  const rate = interestRateFor(input.creditScore);
  const emiPaise = calculateEmiPaise(toPaise(input.loanAmount), rate, input.tenureMonths);
  const emi = toRupees(emiPaise);
  const incomePaise = toPaise(input.monthlyIncome);
  const totalObligationPaise = toPaise(input.existingMonthlyEmi) + emiPaise;
  const dti = Math.round((totalObligationPaise / incomePaise) * 10_000) / 10_000;
  const age = ageOn(input.dateOfBirth, asOf);

  const { minApplicantAge, maxApplicantAge, minMonthlyIncome, maxDebtToIncomeRatio } = LOAN_RULES;
  const minCreditScore = overrides.minCreditScore ?? LOAN_RULES.minCreditScore;

  const checks: EligibilityCheck[] = [
    {
      rule: 'AGE',
      passed: age >= minApplicantAge && age <= maxApplicantAge,
      message: `Applicant age is ${age}; must be between ${minApplicantAge} and ${maxApplicantAge}.`,
    },
    {
      rule: 'MIN_INCOME',
      passed: input.monthlyIncome >= minMonthlyIncome,
      message: `Monthly income is ${inr(input.monthlyIncome)}; minimum is ${inr(minMonthlyIncome)}.`,
    },
    {
      rule: 'CREDIT_SCORE',
      passed: input.creditScore >= minCreditScore,
      message: `Credit score is ${input.creditScore}; minimum is ${minCreditScore}.`,
    },
    {
      rule: 'DEBT_TO_INCOME',
      passed: totalObligationPaise <= Math.floor(incomePaise * maxDebtToIncomeRatio),
      message: `Total EMIs including this loan would be ${(dti * 100).toFixed(2)}% of income; maximum is ${maxDebtToIncomeRatio * 100}%.`,
    },
  ];

  return {
    status: checks.every((c) => c.passed) ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
    annualInterestRate: rate,
    emiAmount: emi,
    debtToIncomeRatio: dti,
    applicantAge: age,
    evaluatedOn: asOf,
    checks,
  };
}
