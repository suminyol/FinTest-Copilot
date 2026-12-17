/**
 * Idempotent seed of fictional demo data. Records are created through the
 * same service functions the API uses, so seeded loans obey every business
 * rule (eligibility, schedules, duplicate-safe repayments).
 *
 * Re-running is safe: users are matched by email, applications are only
 * created for applicants who have none, and repayments reuse fixed
 * idempotency keys (a repeat is a no-op replay).
 *
 * All people, employers, addresses and phone numbers are fictional.
 * Emails use the reserved .test domain.
 */
import bcrypt from 'bcryptjs';
import type pg from 'pg';
import { createPool } from './pool.js';
import { createApplication } from '../modules/los/applications/applications.service.js';
import type { CreateApplicationInput } from '../modules/los/applications/schemas.js';
import { createApplicationSchema } from '../modules/los/applications/schemas.js';
import { approveApplication, rejectApplication } from '../modules/los/admin/admin.service.js';
import { payInstallment } from '../modules/los/repayments/repayments.service.js';
import type { AuthUser, Role } from '../modules/los/auth/types.js';
import { QA_USERS, seedQa } from './seedQa.js';

interface SeedUser {
  email: string;
  fullName: string;
  role: Role;
}

const ADMINS: SeedUser[] = [
  { email: 'neha.kapoor@fintest.test', fullName: 'Neha Kapoor', role: 'ADMIN' },
  { email: 'vikram.rao@fintest.test', fullName: 'Vikram Rao', role: 'ADMIN' },
];

type Outcome =
  | { kind: 'SUBMITTED' }
  | { kind: 'APPROVED'; paidInstallments: number; note: string }
  | { kind: 'REJECTED'; note: string }
  | { kind: 'CLOSED' };

interface SeedApplicant extends SeedUser {
  application?: { input: Omit<CreateApplicationInput, 'fullName'>; outcome: Outcome };
}

const address = (addressLine: string, city: string, state: string, pincode: string) => ({
  addressLine,
  city,
  state,
  pincode,
});

const APPLICANTS: SeedApplicant[] = [
  {
    email: 'asha.verma@fintest.test',
    fullName: 'Asha Verma',
    role: 'APPLICANT',
    application: {
      input: {
        dateOfBirth: '1991-08-22',
        phone: '9876500011',
        ...address('12 Lotus Residency, MG Road', 'Pune', 'Maharashtra', '411001'),
        employmentType: 'SALARIED',
        employerName: 'Northwind Analytics Pvt Ltd',
        monthlyIncome: 92_000,
        existingMonthlyEmi: 6_000,
        creditScore: 781,
        loanPurpose: 'HOME_RENOVATION',
        loanAmount: 200_000,
        tenureMonths: 12,
      },
      outcome: { kind: 'APPROVED', paidInstallments: 3, note: 'Income and address verified.' },
    },
  },
  {
    email: 'rohan.mehta@fintest.test',
    fullName: 'Rohan Mehta',
    role: 'APPLICANT',
    application: {
      input: {
        dateOfBirth: '1988-02-05',
        phone: '9876500012',
        ...address('B-404 Palm Heights, Sector 21', 'Gurugram', 'Haryana', '122016'),
        employmentType: 'SELF_EMPLOYED',
        employerName: 'Mehta Design Studio',
        monthlyIncome: 120_000,
        existingMonthlyEmi: 15_000,
        creditScore: 742,
        loanPurpose: 'BUSINESS',
        loanAmount: 750_000,
        tenureMonths: 48,
      },
      outcome: { kind: 'SUBMITTED' },
    },
  },
  {
    email: 'kabir.singh@fintest.test',
    fullName: 'Kabir Singh',
    role: 'APPLICANT',
    application: {
      input: {
        dateOfBirth: '1996-11-30',
        phone: '9876500013',
        ...address('7 Green Park Lane', 'Chandigarh', 'Chandigarh', '160017'),
        employmentType: 'SALARIED',
        employerName: 'Contoso Retail India Ltd',
        monthlyIncome: 42_000,
        existingMonthlyEmi: 3_000,
        creditScore: 612,
        loanPurpose: 'VEHICLE',
        loanAmount: 150_000,
        tenureMonths: 24,
      },
      outcome: { kind: 'SUBMITTED' },
    },
  },
  {
    email: 'priya.nair@fintest.test',
    fullName: 'Priya Nair',
    role: 'APPLICANT',
    application: {
      input: {
        dateOfBirth: '1993-04-17',
        phone: '9876500014',
        ...address('22 Backwater View, Panampilly Nagar', 'Kochi', 'Kerala', '682036'),
        employmentType: 'SALARIED',
        employerName: 'Fabrikam Healthcare Pvt Ltd',
        monthlyIncome: 55_000,
        existingMonthlyEmi: 18_000,
        creditScore: 701,
        loanPurpose: 'EDUCATION',
        loanAmount: 400_000,
        tenureMonths: 36,
      },
      outcome: {
        kind: 'REJECTED',
        note: 'Total EMIs would exceed 50% of monthly income (debt-to-income rule).',
      },
    },
  },
  {
    email: 'arjun.das@fintest.test',
    fullName: 'Arjun Das',
    role: 'APPLICANT',
    application: {
      input: {
        dateOfBirth: '1985-09-09',
        phone: '9876500015',
        ...address('3 Lake Road, Ballygunge', 'Kolkata', 'West Bengal', '700019'),
        employmentType: 'SALARIED',
        employerName: 'Tailspin Logistics Ltd',
        monthlyIncome: 68_000,
        existingMonthlyEmi: 0,
        creditScore: 812,
        loanPurpose: 'MEDICAL',
        loanAmount: 10_000,
        tenureMonths: 6,
      },
      outcome: { kind: 'CLOSED' },
    },
  },
  // A registered applicant with no applications, for demoing the first-time flow.
  { email: 'meera.iyer@fintest.test', fullName: 'Meera Iyer', role: 'APPLICANT' },
];

async function upsertUser(pool: pg.Pool, user: SeedUser, passwordHash: string): Promise<AuthUser> {
  const { rows } = await pool.query<{ id: string; email: string; full_name: string; role: Role }>(
    `INSERT INTO los.users (email, full_name, password_hash, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id, email, full_name, role`,
    [user.email, user.fullName, passwordHash, user.role],
  );
  const r = rows[0]!;
  return { id: r.id, email: r.email, fullName: r.full_name, role: r.role };
}

export async function seed(
  pool: pg.Pool,
  password: string,
  log: (m: string) => void = console.error,
) {
  const passwordHash = await bcrypt.hash(password, 10);
  const deps = { pool, now: () => new Date() };

  const admins = [];
  for (const a of ADMINS) admins.push(await upsertUser(pool, a, passwordHash));
  const admin = admins[0]!;
  log(`admins: ${admins.map((a) => a.email).join(', ')}`);
  const qaUsers = [];
  for (const u of QA_USERS) qaUsers.push(await upsertUser(pool, u, passwordHash));
  log(`QA users: ${qaUsers.map((u) => `${u.email} (${u.role})`).join(', ')}`);

  for (const applicant of APPLICANTS) {
    const user = await upsertUser(pool, applicant, passwordHash);
    if (!applicant.application) {
      log(`applicant ${user.email}: no application (by design)`);
      continue;
    }
    const { rows } = await pool.query(
      'SELECT 1 FROM los.loan_applications WHERE applicant_id = $1',
      [user.id],
    );
    if (rows.length > 0) {
      log(`applicant ${user.email}: already has applications, skipped`);
      continue;
    }

    const input = createApplicationSchema.parse({
      ...applicant.application.input,
      fullName: user.fullName,
    });
    const app = await createApplication(deps, user, input);
    const outcome = applicant.application.outcome;

    if (outcome.kind === 'APPROVED' || outcome.kind === 'CLOSED') {
      await approveApplication(
        deps,
        admin,
        app.id,
        outcome.kind === 'APPROVED' ? outcome.note : undefined,
      );
      const toPay = outcome.kind === 'CLOSED' ? input.tenureMonths : outcome.paidInstallments;
      for (let n = 1; n <= toPay; n++) {
        await payInstallment(deps, user, app.id, n, `seed-${app.referenceNo}-inst-${n}`);
      }
    } else if (outcome.kind === 'REJECTED') {
      await rejectApplication(deps, admin, app.id, outcome.note);
    }
    log(
      `applicant ${user.email}: ${app.referenceNo} -> ${outcome.kind} (eligibility ${app.eligibility.status})`,
    );
  }
  await seedQa(pool, admin, qaUsers[0]!, log);
}

// CLI: tsx src/db/seed.ts
const isCli = process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js');
if (isCli) {
  const url = process.env.DATABASE_URL;
  const password = process.env.SEED_USER_PASSWORD;
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo users when NODE_ENV=production');
    process.exit(1);
  }
  if (!url || !password) {
    console.error('DATABASE_URL and SEED_USER_PASSWORD must be set (see .env.example)');
    process.exit(1);
  }
  const pool = createPool(url);
  seed(pool, password)
    .then(() => console.error('seed complete'))
    .catch((err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
