import type { Queryable } from '../../../db/pool.js';
import type { EligibilityResult } from '../domain/eligibility.js';
import type { ApplicationStatus } from '../domain/rules.js';
import type { CreateApplicationInput } from './schemas.js';

interface ApplicationRow {
  id: string;
  reference_no: string;
  applicant_id: string;
  applicant_email: string;
  full_name: string;
  date_of_birth: string;
  phone: string;
  address_line: string;
  city: string;
  state: string;
  pincode: string;
  employment_type: string;
  employer_name: string;
  monthly_income: string;
  existing_monthly_emi: string;
  credit_score: number;
  loan_purpose: string;
  loan_amount: string;
  tenure_months: number;
  annual_interest_rate: string;
  emi_amount: string;
  eligibility_status: 'ELIGIBLE' | 'NOT_ELIGIBLE';
  eligibility_details: EligibilityResult;
  status: ApplicationStatus;
  decision_note: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export type Application = ReturnType<typeof toApplication>;

export function toApplication(row: ApplicationRow) {
  return {
    id: row.id,
    referenceNo: row.reference_no,
    applicantId: row.applicant_id,
    applicantEmail: row.applicant_email,
    status: row.status,
    applicant: {
      fullName: row.full_name,
      dateOfBirth: row.date_of_birth,
      phone: row.phone,
      addressLine: row.address_line,
      city: row.city,
      state: row.state,
      pincode: row.pincode,
    },
    financials: {
      employmentType: row.employment_type,
      employerName: row.employer_name,
      monthlyIncome: Number(row.monthly_income),
      existingMonthlyEmi: Number(row.existing_monthly_emi),
      creditScore: row.credit_score,
    },
    loan: {
      purpose: row.loan_purpose,
      amount: Number(row.loan_amount),
      tenureMonths: row.tenure_months,
      annualInterestRate: Number(row.annual_interest_rate),
      emiAmount: Number(row.emi_amount),
    },
    eligibility: row.eligibility_details,
    decision: row.decided_at
      ? {
          note: row.decision_note,
          decidedBy: row.decided_by_name,
          decidedAt: row.decided_at.toISOString(),
        }
      : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const SELECT = `
  SELECT a.*, u.email AS applicant_email, d.full_name AS decided_by_name
  FROM los.loan_applications a
  JOIN los.users u ON u.id = a.applicant_id
  LEFT JOIN los.users d ON d.id = a.decided_by`;

export async function insertApplication(
  db: Queryable,
  applicantId: string,
  input: CreateApplicationInput,
  eligibility: EligibilityResult,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO los.loan_applications (
       applicant_id, full_name, date_of_birth, phone, address_line, city, state, pincode,
       employment_type, employer_name, monthly_income, existing_monthly_emi, credit_score,
       loan_purpose, loan_amount, tenure_months,
       annual_interest_rate, emi_amount, eligibility_status, eligibility_details
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
     RETURNING id`,
    [
      applicantId,
      input.fullName,
      input.dateOfBirth,
      input.phone,
      input.addressLine,
      input.city,
      input.state,
      input.pincode,
      input.employmentType,
      input.employerName,
      input.monthlyIncome,
      input.existingMonthlyEmi,
      input.creditScore,
      input.loanPurpose,
      input.loanAmount,
      input.tenureMonths,
      eligibility.annualInterestRate,
      eligibility.emiAmount,
      eligibility.status,
      JSON.stringify(eligibility),
    ],
  );
  return rows[0]!.id;
}

export async function findApplicationById(db: Queryable, id: string): Promise<Application | null> {
  const { rows } = await db.query<ApplicationRow>(`${SELECT} WHERE a.id = $1`, [id]);
  return rows[0] ? toApplication(rows[0]) : null;
}

export async function listApplications(
  db: Queryable,
  filter: { applicantId?: string; status?: ApplicationStatus },
): Promise<Application[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.applicantId) {
    params.push(filter.applicantId);
    where.push(`a.applicant_id = $${params.length}`);
  }
  if (filter.status) {
    params.push(filter.status);
    where.push(`a.status = $${params.length}`);
  }
  const { rows } = await db.query<ApplicationRow>(
    `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY a.created_at DESC LIMIT 200`,
    params,
  );
  return rows.map(toApplication);
}

/** Locks the application row for the rest of the transaction. */
export async function lockApplication(
  db: Queryable,
  id: string,
): Promise<{
  id: string;
  applicant_id: string;
  status: ApplicationStatus;
  eligibility_status: string;
  loan_amount: string;
  tenure_months: number;
  annual_interest_rate: string;
} | null> {
  const { rows } = await db.query(
    `SELECT id, applicant_id, status, eligibility_status, loan_amount, tenure_months, annual_interest_rate
     FROM los.loan_applications WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
}

export async function insertStatusHistory(
  db: Queryable,
  entry: {
    applicationId: string;
    from: ApplicationStatus | null;
    to: ApplicationStatus;
    changedBy: string;
    note?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO los.application_status_history (application_id, from_status, to_status, changed_by, note)
     VALUES ($1, $2, $3, $4, $5)`,
    [entry.applicationId, entry.from, entry.to, entry.changedBy, entry.note ?? null],
  );
}

export async function listStatusHistory(db: Queryable, applicationId: string) {
  const { rows } = await db.query<{
    from_status: string | null;
    to_status: string;
    note: string | null;
    changed_at: Date;
    changed_by_name: string;
    changed_by_role: string;
  }>(
    `SELECT h.from_status, h.to_status, h.note, h.changed_at,
            u.full_name AS changed_by_name, u.role AS changed_by_role
     FROM los.application_status_history h
     JOIN los.users u ON u.id = h.changed_by
     WHERE h.application_id = $1
     ORDER BY h.changed_at, h.id`,
    [applicationId],
  );
  return rows.map((r) => ({
    fromStatus: r.from_status,
    toStatus: r.to_status,
    note: r.note,
    changedAt: r.changed_at.toISOString(),
    changedBy: { name: r.changed_by_name, role: r.changed_by_role },
  }));
}
