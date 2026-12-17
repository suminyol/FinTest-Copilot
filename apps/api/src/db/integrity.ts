import type { Queryable } from './pool.js';

/**
 * Read-only database validation checks for the loan system under test.
 * Each check is a SELECT that returns the offending rows; an empty result
 * means the check passed. Nothing here writes to the database.
 */
export interface IntegrityCheck {
  key: string;
  title: string;
  description: string;
  sql: string;
}

export const INTEGRITY_CHECKS: readonly IntegrityCheck[] = [
  {
    key: 'applicant-role',
    title: 'Applications belong to applicant accounts',
    description: 'Every loan application is owned by a user with the APPLICANT role.',
    sql: `SELECT a.reference_no, u.email, u.role
            FROM los.loan_applications a JOIN los.users u ON u.id = a.applicant_id
           WHERE u.role <> 'APPLICANT'`,
  },
  {
    key: 'single-pending-application',
    title: 'No duplicate pending applications',
    description: 'An applicant has at most one application awaiting a decision.',
    sql: `SELECT applicant_id, count(*)::int AS pending
            FROM los.loan_applications WHERE status = 'SUBMITTED'
           GROUP BY applicant_id HAVING count(*) > 1`,
  },
  {
    key: 'loan-amount-and-tenure-rules',
    title: 'Loan amount and tenure within business rules',
    description: 'Amount is INR 10,000 to 10,00,000 and tenure is 6 to 60 months.',
    sql: `SELECT reference_no, loan_amount, tenure_months FROM los.loan_applications
           WHERE loan_amount NOT BETWEEN 10000 AND 1000000 OR tenure_months NOT BETWEEN 6 AND 60`,
  },
  {
    key: 'status-history-consistent',
    title: 'Status history matches current status',
    description: 'The latest status-history entry of each application equals its current status.',
    sql: `SELECT a.reference_no, a.status, h.to_status AS last_history_status
            FROM los.loan_applications a
            LEFT JOIN LATERAL (
              SELECT to_status FROM los.application_status_history
               WHERE application_id = a.id ORDER BY changed_at DESC, id DESC LIMIT 1
            ) h ON true
           WHERE h.to_status IS DISTINCT FROM a.status`,
  },
  {
    key: 'schedule-complete',
    title: 'Approved loans have a complete schedule',
    description:
      'Approved and closed loans have one instalment per month of tenure, numbered 1..N.',
    sql: `SELECT a.reference_no, a.tenure_months, count(s.id)::int AS installments,
                 coalesce(max(s.installment_no), 0) AS max_no
            FROM los.loan_applications a
            LEFT JOIN los.repayment_schedule s ON s.application_id = a.id
           WHERE a.status IN ('APPROVED', 'CLOSED')
           GROUP BY a.id
          HAVING count(s.id) <> a.tenure_months OR coalesce(max(s.installment_no), 0) <> a.tenure_months`,
  },
  {
    key: 'schedule-only-for-approved',
    title: 'No schedule for undecided or rejected loans',
    description: 'Submitted and rejected applications have no repayment schedule.',
    sql: `SELECT a.reference_no, a.status, count(*)::int AS installments
            FROM los.loan_applications a JOIN los.repayment_schedule s ON s.application_id = a.id
           WHERE a.status IN ('SUBMITTED', 'REJECTED') GROUP BY a.id`,
  },
  {
    key: 'schedule-principal-sum',
    title: 'Schedule principal equals loan amount',
    description: 'The principal of all instalments adds up to the loan amount.',
    sql: `SELECT a.reference_no, a.loan_amount, sum(s.principal) AS principal_total
            FROM los.loan_applications a JOIN los.repayment_schedule s ON s.application_id = a.id
           GROUP BY a.id HAVING sum(s.principal) <> a.loan_amount`,
  },
  {
    key: 'schedule-balances-chain',
    title: 'Schedule balances are consistent',
    description:
      'Each instalment closes at opening minus principal, opens at the previous closing balance, and the last closes at zero.',
    sql: `SELECT a.reference_no, s.installment_no, s.opening_balance, s.principal, s.closing_balance
            FROM los.repayment_schedule s
            JOIN los.loan_applications a ON a.id = s.application_id
            LEFT JOIN los.repayment_schedule p
                   ON p.application_id = s.application_id AND p.installment_no = s.installment_no - 1
           WHERE s.closing_balance <> s.opening_balance - s.principal
              OR s.emi_amount <> s.principal + s.interest
              OR (s.installment_no = 1 AND s.opening_balance <> a.loan_amount)
              OR (p.id IS NOT NULL AND s.opening_balance <> p.closing_balance)
              OR (s.installment_no = a.tenure_months AND s.closing_balance <> 0)`,
  },
  {
    key: 'paid-installments-have-transaction',
    title: 'Every paid instalment has exactly one transaction',
    description:
      'Paid instalments have one transaction for the EMI amount; due instalments have none.',
    sql: `SELECT a.reference_no, s.installment_no, s.status, count(t.id)::int AS transactions,
                 coalesce(sum(t.amount), 0) AS paid_amount, s.emi_amount
            FROM los.repayment_schedule s
            JOIN los.loan_applications a ON a.id = s.application_id
            LEFT JOIN los.repayment_transactions t ON t.installment_id = s.id
           GROUP BY a.reference_no, s.id
          HAVING (s.status = 'PAID' AND (count(t.id) <> 1 OR sum(t.amount) <> s.emi_amount))
              OR (s.status = 'DUE' AND count(t.id) > 0)`,
  },
  {
    key: 'transactions-match-loan',
    title: 'Transactions reference their own loan and owner',
    description:
      "A transaction's instalment belongs to the same application, and the payer is the applicant.",
    sql: `SELECT t.transaction_ref, a.reference_no
            FROM los.repayment_transactions t
            JOIN los.repayment_schedule s ON s.id = t.installment_id
            JOIN los.loan_applications a ON a.id = t.application_id
           WHERE s.application_id <> t.application_id OR t.paid_by <> a.applicant_id`,
  },
  {
    key: 'repayments-in-order',
    title: 'Instalments are paid in order',
    description: 'No instalment is paid while an earlier one is still due.',
    sql: `SELECT a.reference_no, s.installment_no
            FROM los.repayment_schedule s
            JOIN los.loan_applications a ON a.id = s.application_id
           WHERE s.status = 'PAID' AND EXISTS (
             SELECT 1 FROM los.repayment_schedule e
              WHERE e.application_id = s.application_id AND e.installment_no < s.installment_no
                AND e.status = 'DUE')`,
  },
  {
    key: 'loan-closure-consistent',
    title: 'Loan closure matches repayment state',
    description: 'A loan is CLOSED exactly when all its instalments are paid.',
    sql: `SELECT a.reference_no, a.status, count(*) FILTER (WHERE s.status = 'DUE')::int AS due
            FROM los.loan_applications a JOIN los.repayment_schedule s ON s.application_id = a.id
           WHERE a.status IN ('APPROVED', 'CLOSED') GROUP BY a.id
          HAVING (a.status = 'CLOSED') <> (count(*) FILTER (WHERE s.status = 'DUE') = 0)`,
  },
];

export interface IntegrityResult {
  key: string;
  title: string;
  description: string;
  passed: boolean;
  violationCount: number;
  /** First few offending rows, for diagnosis. */
  sample: Record<string, unknown>[];
}

export interface IntegrityReport {
  checkedAt: string;
  passed: boolean;
  checks: IntegrityResult[];
}

export async function runIntegrityChecks(db: Queryable): Promise<IntegrityReport> {
  const checks: IntegrityResult[] = [];
  for (const check of INTEGRITY_CHECKS) {
    const { rows } = await db.query<Record<string, unknown>>(check.sql);
    checks.push({
      key: check.key,
      title: check.title,
      description: check.description,
      passed: rows.length === 0,
      violationCount: rows.length,
      sample: rows.slice(0, 5),
    });
  }
  return {
    checkedAt: new Date().toISOString(),
    passed: checks.every((c) => c.passed),
    checks,
  };
}
