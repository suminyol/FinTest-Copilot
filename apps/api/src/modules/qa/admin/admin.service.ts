import type pg from 'pg';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../../los/auth/types.js';
import { registerSchema } from '../../los/auth/auth.schemas.js';
import {
  FAULT_FLAGS,
  FAULT_FLAG_NAMES,
  FAULT_SETTING_KEY,
  type FaultFlag,
  type FaultService,
} from '../faults.js';
import { SCENARIOS } from '../registry/scenarios.js';
import { isUniqueViolation } from '../sql.js';

export const MANAGED_ROLES = ['ADMIN', 'QA_ENGINEER', 'VIEWER', 'APPLICANT'] as const;

export const createUserSchema = z.strictObject({
  fullName: registerSchema.shape.fullName,
  email: registerSchema.shape.email,
  password: registerSchema.shape.password,
  role: z.enum(['ADMIN', 'QA_ENGINEER', 'VIEWER']),
});
export const updateUserSchema = z
  .strictObject({ role: z.enum(MANAGED_ROLES).optional(), isActive: z.boolean().optional() })
  .refine((v) => v.role !== undefined || v.isActive !== undefined, 'Nothing to update');
export const faultsSchema = z.strictObject({
  active: z
    .array(z.enum(FAULT_FLAG_NAMES as [FaultFlag, ...FaultFlag[]]))
    .max(FAULT_FLAG_NAMES.length),
});

export async function listUsers(pool: pg.Pool, role?: string) {
  const { rows } = await pool.query(
    `SELECT id, email, full_name AS "fullName", role, is_active AS "isActive", created_at AS "createdAt"
       FROM los.users WHERE ($1::text IS NULL OR role = $1) ORDER BY role, full_name`,
    [role ?? null],
  );
  return rows;
}

/** People defects can be assigned to. Readable by anyone who can write defects. */
export async function listAssignees(pool: pg.Pool) {
  const { rows } = await pool.query(
    `SELECT id, full_name AS "fullName", role FROM los.users
      WHERE is_active AND role IN ('ADMIN', 'QA_ENGINEER') ORDER BY full_name`,
  );
  return rows;
}

export async function createUser(
  pool: pg.Pool,
  bcryptRounds: number,
  input: z.infer<typeof createUserSchema>,
) {
  try {
    const { rows } = await pool.query(
      `INSERT INTO los.users (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4)
       RETURNING id, email, full_name AS "fullName", role, is_active AS "isActive", created_at AS "createdAt"`,
      [input.email, input.fullName, await bcrypt.hash(input.password, bcryptRounds), input.role],
    );
    return rows[0];
  } catch (err) {
    if (isUniqueViolation(err))
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    throw err;
  }
}

export async function updateUser(
  pool: pg.Pool,
  actor: AuthUser,
  id: string,
  input: z.infer<typeof updateUserSchema>,
) {
  if (id === actor.id) {
    throw new AppError(
      409,
      'CANNOT_MODIFY_SELF',
      'You cannot change your own role or deactivate yourself',
    );
  }
  const current = await pool.query<{ role: string }>('SELECT role FROM los.users WHERE id = $1', [
    id,
  ]);
  if (!current.rows[0]) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  // Applicants own loan data; switching them to staff roles (or back) would break ownership rules.
  const wasApplicant = current.rows[0].role === 'APPLICANT';
  if (input.role && (input.role === 'APPLICANT') !== wasApplicant) {
    throw new AppError(
      409,
      'INVALID_ROLE_CHANGE',
      'Applicant accounts cannot be converted to staff roles or back',
    );
  }
  const { rows } = await pool.query(
    `UPDATE los.users SET role = coalesce($2, role), is_active = coalesce($3, is_active), updated_at = now()
      WHERE id = $1
      RETURNING id, email, full_name AS "fullName", role, is_active AS "isActive", created_at AS "createdAt"`,
    [id, input.role ?? null, input.isActive ?? null],
  );
  return rows[0];
}

export async function getFaults(faults: FaultService) {
  const active = faults.allowed ? await faults.active() : [];
  return {
    allowed: faults.allowed,
    flags: FAULT_FLAG_NAMES.map((name) => ({
      name,
      ...FAULT_FLAGS[name],
      active: active.includes(name),
    })),
  };
}

export async function setFaults(
  pool: pg.Pool,
  faults: FaultService,
  actor: AuthUser,
  active: FaultFlag[],
) {
  if (!faults.allowed) {
    throw new AppError(
      409,
      'FAULT_INJECTION_DISABLED',
      'Fault injection is disabled on this server (ALLOW_FAULT_INJECTION)',
    );
  }
  await pool.query(
    `INSERT INTO qa.settings (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [FAULT_SETTING_KEY, JSON.stringify([...new Set(active)]), actor.id],
  );
  faults.invalidate();
  return getFaults(faults);
}

/** Registry entries with the approved test cases that use them. */
export async function listScenarios(pool: pg.Pool) {
  const { rows } = await pool.query<{
    key: string;
    is_active: boolean;
    cases: { id: string; code: string; status: string }[];
  }>(
    `SELECT s.key, s.is_active,
            coalesce(json_agg(json_build_object('id', tc.id, 'code', tc.code, 'status', tc.status) ORDER BY tc.code)
                     FILTER (WHERE tc.id IS NOT NULL), '[]') AS cases
       FROM qa.automation_scenarios s
       LEFT JOIN qa.test_cases tc ON tc.scenario_key = s.key AND tc.status <> 'ARCHIVED'
      GROUP BY s.key`,
  );
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return SCENARIOS.map((s) => ({
    ...s,
    synced: byKey.get(s.key)?.is_active === true,
    testCases: byKey.get(s.key)?.cases ?? [],
  }));
}
