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
import type { CreateApplicationInput, EligibilityInputBody } from './schemas.js';

export interface ServiceDeps {
  pool: pg.Pool;
  /** Injected so tests can control "today". */
  now: () => Date;
}

const notFound = () => new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');

export function previewEligibility(deps: ServiceDeps, input: EligibilityInputBody) {
  return evaluateEligibility(input, todayUtc(deps.now()));
}

export async function createApplication(
  deps: ServiceDeps,
  user: AuthUser,
  input: CreateApplicationInput,
): Promise<Application> {
  const eligibility = evaluateEligibility(input, todayUtc(deps.now()));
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
  deps: Pick<ServiceDeps, 'pool'>,
  user: AuthUser,
  id: string,
): Promise<Application> {
  const app = await findApplicationById(deps.pool, id);
  if (!app || (user.role !== 'ADMIN' && app.applicantId !== user.id)) throw notFound();
  return app;
}

export async function listApplicationsFor(
  deps: Pick<ServiceDeps, 'pool'>,
  user: AuthUser,
  status?: ApplicationStatus,
): Promise<Application[]> {
  return listApplications(deps.pool, {
    ...(user.role === 'ADMIN' ? {} : { applicantId: user.id }),
    ...(status ? { status } : {}),
  });
}

export async function getHistoryFor(deps: Pick<ServiceDeps, 'pool'>, user: AuthUser, id: string) {
  await getApplicationFor(deps, user, id);
  return listStatusHistory(deps.pool, id);
}
