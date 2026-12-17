import { expect } from '@playwright/test';

export interface Repayments {
  status: string;
  summary: {
    installments: number;
    paidInstallments: number;
    totalPayable: number;
    totalPaid: number;
    outstanding: number;
    nextDue: { installmentNo: number; amount: number } | null;
  };
  schedule: {
    installmentNo: number;
    openingBalance: number;
    principal: number;
    interest: number;
    emiAmount: number;
    closingBalance: number;
    status: 'DUE' | 'PAID';
  }[];
  transactions: { id: string; installmentNo: number; amount: number }[];
}

const paise = (n: number) => Math.round(n * 100);

/** Schedule and balance consistency rules shared by API and UI scenarios. */
export function expectConsistentSchedule(r: Repayments, loanAmount: number, tenureMonths: number) {
  expect(r.schedule).toHaveLength(tenureMonths);
  expect(r.schedule.map((s) => s.installmentNo)).toEqual(
    Array.from({ length: tenureMonths }, (_, i) => i + 1),
  );
  expect(r.schedule.reduce((sum, s) => sum + paise(s.principal), 0)).toBe(paise(loanAmount));
  expect(r.schedule[0]!.openingBalance).toBe(loanAmount);
  r.schedule.forEach((s, i) => {
    expect(paise(s.closingBalance), `closing balance of #${s.installmentNo}`).toBe(
      paise(s.openingBalance) - paise(s.principal),
    );
    expect(paise(s.emiAmount)).toBe(paise(s.principal) + paise(s.interest));
    if (i > 0) expect(s.openingBalance).toBe(r.schedule[i - 1]!.closingBalance);
  });
  expect(r.schedule.at(-1)!.closingBalance).toBe(0);
}

/** Paid + outstanding = total payable, and one transaction per paid instalment. */
export function expectConsistentBalances(r: Repayments) {
  const paid = r.schedule.filter((s) => s.status === 'PAID');
  expect(paise(r.summary.totalPaid) + paise(r.summary.outstanding)).toBe(
    paise(r.summary.totalPayable),
  );
  expect(paise(r.summary.totalPayable)).toBe(
    r.schedule.reduce((s, x) => s + paise(x.emiAmount), 0),
  );
  expect(paise(r.summary.totalPaid)).toBe(paid.reduce((s, x) => s + paise(x.emiAmount), 0));
  expect(r.summary.paidInstallments).toBe(paid.length);
  expect(r.transactions.map((t) => t.installmentNo).sort((a, b) => a - b)).toEqual(
    paid.map((p) => p.installmentNo),
  );
  for (const t of r.transactions) {
    const inst = r.schedule.find((s) => s.installmentNo === t.installmentNo)!;
    expect(t.amount).toBe(inst.emiAmount);
  }
}

/** Reducing-balance EMI in paise, the same formula the API documents. */
export function expectedEmi(amount: number, annualRate: number, months: number): number {
  const r = annualRate / 12 / 100;
  const growth = (1 + r) ** months;
  return Math.round((paise(amount) * r * growth) / (growth - 1)) / 100;
}

/** "₹2,57,621.70" / "₹10,00,000" as rendered by the web app. */
export function formatINR(amount: number): string {
  const whole = Number.isInteger(Math.round(amount * 100) / 100);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}
