import { describe, expect, it } from 'vitest';
import { buildRepaymentSchedule, calculateEmiPaise } from '../../src/modules/los/domain/emi.js';
import { addMonths, ageOn } from '../../src/modules/los/domain/dates.js';

describe('calculateEmiPaise', () => {
  it('matches the textbook value: INR 1,00,000 at 12% for 12 months = INR 8,884.88', () => {
    expect(calculateEmiPaise(100_000_00, 12, 12)).toBe(8_884_88);
  });

  it('rejects invalid inputs', () => {
    expect(() => calculateEmiPaise(0, 12, 12)).toThrow(RangeError);
    expect(() => calculateEmiPaise(100.5, 12, 12)).toThrow(RangeError);
    expect(() => calculateEmiPaise(100_000_00, 0, 12)).toThrow(RangeError);
    expect(() => calculateEmiPaise(100_000_00, 12, 0)).toThrow(RangeError);
  });
});

describe('buildRepaymentSchedule', () => {
  const cases: Array<[number, number, number]> = [
    [10_000, 18, 6], // minimum amount and tenure
    [1_000_000, 10.5, 60], // maximum amount and tenure
    [250_000, 13, 24],
    [77_777, 14.5, 37],
  ];

  it.each(cases)(
    'INR %d at %d%% for %d months amortises to exactly zero',
    (amount, rate, months) => {
      const rows = buildRepaymentSchedule(amount * 100, rate, months, '2026-01-15');
      expect(rows).toHaveLength(months);
      const principalSum = rows.reduce((s, r) => s + Math.round(r.principal * 100), 0);
      expect(principalSum).toBe(amount * 100);
      expect(rows.at(-1)!.closingBalance).toBe(0);
      rows.forEach((row, i) => {
        expect(row.installmentNo).toBe(i + 1);
        expect(row.principal).toBeGreaterThan(0);
        expect(Math.round((row.openingBalance - row.principal) * 100)).toBe(
          Math.round(row.closingBalance * 100),
        );
        expect(Math.round((row.principal + row.interest) * 100)).toBe(
          Math.round(row.emiAmount * 100),
        );
        if (i > 0) expect(row.openingBalance).toBe(rows[i - 1]!.closingBalance);
      });
    },
  );

  it('keeps every EMI equal except a final rounding adjustment of under INR 1', () => {
    const rows = buildRepaymentSchedule(100_000_00, 12, 12, '2026-01-01');
    rows.slice(0, -1).forEach((r) => expect(r.emiAmount).toBe(8884.88));
    expect(Math.abs(rows.at(-1)!.emiAmount - 8884.88)).toBeLessThan(1);
  });

  it('schedules the first instalment one month after the start date', () => {
    const rows = buildRepaymentSchedule(10_000_00, 12, 6, '2026-01-31');
    expect(rows.map((r) => r.dueDate)).toEqual([
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
    ]);
  });
});

describe('date helpers', () => {
  it('addMonths clamps to month end and handles leap years and year rollover', () => {
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });

  it('ageOn counts completed years only', () => {
    expect(ageOn('2005-12-17', '2026-12-17')).toBe(21); // birthday today
    expect(ageOn('2005-12-18', '2026-12-17')).toBe(20); // birthday tomorrow
    expect(ageOn('2004-02-29', '2025-02-28')).toBe(20);
    expect(ageOn('2004-02-29', '2025-03-01')).toBe(21);
  });
});
