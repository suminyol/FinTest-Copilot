import type pg from 'pg';
import { withTransaction } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../auth/types.js';
import { todayUtc } from '../domain/dates.js';
import { buildRepaymentSchedule } from '../domain/emi.js';
import { toPaise } from '../domain/money.js';
import {
  findApplicationById,
  insertStatusHistory,
  lockApplication,
  type Application,
} from '../applications/applications.repository.js';
import type { ServiceDeps } from '../applications/applications.service.js';

async function lockSubmitted(tx: pg.PoolClient, id: string, action: string) {
  const app = await lockApplication(tx, id);
  if (!app) throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');
  if (app.status !== 'SUBMITTED') {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot ${action} an application with status ${app.status}`,
    );
  }
  return app;
}

/**
 * Approves a SUBMITTED, ELIGIBLE application and generates its repayment
 * schedule in the same transaction. The row lock prevents two admins from
 * deciding the same application concurrently.
 */
export async function approveApplication(
  deps: ServiceDeps,
  admin: AuthUser,
  id: string,
  note?: string,
): Promise<Application> {
  const today = todayUtc(deps.now());
  await withTransaction(deps.pool, async (tx) => {
    const app = await lockSubmitted(tx, id, 'approve');
    if (app.eligibility_status !== 'ELIGIBLE') {
      throw new AppError(
        422,
        'APPLICANT_NOT_ELIGIBLE',
        'Application does not meet eligibility rules and cannot be approved',
      );
    }
    await tx.query(
      `UPDATE los.loan_applications
       SET status = 'APPROVED', decision_note = $2, decided_by = $3, decided_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, note || null, admin.id],
    );
    const schedule = buildRepaymentSchedule(
      toPaise(app.loan_amount),
      Number(app.annual_interest_rate),
      app.tenure_months,
      today,
    );
    // One statement for the whole schedule (one network round trip), instead of
    // one INSERT per instalment: a 60-month loan made 60 sequential queries, which
    // took many seconds against a hosted database. JSON numbers reach PostgreSQL as
    // exact decimal text, so the numeric(12,2) columns store the same values.
    await tx.query(
      `INSERT INTO los.repayment_schedule
         (application_id, installment_no, due_date, opening_balance, principal, interest, emi_amount, closing_balance)
       SELECT $1, r.installment_no, r.due_date, r.opening_balance, r.principal, r.interest, r.emi_amount, r.closing_balance
         FROM jsonb_to_recordset($2::jsonb) AS r(
           installment_no integer, due_date date, opening_balance numeric, principal numeric,
           interest numeric, emi_amount numeric, closing_balance numeric)`,
      [
        id,
        JSON.stringify(
          schedule.map((row) => ({
            installment_no: row.installmentNo,
            due_date: row.dueDate,
            opening_balance: row.openingBalance,
            principal: row.principal,
            interest: row.interest,
            emi_amount: row.emiAmount,
            closing_balance: row.closingBalance,
          })),
        ),
      ],
    );
    await insertStatusHistory(tx, {
      applicationId: id,
      from: 'SUBMITTED',
      to: 'APPROVED',
      changedBy: admin.id,
      note:
        note || `Approved. ${schedule.length} instalments scheduled from ${schedule[0]!.dueDate}.`,
    });
  });
  return (await findApplicationById(deps.pool, id))!;
}

export async function rejectApplication(
  deps: ServiceDeps,
  admin: AuthUser,
  id: string,
  note: string,
): Promise<Application> {
  await withTransaction(deps.pool, async (tx) => {
    await lockSubmitted(tx, id, 'reject');
    await tx.query(
      `UPDATE los.loan_applications
       SET status = 'REJECTED', decision_note = $2, decided_by = $3, decided_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, note, admin.id],
    );
    await insertStatusHistory(tx, {
      applicationId: id,
      from: 'SUBMITTED',
      to: 'REJECTED',
      changedBy: admin.id,
      note,
    });
  });
  return (await findApplicationById(deps.pool, id))!;
}

export async function getAdminStats(deps: Pick<ServiceDeps, 'pool'>) {
  const { rows } = await deps.pool.query<{ status: string; count: string; amount: string }>(
    `SELECT status, count(*) AS count, coalesce(sum(loan_amount), 0) AS amount
     FROM los.loan_applications GROUP BY status`,
  );
  const byStatus = { SUBMITTED: 0, APPROVED: 0, REJECTED: 0, CLOSED: 0 } as Record<string, number>;
  let total = 0;
  let sanctionedAmount = 0;
  for (const r of rows) {
    byStatus[r.status] = Number(r.count);
    total += Number(r.count);
    if (r.status === 'APPROVED' || r.status === 'CLOSED') sanctionedAmount += Number(r.amount);
  }
  const { rows: pending } = await deps.pool.query<{ eligible: string; not_eligible: string }>(
    `SELECT count(*) FILTER (WHERE eligibility_status = 'ELIGIBLE') AS eligible,
            count(*) FILTER (WHERE eligibility_status = 'NOT_ELIGIBLE') AS not_eligible
     FROM los.loan_applications WHERE status = 'SUBMITTED'`,
  );
  return {
    totalApplications: total,
    byStatus,
    pendingReview: {
      eligible: Number(pending[0]!.eligible),
      notEligible: Number(pending[0]!.not_eligible),
    },
    sanctionedAmount,
  };
}
