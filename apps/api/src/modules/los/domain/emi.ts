import { addMonths } from './dates.js';
import { toRupees } from './money.js';

/**
 * Equated monthly instalment on a reducing balance:
 *   EMI = P * r * (1 + r)^n / ((1 + r)^n - 1), r = annual rate / 12 / 100
 * Input and output in paise.
 */
export function calculateEmiPaise(
  principalPaise: number,
  annualRatePercent: number,
  months: number,
): number {
  if (!Number.isInteger(principalPaise) || principalPaise <= 0) {
    throw new RangeError('principal must be a positive integer number of paise');
  }
  if (!Number.isInteger(months) || months <= 0)
    throw new RangeError('months must be a positive integer');
  if (annualRatePercent <= 0) throw new RangeError('annual rate must be positive');

  const r = annualRatePercent / 12 / 100;
  const growth = (1 + r) ** months;
  return Math.round((principalPaise * r * growth) / (growth - 1));
}

export interface ScheduleRow {
  installmentNo: number;
  dueDate: string;
  openingBalance: number;
  principal: number;
  interest: number;
  emiAmount: number;
  closingBalance: number;
}

/**
 * Builds the full amortisation schedule. The first instalment is due one month
 * after startDate. The final instalment absorbs rounding so the balance ends at
 * exactly zero. Returned amounts are in rupees with 2 decimals.
 */
export function buildRepaymentSchedule(
  principalPaise: number,
  annualRatePercent: number,
  months: number,
  startDate: string,
): ScheduleRow[] {
  const emi = calculateEmiPaise(principalPaise, annualRatePercent, months);
  const r = annualRatePercent / 12 / 100;
  const rows: ScheduleRow[] = [];
  let balance = principalPaise;

  for (let i = 1; i <= months; i++) {
    const interest = Math.round(balance * r);
    const isLast = i === months;
    const principal = isLast ? balance : emi - interest;
    const closing = balance - principal;
    rows.push({
      installmentNo: i,
      dueDate: addMonths(startDate, i),
      openingBalance: toRupees(balance),
      principal: toRupees(principal),
      interest: toRupees(interest),
      emiAmount: toRupees(principal + interest),
      closingBalance: toRupees(closing),
    });
    balance = closing;
  }
  return rows;
}
