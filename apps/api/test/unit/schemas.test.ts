import { describe, expect, it } from 'vitest';
import { createApplicationSchema } from '../../src/modules/los/applications/schemas.js';
import { validApplication } from '../fixtures.js';

const errorsFor = (patch: Record<string, unknown>) => {
  const result = createApplicationSchema.safeParse({ ...validApplication, ...patch });
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('createApplicationSchema', () => {
  it('accepts a valid application', () => {
    expect(errorsFor({})).toEqual([]);
  });

  describe('loan amount (INR 10,000 - 1,000,000)', () => {
    it.each([10_000, 10_001, 999_999, 1_000_000])('accepts %d', (amount) => {
      expect(errorsFor({ loanAmount: amount })).toEqual([]);
    });
    it.each([
      [9_999, 'at least INR 10,000'],
      [1_000_001, 'at most INR 10,00,000'],
      [0, 'at least'],
      [-50_000, 'at least'],
      [50_000.5, 'whole number'],
      ['50000', 'must be a number'],
      [null, 'must be a number'],
      [Number.NaN, 'must be a number'],
      [Number.POSITIVE_INFINITY, 'must be a number'],
    ])('rejects %j', (amount, message) => {
      const errs = errorsFor({ loanAmount: amount });
      expect(errs).toHaveLength(1);
      expect(errs[0]).toContain('loanAmount');
      expect(errs[0]).toContain(message);
    });
  });

  describe('tenure (6 - 60 months)', () => {
    it.each([6, 7, 59, 60])('accepts %d', (t) =>
      expect(errorsFor({ tenureMonths: t })).toEqual([]),
    );
    it.each([5, 61, 0, -6, 12.5, '12'])('rejects %j', (t) => {
      expect(errorsFor({ tenureMonths: t })[0]).toContain('tenureMonths');
    });
  });

  describe('mandatory fields', () => {
    const mandatory = [
      'fullName',
      'dateOfBirth',
      'phone',
      'addressLine',
      'city',
      'state',
      'pincode',
      'employmentType',
      'employerName',
      'monthlyIncome',
      'existingMonthlyEmi',
      'creditScore',
      'loanPurpose',
      'loanAmount',
      'tenureMonths',
    ];
    it.each(mandatory)('rejects a missing %s', (field) => {
      const { [field]: _omit, ...rest } = validApplication as Record<string, unknown>;
      const result = createApplicationSchema.safeParse(rest);
      expect(result.success).toBe(false);
      expect(result.error!.issues[0]!.path).toEqual([field]);
    });

    it.each(['fullName', 'addressLine', 'city', 'state', 'employerName'])(
      'rejects a whitespace-only %s as empty',
      (field) => {
        expect(errorsFor({ [field]: '   ' })).toEqual([expect.stringMatching(/cannot be empty$/)]);
      },
    );
  });

  it('trims text fields', () => {
    const result = createApplicationSchema.parse({ ...validApplication, city: '  Pune  ' });
    expect(result.city).toBe('Pune');
  });

  it('rejects unknown fields such as status (mass assignment)', () => {
    expect(errorsFor({ status: 'APPROVED' })[0]).toMatch(/Unrecognized key/i);
  });

  it.each([
    ['phone', '12345'],
    ['phone', '5876500011'],
    ['pincode', '011001'],
    ['dateOfBirth', '1992-02-30'],
    ['dateOfBirth', '14/03/1992'],
    ['dateOfBirth', '2999-01-01'],
    ['creditScore', 299],
    ['creditScore', 901],
    ['monthlyIncome', 0],
    ['monthlyIncome', 1000.123],
    ['existingMonthlyEmi', -1],
    ['employmentType', 'STUDENT'],
    ['loanPurpose', 'CASINO'],
  ])('rejects invalid %s %j', (field, value) => {
    expect(errorsFor({ [field]: value })[0]).toContain(field);
  });
});
