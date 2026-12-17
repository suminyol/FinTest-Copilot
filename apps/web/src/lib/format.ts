const wholeRupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const withPaise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹10,00,000 for whole rupees; ₹2,57,621.70 (always two decimals) when there are paise. */
export const formatINR = (amount: number) =>
  (Number.isInteger(Math.round(amount * 100) / 100) ? wholeRupees : withPaise).format(amount);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-17' or an ISO timestamp -> '17 Dec 2026' (date part only, no timezone shift for plain dates). */
export function formatDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return value;
  return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

export const humanize = (value: string) =>
  value
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export const RULE_LABELS: Record<string, string> = {
  AGE: 'Applicant age',
  MIN_INCOME: 'Minimum income',
  CREDIT_SCORE: 'Credit score',
  DEBT_TO_INCOME: 'Debt-to-income',
};
