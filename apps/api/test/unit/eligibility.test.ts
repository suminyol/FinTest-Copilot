import { describe, expect, it } from 'vitest';
import {
  evaluateEligibility,
  type EligibilityInput,
} from '../../src/modules/los/domain/eligibility.js';
import { interestRateFor } from '../../src/modules/los/domain/rules.js';

const AS_OF = '2026-12-17';
const base: EligibilityInput = {
  dateOfBirth: '1990-05-10',
  monthlyIncome: 80_000,
  existingMonthlyEmi: 5_000,
  creditScore: 760,
  loanAmount: 300_000,
  tenureMonths: 36,
};
const failed = (input: Partial<EligibilityInput>) =>
  evaluateEligibility({ ...base, ...input }, AS_OF)
    .checks.filter((c) => !c.passed)
    .map((c) => c.rule);

describe('evaluateEligibility', () => {
  it('approves a profile that meets every rule', () => {
    const result = evaluateEligibility(base, AS_OF);
    expect(result.status).toBe('ELIGIBLE');
    expect(result.checks.every((c) => c.passed)).toBe(true);
    expect(result.annualInterestRate).toBe(11.5);
    expect(result.applicantAge).toBe(36);
  });

  it('is deterministic for the same input and date', () => {
    expect(evaluateEligibility(base, AS_OF)).toEqual(evaluateEligibility({ ...base }, AS_OF));
  });

  describe('age boundary (21-60 inclusive)', () => {
    it.each([
      ['2005-12-18', ['AGE']], // turns 21 tomorrow -> 20
      ['2005-12-17', []], // 21 today
      ['1966-12-17', []], // 60 today
      ['1965-12-18', []], // 60, turns 61 tomorrow
      ['1965-12-17', ['AGE']], // 61 today
    ])('DOB %s -> failed %j', (dob, expected) => {
      expect(failed({ dateOfBirth: dob })).toEqual(expected);
    });
  });

  describe('minimum income boundary (25,000)', () => {
    it('fails at 24,999.99 and passes at 25,000', () => {
      const small = { loanAmount: 10_000, tenureMonths: 60, existingMonthlyEmi: 0 };
      expect(failed({ ...small, monthlyIncome: 24_999.99 })).toEqual(['MIN_INCOME']);
      expect(failed({ ...small, monthlyIncome: 25_000 })).toEqual([]);
    });
  });

  describe('credit score boundary (650)', () => {
    it('fails at 649 and passes at 650', () => {
      expect(failed({ creditScore: 649 })).toEqual(['CREDIT_SCORE']);
      expect(failed({ creditScore: 650 })).toEqual([]);
    });
  });

  describe('debt-to-income boundary (50%)', () => {
    // Take the new loan's EMI from the engine, then set the existing EMI so the
    // total lands exactly on, and one paisa above, 50% of income.
    const income = 40_000;
    const emi = evaluateEligibility({ ...base, monthlyIncome: income }, AS_OF).emiAmount;
    const atLimit = Math.round((income * 0.5 - emi) * 100) / 100;

    it('passes when total EMIs equal exactly 50% of income', () => {
      expect(failed({ monthlyIncome: income, existingMonthlyEmi: atLimit })).toEqual([]);
    });

    it('fails when total EMIs exceed 50% by one paisa', () => {
      expect(failed({ monthlyIncome: income, existingMonthlyEmi: atLimit + 0.01 })).toEqual([
        'DEBT_TO_INCOME',
      ]);
    });
  });

  it('reports every failing rule, not only the first', () => {
    const result = evaluateEligibility(
      { ...base, dateOfBirth: '2010-01-01', monthlyIncome: 20_000, creditScore: 500 },
      AS_OF,
    );
    expect(result.status).toBe('NOT_ELIGIBLE');
    expect(result.checks.filter((c) => !c.passed).map((c) => c.rule)).toEqual([
      'AGE',
      'MIN_INCOME',
      'CREDIT_SCORE',
      'DEBT_TO_INCOME',
    ]);
  });
});

describe('interestRateFor', () => {
  it.each([
    [900, 10.5],
    [800, 10.5],
    [799, 11.5],
    [750, 11.5],
    [749, 13],
    [700, 13],
    [699, 14.5],
    [650, 14.5],
    [649, 18],
    [300, 18],
  ])('score %d -> %d%%', (score, rate) => {
    expect(interestRateFor(score)).toBe(rate);
  });
});
    describe('income boundary (25,000)', () => {
    it('fails just below the minimum income and passes at it', () => {
      expect(failed({ monthlyIncome: 24999 })).toContain('MIN_INCOME');
      expect(failed({ monthlyIncome: 25000 })).not.toContain('MIN_INCOME');
    });
  });
