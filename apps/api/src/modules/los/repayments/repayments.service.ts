import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { withTransaction } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../auth/types.js';
import { getApplicationFor } from '../applications/applications.service.js';
import { insertStatusHistory, lockApplication } from '../applications/applications.repository.js';
import { noFaults, type FaultService } from '../../qa/faults.js';

interface ScheduleRow {
  id: string;
  installment_no: number;
  due_date: string;
  opening_balance: string;
  principal: string;
  interest: string;
  emi_amount: string;
  closing_balance: string;
  status: 'DUE' | 'PAID';
  paid_at: Date | null;
}

interface TransactionRow {
  id: string;
  transaction_ref: string;
  installment_no: number;
  amount: string;
  created_at: Date;
  application_id: string;
  request_hash: string;
}

const toTransaction = (r: TransactionRow) => ({
  id: r.id,
  transactionRef: r.transaction_ref,
  installmentNo: r.installment_no,
  amount: Number(r.amount),
  paidAt: r.created_at.toISOString(),
  simulated: true as const,
});

const TXN_SELECT = `
  SELECT t.id, t.transaction_ref, s.installment_no, t.amount, t.created_at, t.application_id, t.request_hash
  FROM los.repayment_transactions t
  JOIN los.repayment_schedule s ON s.id = t.installment_id`;

export async function getRepayments(
  deps: { pool: pg.Pool },
  user: AuthUser,
  applicationId: string,
) {
  const app = await getApplicationFor(deps, user, applicationId);
  const { rows: schedule } = await deps.pool.query<ScheduleRow>(
    `SELECT id, installment_no, due_date, opening_balance, principal, interest, emi_amount,
            closing_balance, status, paid_at
     FROM los.repayment_schedule WHERE application_id = $1 ORDER BY installment_no`,
    [applicationId],
  );
  const { rows: txns } = await deps.pool.query<TransactionRow>(
    `${TXN_SELECT} WHERE t.application_id = $1 ORDER BY t.created_at, s.installment_no`,
    [applicationId],
  );

  let totalPayablePaise = 0;
  let paidPaise = 0;
  for (const row of schedule) {
    const emi = Math.round(Number(row.emi_amount) * 100);
    totalPayablePaise += emi;
    if (row.status === 'PAID') paidPaise += emi;
  }
  const next = schedule.find((r) => r.status === 'DUE');

  return {
    applicationId,
    status: app.status,
    summary: {
      installments: schedule.length,
      paidInstallments: schedule.filter((r) => r.status === 'PAID').length,
      totalPayable: totalPayablePaise / 100,
      totalPaid: paidPaise / 100,
      outstanding: (totalPayablePaise - paidPaise) / 100,
      nextDue: next
        ? {
            installmentNo: next.installment_no,
            dueDate: next.due_date,
            amount: Number(next.emi_amount),
          }
        : null,
    },
    schedule: schedule.map((r) => ({
      installmentNo: r.installment_no,
      dueDate: r.due_date,
      openingBalance: Number(r.opening_balance),
      principal: Number(r.principal),
      interest: Number(r.interest),
      emiAmount: Number(r.emi_amount),
      closingBalance: Number(r.closing_balance),
      status: r.status,
      paidAt: r.paid_at?.toISOString() ?? null,
    })),
    transactions: txns.map(toTransaction),
  };
}

const requestHash = (applicationId: string, installmentNo: number) =>
  createHash('sha256').update(`${applicationId}:${installmentNo}`).digest('hex');

export interface RepaymentOutcome {
  transaction: ReturnType<typeof toTransaction>;
  /** true when this request repeated an earlier Idempotency-Key and nothing new was created. */
  replayed: boolean;
  loanClosed: boolean;
}

/**
 * Records a simulated repayment of one instalment. Duplicate protection, in order:
 *  1. The application row is locked, so concurrent requests for a loan run one at a time.
 *  2. A repeated Idempotency-Key returns the original transaction (replayed = true).
 *     The same key with a different request is rejected.
 *  3. Paying an already-paid instalment is rejected.
 *  4. Unique constraints on installment_id and (paid_by, idempotency_key) are the final backstop.
 */
export async function payInstallment(
  deps: { pool: pg.Pool; faults?: FaultService },
  user: AuthUser,
  applicationId: string,
  installmentNo: number,
  idempotencyKey: string,
): Promise<RepaymentOutcome> {
  const hash = requestHash(applicationId, installmentNo);
  const replayDisabled = await (deps.faults ?? noFaults).isActive('REPAYMENT_IDEMPOTENCY_DISABLED');
  try {
    return await withTransaction(deps.pool, async (tx) => {
      const app = await lockApplication(tx, applicationId);
      if (!app || app.applicant_id !== user.id) {
        throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');
      }

      const { rows: previous } = await tx.query<TransactionRow>(
        `${TXN_SELECT} WHERE t.paid_by = $1 AND t.idempotency_key = $2`,
        [user.id, idempotencyKey],
      );
      if (previous[0] && !replayDisabled) {
        if (previous[0].request_hash !== hash) {
          throw new AppError(
            422,
            'IDEMPOTENCY_KEY_REUSED',
            'This Idempotency-Key was already used for a different repayment',
          );
        }
        return {
          transaction: toTransaction(previous[0]),
          replayed: true,
          loanClosed: app.status === 'CLOSED',
        };
      }

      if (app.status !== 'APPROVED') {
        throw new AppError(
          409,
          'LOAN_NOT_ACTIVE',
          `Repayments are not accepted for a ${app.status} application`,
        );
      }

      const { rows: inst } = await tx.query<ScheduleRow>(
        `SELECT id, installment_no, emi_amount, status FROM los.repayment_schedule
         WHERE application_id = $1 AND installment_no = $2 FOR UPDATE`,
        [applicationId, installmentNo],
      );
      const installment = inst[0];
      if (!installment)
        throw new AppError(
          404,
          'INSTALLMENT_NOT_FOUND',
          `Instalment ${installmentNo} does not exist`,
        );
      if (installment.status === 'PAID') {
        throw new AppError(
          409,
          'INSTALLMENT_ALREADY_PAID',
          `Instalment ${installmentNo} is already paid`,
        );
      }

      const { rows: earliest } = await tx.query<{ installment_no: number }>(
        `SELECT min(installment_no) AS installment_no FROM los.repayment_schedule
         WHERE application_id = $1 AND status = 'DUE'`,
        [applicationId],
      );
      if (earliest[0]!.installment_no !== installmentNo) {
        throw new AppError(
          409,
          'INSTALLMENT_OUT_OF_ORDER',
          `Instalment ${earliest[0]!.installment_no} must be paid first`,
        );
      }

      const ref = `SIMTXN-${randomBytes(6).toString('hex').toUpperCase()}`;
      const { rows: inserted } = await tx.query<{ id: string }>(
        `INSERT INTO los.repayment_transactions
           (transaction_ref, application_id, installment_id, amount, paid_by, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [ref, applicationId, installment.id, installment.emi_amount, user.id, idempotencyKey, hash],
      );
      await tx.query(
        `UPDATE los.repayment_schedule SET status = 'PAID', paid_at = now() WHERE id = $1`,
        [installment.id],
      );

      const { rows: remaining } = await tx.query<{ count: string }>(
        `SELECT count(*) FROM los.repayment_schedule WHERE application_id = $1 AND status = 'DUE'`,
        [applicationId],
      );
      const loanClosed = Number(remaining[0]!.count) === 0;
      if (loanClosed) {
        await tx.query(
          `UPDATE los.loan_applications SET status = 'CLOSED', updated_at = now() WHERE id = $1`,
          [applicationId],
        );
        await insertStatusHistory(tx, {
          applicationId,
          from: 'APPROVED',
          to: 'CLOSED',
          changedBy: user.id,
          note: 'All instalments repaid',
        });
      }

      const { rows: txn } = await tx.query<TransactionRow>(`${TXN_SELECT} WHERE t.id = $1`, [
        inserted[0]!.id,
      ]);
      return { transaction: toTransaction(txn[0]!), replayed: false, loanClosed };
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new AppError(409, 'DUPLICATE_TRANSACTION', 'This repayment has already been recorded');
    }
    throw err;
  }
}
