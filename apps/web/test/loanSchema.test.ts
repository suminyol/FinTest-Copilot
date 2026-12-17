import { describe, expect, it } from 'vitest';
import { loanApplicationSchema } from '../src/lib/loanSchema';
import { formatDate, formatINR, humanize } from '../src/lib/format';

const valid = {
  fullName: 'Asha Verma',
  dateOfBirth: '1992-03-14',
  phone: '9876500011',
  addressLine: '12 Lotus Residency',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411001',
  employmentType: 'SALARIED',
  employerName: 'Northwind Analytics',
  monthlyIncome: 85000,
  existingMonthlyEmi: 0,
  creditScore: 772,
  loanPurpose: 'PERSONAL',
  loanAmount: 300000,
  tenureMonths: 36,
};

const firstError = (patch: Record<string, unknown>) => {
  const r = loanApplicationSchema.safeParse({ ...valid, ...patch });
  return r.success ? null : r.error.issues[0]!.message;
};

describe('client loan form schema (mirrors server rules)', () => {
  it('accepts a valid application', () => expect(firstError({})).toBeNull());

  it.each([10_000, 1_000_000])('accepts boundary amount %d', (a) =>
    expect(firstError({ loanAmount: a })).toBeNull(),
  );
  it.each([
    [9_999, 'at least ₹10,000'],
    [1_000_001, 'at most ₹10,00,000'],
    [Number.NaN, 'Loan amount is required'],
    [1500.5, 'whole number'],
  ])('rejects amount %d', (a, msg) => expect(firstError({ loanAmount: a })).toContain(msg));

  it.each([6, 60])('accepts boundary tenure %d', (t) =>
    expect(firstError({ tenureMonths: t })).toBeNull(),
  );
  it.each([5, 61])('rejects tenure %d', (t) =>
    expect(firstError({ tenureMonths: t })).toMatch(/Tenure must be/),
  );

  it.each(['fullName', 'addressLine', 'city', 'state', 'employerName'])('rejects blank %s', (f) => {
    expect(firstError({ [f]: '   ' })).toMatch(/cannot be empty/);
  });
});

describe('formatters', () => {
  it('formats INR with Indian digit grouping', () => {
    expect(formatINR(1_000_000)).toBe('₹10,00,000');
    expect(formatINR(8884.88)).toBe('₹8,884.88');
  });
  it('always shows two decimals when there are paise', () => {
    expect(formatINR(257621.7)).toBe('₹2,57,621.70');
    expect(formatINR(10953.8)).toBe('₹10,953.80');
    expect(formatINR(0)).toBe('₹0');
  });
  it('formats plain dates without timezone shifts', () => {
    expect(formatDate('2026-01-31')).toBe('31 Jan 2026');
    expect(formatDate('2026-12-17T23:59:00.000Z')).toBe('17 Dec 2026');
  });
  it('humanizes enum values', () => expect(humanize('HOME_RENOVATION')).toBe('Home Renovation'));
});
