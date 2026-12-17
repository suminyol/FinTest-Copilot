import type { Queryable } from '../../../db/pool.js';

/**
 * Allowlisted automation scenarios. Each key maps to exactly one hand-written
 * Playwright test, tagged with `@<KEY>`, in tests/automation/tests/.
 *
 * This list is the ONLY way an automated execution can be started: a run takes
 * scenario keys from approved test cases, checks them against this list, and
 * passes them to Playwright as a --grep tag filter. No user- or AI-supplied
 * code, command or path ever reaches the runner.
 *
 * test/unit/registry.test.ts fails if a key here has no matching tagged test,
 * or a tagged test is missing from here.
 */
export type ScenarioLayer = 'UI' | 'API';

export interface Scenario {
  key: string;
  title: string;
  description: string;
  feature: string;
  layer: ScenarioLayer;
  specFile: string;
}

const ui = (
  key: string,
  feature: string,
  specFile: string,
  title: string,
  description: string,
): Scenario => ({
  key,
  feature,
  title,
  description,
  layer: 'UI',
  specFile: `tests/ui/${specFile}`,
});
const api = (
  key: string,
  feature: string,
  specFile: string,
  title: string,
  description: string,
): Scenario => ({
  key,
  feature,
  title,
  description,
  layer: 'API',
  specFile: `tests/api/${specFile}`,
});

export const SCENARIOS: readonly Scenario[] = [
  // Authentication
  ui(
    'AUTH-LOGIN-001',
    'Authentication',
    'auth.spec.ts',
    'Login with valid credentials',
    'Applicant logs in with valid credentials and lands on their dashboard.',
  ),
  ui(
    'AUTH-LOGIN-002',
    'Authentication',
    'auth.spec.ts',
    'Login rejected with invalid credentials',
    'Wrong password shows a generic error and keeps the user on the login page.',
  ),
  ui(
    'AUTH-LOGIN-003',
    'Authentication',
    'auth.spec.ts',
    'Login blocked when fields are missing',
    'Submitting the login form with empty fields shows field-level errors and sends no session.',
  ),
  ui(
    'AUTH-ACCESS-001',
    'Authentication',
    'auth.spec.ts',
    'Protected pages require authentication',
    'Opening protected pages without a session redirects to the login page.',
  ),
  ui(
    'AUTH-LOGOUT-001',
    'Authentication',
    'auth.spec.ts',
    'Logout ends the session',
    'After logout the session token is cleared and protected pages redirect to login.',
  ),
  api(
    'AUTH-API-001',
    'Authentication',
    'auth.api.spec.ts',
    'Login API accepts valid and rejects invalid credentials',
    'POST /auth/login returns a token for valid credentials, 401 for wrong ones and 400 for missing fields.',
  ),

  // Loan application
  ui(
    'LOAN-SUBMIT-001',
    'Loan Application',
    'loan-application.spec.ts',
    'Submit a valid loan application',
    'Applicant completes the form and the application is created with status Under review.',
  ),
  ui(
    'LOAN-VALID-001',
    'Loan Application',
    'loan-application.spec.ts',
    'Reject loan amount below minimum',
    'Amount INR 9,999 is rejected with a minimum-amount message and nothing is submitted.',
  ),
  ui(
    'LOAN-VALID-002',
    'Loan Application',
    'loan-application.spec.ts',
    'Reject loan amount above maximum',
    'Amount INR 10,00,001 is rejected with a maximum-amount message and nothing is submitted.',
  ),
  ui(
    'LOAN-VALID-003',
    'Loan Application',
    'loan-application.spec.ts',
    'Reject missing mandatory details',
    'Blank mandatory applicant fields show "cannot be empty" errors and nothing is submitted.',
  ),
  ui(
    'LOAN-VALID-004',
    'Loan Application',
    'loan-application.spec.ts',
    'Reject invalid tenure',
    'Tenures of 5 and 61 months are rejected with tenure range messages.',
  ),
  ui(
    'LOAN-ELIG-001',
    'Loan Eligibility',
    'loan-application.spec.ts',
    'Eligibility preview shows correct rate and EMI',
    'The preview shows the credit-band interest rate and an EMI matching the reducing-balance formula.',
  ),
  ui(
    'LOAN-STATUS-001',
    'Loan Application',
    'loan-application.spec.ts',
    'Application status updates after admin decision',
    'The applicant sees Under review, then Approved with the reviewer note after an admin approves.',
  ),
  api(
    'LOAN-API-001',
    'Loan Application',
    'loan.api.spec.ts',
    'Loan amount boundary values',
    'API accepts INR 10,000 and 10,00,000 and rejects 9,999 and 10,00,001 with 400.',
  ),
  api(
    'LOAN-API-002',
    'Loan Application',
    'loan.api.spec.ts',
    'Loan tenure boundary values',
    'API accepts 6 and 60 months and rejects 5 and 61 with 400.',
  ),
  api(
    'LOAN-API-003',
    'Loan Application',
    'loan.api.spec.ts',
    'Mandatory applicant fields cannot be empty',
    'Blank or missing mandatory fields are rejected with field-level validation errors.',
  ),
  api(
    'LOAN-API-004',
    'Loan Application',
    'loan.api.spec.ts',
    'Duplicate pending submission is rejected',
    'A second application while one awaits a decision returns 409 PENDING_APPLICATION_EXISTS.',
  ),
  api(
    'LOAN-ELIG-002',
    'Loan Eligibility',
    'loan.api.spec.ts',
    'Credit score eligibility boundary (649 / 650)',
    'Credit score 649 is NOT_ELIGIBLE and 650 is ELIGIBLE, all other inputs identical.',
  ),

  // Authorization
  ui(
    'RBAC-UI-001',
    'Authorization',
    'authorization.spec.ts',
    "Applicant cannot view another applicant's application",
    "Opening another applicant's application URL shows Application not found.",
  ),
  ui(
    'RBAC-UI-002',
    'Authorization',
    'authorization.spec.ts',
    'Applicant cannot access admin features',
    'An applicant navigating to /admin is redirected to their dashboard and sees no admin navigation.',
  ),
  ui(
    'RBAC-UI-003',
    'Authorization',
    'authorization.spec.ts',
    'Admin can access application management',
    'An admin sees the review queue, statistics and the decision panel for a submitted application.',
  ),
  api(
    'RBAC-API-001',
    'Authorization',
    'authorization.api.spec.ts',
    'Applicant cannot approve or reject applications',
    'Approve, reject and admin stats return 403 for an applicant token; the application stays SUBMITTED.',
  ),
  api(
    'RBAC-API-002',
    'Authorization',
    'authorization.api.spec.ts',
    'Unauthenticated requests are rejected',
    'Protected loan and QA endpoints return 401 without a token and with a tampered token.',
  ),
  api(
    'RBAC-API-003',
    'Authorization',
    'authorization.api.spec.ts',
    "Applicant cannot read another applicant's records via API",
    "Another applicant's application, history and repayments return 404.",
  ),

  // Repayment
  ui(
    'REPAY-UI-001',
    'Repayment',
    'repayment.spec.ts',
    'Successful simulated repayment',
    'Paying the next instalment marks it Paid and adds a transaction to the history.',
  ),
  ui(
    'REPAY-UI-002',
    'Repayment',
    'repayment.spec.ts',
    'Repayment schedule is complete and consistent',
    'The schedule has one row per month, principal sums to the loan amount and ends at a zero balance.',
  ),
  api(
    'REPAY-API-001',
    'Repayment',
    'repayment.api.spec.ts',
    'Duplicate repayment protection',
    'Repeating a repayment with the same Idempotency-Key returns the original transaction and creates no new one.',
  ),
  api(
    'REPAY-API-002',
    'Repayment',
    'repayment.api.spec.ts',
    'Balance and transaction consistency',
    'Paid + outstanding equals total payable, and transactions match paid instalments one-to-one.',
  ),
  api(
    'REPAY-API-003',
    'Repayment',
    'repayment.api.spec.ts',
    'Invalid repayments are rejected',
    'Out-of-order, already-paid, nonexistent and unapproved-loan repayments are rejected with clear codes.',
  ),

  // Data integrity
  api(
    'DB-INTEG-001',
    'Data Integrity',
    'data-integrity.api.spec.ts',
    'Database integrity checks pass',
    'Read-only SQL checks report no violations in schedules, balances, transactions and relationships.',
  ),
];

const BY_KEY = new Map(SCENARIOS.map((s) => [s.key, s]));

export const SCENARIO_KEY_PATTERN = /^[A-Z]+-[A-Z]+-\d{3}$/;

export function getScenario(key: string): Scenario | undefined {
  return SCENARIO_KEY_PATTERN.test(key) ? BY_KEY.get(key) : undefined;
}

export const isSupportedScenario = (key: string) => getScenario(key) !== undefined;

/** Upserts the registry into qa.automation_scenarios and deactivates removed keys. */
export async function syncScenarios(pool: Queryable): Promise<number> {
  // One statement, so one network round trip: this matters on a remote database
  // (for example a hosted Postgres reached over the internet), where a query per
  // scenario made start-up and every integration test file pay ~30 round trips.
  // A single statement is atomic, so no explicit transaction is needed. The two
  // data-modifying parts touch disjoint rows: the upsert writes keys in the
  // registry, the deactivation only keys that are not in it.
  const rows = SCENARIOS.map((s) => ({
    key: s.key,
    title: s.title,
    description: s.description,
    feature: s.feature,
    layer: s.layer,
    spec_file: s.specFile,
  }));
  await pool.query(
    `WITH input AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb)
         AS x(key text, title text, description text, feature text, layer text, spec_file text)
     ), upserted AS (
       INSERT INTO qa.automation_scenarios (key, title, description, feature, layer, spec_file, is_active, synced_at)
       SELECT key, title, description, feature, layer, spec_file, true, now() FROM input
       ON CONFLICT (key) DO UPDATE SET title=EXCLUDED.title, description=EXCLUDED.description,
         feature=EXCLUDED.feature, layer=EXCLUDED.layer, spec_file=EXCLUDED.spec_file,
         is_active=true, synced_at=now()
       RETURNING key
     )
     UPDATE qa.automation_scenarios SET is_active = false
      WHERE is_active AND key NOT IN (SELECT key FROM input)`,
    [JSON.stringify(rows)],
  );
  return SCENARIOS.length;
}
