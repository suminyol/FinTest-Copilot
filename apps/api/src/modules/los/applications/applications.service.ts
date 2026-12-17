import type pg from 'pg';
import { withTransaction } from '../../../db/pool.js';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../auth/types.js';
import { todayUtc } from '../domain/dates.js';
import { evaluateEligibility } from '../domain/eligibility.js';
import type { ApplicationStatus } from '../domain/rules.js';
import {
  findApplicationById,
  insertApplication,
  insertStatusHistory,
  listApplications,
  listStatusHistory,
  type Application,
} from './applications.repository.js';
import {
  createApplicationSchema,
  type CreateApplicationInput,
  type EligibilityInputBody,
  type UpdateApplicationInput,
} from './schemas.js';
import { noFaults, type FaultService } from '../../qa/faults.js';
import { LOAN_RULES } from '../domain/rules.js';
import { lockApplication } from './applications.repository.js';

export interface ServiceDeps {
  pool: pg.Pool;
  /** Injected so tests can control "today". */
  now: () => Date;
  /** Controlled-bug switches (QA regression demos). Absent means no faults. */
  faults?: FaultService;
}

/** Eligibility with the (normally inactive) credit-score boundary fault applied. */
async function evaluate(deps: ServiceDeps, input: EligibilityInputBody) {
  const offByOne = await (deps.faults ?? noFaults).isActive('ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE');
  return evaluateEligibility(
    input,
    todayUtc(deps.now()),
    offByOne ? { minCreditScore: LOAN_RULES.minCreditScore - 1 } : {},
  );
}

const notFound = () => new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');

export function previewEligibility(deps: ServiceDeps, input: EligibilityInputBody) {
  return evaluate(deps, input);
}

export async function createApplication(
  deps: ServiceDeps,
  user: AuthUser,
  input: CreateApplicationInput,
): Promise<Application> {
  const eligibility = await evaluate(deps, input);
  try {
    const id = await withTransaction(deps.pool, async (tx) => {
      const newId = await insertApplication(tx, user.id, input, eligibility);
      await insertStatusHistory(tx, {
        applicationId: newId,
        from: null,
        to: 'SUBMITTED',
        changedBy: user.id,
        note: `Submitted. Eligibility: ${eligibility.status}`,
      });
      return newId;
    });
    return (await findApplicationById(deps.pool, id))!;
  } catch (err) {
    const pgErr = err as { code?: string; constraint?: string };
    if (pgErr.code === '23505' && pgErr.constraint === 'loan_applications_one_pending_uq') {
      throw new AppError(
        409,
        'PENDING_APPLICATION_EXISTS',
        'You already have an application awaiting a decision',
      );
    }
    throw err;
  }
}

/**
 * Admins see every application; applicants see only their own. Someone else's
 * application is reported as not found (not forbidden) so ids cannot be probed.
 */
export async function getApplicationFor(
  deps: Pick<ServiceDeps, 'pool' | 'faults'>,
  user: AuthUser,
  id: string,
): Promise<Application> {
  const app = await findApplicationById(deps.pool, id);
  if (!app) throw notFound();
  if (user.role !== 'ADMIN' && app.applicantId !== user.id) {
    const bypass = await (deps.faults ?? noFaults).isActive('MISSING_OWNERSHIP_CHECK');
    if (!bypass) throw notFound();
  }
  return app;
}

/**
 * Lets the owner correct a SUBMITTED application. The merged record is fully
 * re-validated and eligibility is re-evaluated; decided applications are frozen.
 */
export async function updateApplication(
  deps: ServiceDeps,
  user: AuthUser,
  id: string,
  patch: UpdateApplicationInput,
): Promise<Application> {
  const current = await getApplicationFor({ pool: deps.pool }, user, id);
  if (current.applicantId !== user.id) throw notFound();
  const merged = createApplicationSchema.parse({
    fullName: current.applicant.fullName,
    dateOfBirth: current.applicant.dateOfBirth,
    phone: current.applicant.phone,
    addressLine: current.applicant.addressLine,
    city: current.applicant.city,
    state: current.applicant.state,
    pincode: current.applicant.pincode,
    employmentType: current.financials.employmentType,
    employerName: current.financials.employerName,
    monthlyIncome: current.financials.monthlyIncome,
    existingMonthlyEmi: current.financials.existingMonthlyEmi,
    creditScore: current.financials.creditScore,
    loanPurpose: current.loan.purpose,
    loanAmount: current.loan.amount,
    tenureMonths: current.loan.tenureMonths,
    ...patch,
  });
  const eligibility = await evaluate(deps, merged);

  await withTransaction(deps.pool, async (tx) => {
    const locked = await lockApplication(tx, id);
    if (!locked || locked.status !== 'SUBMITTED') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot update an application with status ${locked?.status}`,
      );
    }
    await tx.query(
      `UPDATE los.loan_applications SET
         full_name=$2, date_of_birth=$3, phone=$4, address_line=$5, city=$6, state=$7, pincode=$8,
         employment_type=$9, employer_name=$10, monthly_income=$11, existing_monthly_emi=$12, credit_score=$13,
         loan_purpose=$14, loan_amount=$15, tenure_months=$16, annual_interest_rate=$17, emi_amount=$18,
         eligibility_status=$19, eligibility_details=$20, updated_at=now()
       WHERE id=$1`,
      [
        id,
        merged.fullName,
        merged.dateOfBirth,
        merged.phone,
        merged.addressLine,
        merged.city,
        merged.state,
        merged.pincode,
        merged.employmentType,
        merged.employerName,
        merged.monthlyIncome,
        merged.existingMonthlyEmi,
        merged.creditScore,
        merged.loanPurpose,
        merged.loanAmount,
        merged.tenureMonths,
        eligibility.annualInterestRate,
        eligibility.emiAmount,
        eligibility.status,
        JSON.stringify(eligibility),
      ],
    );
    await insertStatusHistory(tx, {
      applicationId: id,
      from: 'SUBMITTED',
      to: 'SUBMITTED',
      changedBy: user.id,
      note: `Updated by applicant (${Object.keys(patch).join(', ')}). Eligibility: ${eligibility.status}`,
    });
  });
  return (await findApplicationById(deps.pool, id))!;
}

export async function listApplicationsFor(
  deps: Pick<ServiceDeps, 'pool' | 'faults'>,
  user: AuthUser,
  status?: ApplicationStatus,
): Promise<Application[]> {
  return listApplications(deps.pool, {
    ...(user.role === 'ADMIN' ? {} : { applicantId: user.id }),
    ...(status ? { status } : {}),
  });
}

export async function getHistoryFor(
  deps: Pick<ServiceDeps, 'pool' | 'faults'>,
  user: AuthUser,
  id: string,
) {
  await getApplicationFor(deps, user, id);
  return listStatusHistory(deps.pool, id);
}
