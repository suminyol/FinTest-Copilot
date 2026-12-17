/**
 * QA platform seed: test cases only. No executions, results or defects are
 * seeded: every execution in the platform comes from a real run.
 */
import type pg from 'pg';
import type { AuthUser } from '../modules/los/auth/types.js';
import { getScenario, syncScenarios } from '../modules/qa/registry/scenarios.js';
import type { Priority, TestType } from '../modules/qa/schemas.js';
import {
  approveTestCase,
  createTestCase,
  rejectTestCase,
} from '../modules/qa/testCases/testCases.service.js';

interface SeedCase {
  scenarioKey?: string;
  title?: string;
  feature?: string;
  objective?: string;
  preconditions: string;
  steps: string[];
  testData?: string;
  expectedResult: string;
  priority: Priority;
  testType: TestType;
  review?: 'APPROVED' | 'REJECTED' | 'DRAFT';
}

const APPLICANT = 'Logged in as seeded applicant rohan.mehta@fintest.test.';
const ADMIN = 'Logged in as seeded admin neha.kapoor@fintest.test.';

const CASES: SeedCase[] = [
  // ---- Authentication ----
  {
    scenarioKey: 'AUTH-LOGIN-001',
    preconditions: 'A registered, active applicant account exists.',
    steps: ['Open /login', 'Enter a valid email and password', 'Click Sign in'],
    testData: 'Freshly registered applicant',
    expectedResult: 'The applicant lands on /dashboard and sees their name in the header.',
    priority: 'CRITICAL',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'AUTH-LOGIN-002',
    preconditions: 'A registered applicant account exists.',
    steps: ['Open /login', 'Enter the email with a wrong password', 'Click Sign in'],
    testData: 'password = WrongPass999',
    expectedResult:
      'The "Email or password is incorrect" error is shown and the user stays on /login without a session.',
    priority: 'HIGH',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'AUTH-LOGIN-003',
    preconditions: 'None.',
    steps: ['Open /login', 'Leave email and password empty', 'Click Sign in'],
    expectedResult:
      'Field errors "Email is required" and "Password is required" are shown and no request creates a session.',
    priority: 'MEDIUM',
    testType: 'UI',
  },
  {
    scenarioKey: 'AUTH-ACCESS-001',
    preconditions: 'No active session.',
    steps: ['Open /dashboard directly', 'Open /admin directly', 'Open /applications/new directly'],
    expectedResult: 'Each protected page redirects to /login.',
    priority: 'CRITICAL',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'AUTH-LOGOUT-001',
    preconditions: 'Applicant is logged in.',
    steps: ['Click Sign out', 'Navigate back to /dashboard'],
    expectedResult: 'The session token is cleared and /dashboard redirects to /login.',
    priority: 'HIGH',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'AUTH-API-001',
    preconditions: 'A registered applicant account exists.',
    steps: [
      'POST /api/los/auth/login with valid credentials',
      'POST with a wrong password',
      'POST with an empty body',
    ],
    expectedResult:
      '200 with a token and user; 401 INVALID_CREDENTIALS; 400 VALIDATION_ERROR naming email and password.',
    priority: 'CRITICAL',
    testType: 'API',
  },

  // ---- Loan application ----
  {
    scenarioKey: 'LOAN-SUBMIT-001',
    preconditions: 'Applicant without a pending application is logged in.',
    steps: [
      'Open New application',
      'Fill personal, financial and loan details with valid values',
      'Submit',
    ],
    testData: 'INR 2,50,000 for 24 months, credit score 760',
    expectedResult:
      'The application is created with an LN- reference, status "Under review" and an eligibility result.',
    priority: 'CRITICAL',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'LOAN-VALID-001',
    preconditions: APPLICANT,
    steps: ['Open New application', 'Enter loan amount 9999 with otherwise valid data', 'Submit'],
    testData: 'loanAmount = 9999',
    expectedResult:
      '"Loan amount must be at least INR 10,000" is shown and no application is created.',
    priority: 'HIGH',
    testType: 'BOUNDARY',
  },
  {
    scenarioKey: 'LOAN-VALID-002',
    preconditions: APPLICANT,
    steps: [
      'Open New application',
      'Enter loan amount 1000001 with otherwise valid data',
      'Submit',
    ],
    testData: 'loanAmount = 1000001',
    expectedResult:
      '"Loan amount must be at most INR 10,00,000" is shown and no application is created.',
    priority: 'HIGH',
    testType: 'BOUNDARY',
  },
  {
    scenarioKey: 'LOAN-VALID-003',
    preconditions: APPLICANT,
    steps: ['Open New application', 'Clear full name, phone and employer name', 'Submit'],
    expectedResult:
      'Each blank mandatory field shows a "cannot be empty"/"is required" error and nothing is submitted.',
    priority: 'HIGH',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'LOAN-VALID-004',
    preconditions: APPLICANT,
    steps: ['Enter tenure 5 and submit', 'Enter tenure 61 and submit'],
    testData: 'tenureMonths = 5, 61',
    expectedResult: 'Tenure errors "at least 6 months" and "at most 60 months" are shown.',
    priority: 'HIGH',
    testType: 'BOUNDARY',
  },
  {
    scenarioKey: 'LOAN-ELIG-001',
    preconditions: APPLICANT,
    steps: [
      'Fill the form with credit score 760, INR 3,00,000 for 36 months',
      'Click Check eligibility',
    ],
    expectedResult:
      'Preview shows ELIGIBLE, 11.50% p.a. and the EMI calculated by the reducing-balance formula.',
    priority: 'HIGH',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'LOAN-STATUS-001',
    preconditions: 'Applicant has a submitted, eligible application.',
    steps: [
      'Applicant views the application (Under review)',
      'Admin approves it with a note',
      'Applicant reloads the application',
    ],
    expectedResult:
      'Status changes to Approved, the note and timeline entry are visible, and the schedule appears.',
    priority: 'HIGH',
    testType: 'INTEGRATION',
  },
  {
    scenarioKey: 'LOAN-API-001',
    preconditions: 'Applicant token available.',
    steps: [
      'POST /applications with 10000',
      'POST with 1000000 (new applicant)',
      'POST with 9999',
      'POST with 1000001',
    ],
    expectedResult: '201, 201, 400, 400; the 400s name loanAmount.',
    priority: 'CRITICAL',
    testType: 'BOUNDARY',
  },
  {
    scenarioKey: 'LOAN-API-002',
    preconditions: 'Applicant token available.',
    steps: [
      'POST with tenure 6',
      'POST with tenure 60 (new applicant)',
      'POST with 5',
      'POST with 61',
    ],
    expectedResult: '201, 201, 400, 400; the 400s name tenureMonths.',
    priority: 'HIGH',
    testType: 'BOUNDARY',
  },
  {
    scenarioKey: 'LOAN-API-003',
    preconditions: 'Applicant token available.',
    steps: ['POST with fullName "   "', 'POST without phone', 'POST with employerName ""'],
    expectedResult: '400 VALIDATION_ERROR with field-level details for each blank field.',
    priority: 'HIGH',
    testType: 'API',
  },
  {
    scenarioKey: 'LOAN-API-004',
    preconditions: 'Applicant has a SUBMITTED application.',
    steps: ['POST a second application'],
    expectedResult: '409 PENDING_APPLICATION_EXISTS; still one pending application.',
    priority: 'MEDIUM',
    testType: 'API',
  },
  {
    scenarioKey: 'LOAN-ELIG-002',
    preconditions: 'Applicant token available.',
    steps: [
      'POST /eligibility/check with credit score 649',
      'Repeat with 650, all other inputs identical',
    ],
    testData: 'creditScore = 649, 650',
    expectedResult: '649 is NOT_ELIGIBLE (CREDIT_SCORE check fails); 650 is ELIGIBLE.',
    priority: 'CRITICAL',
    testType: 'BOUNDARY',
  },

  // ---- Authorization ----
  {
    scenarioKey: 'RBAC-UI-001',
    preconditions: 'Two applicants; applicant A has an application.',
    steps: ['Log in as applicant B', "Open applicant A's application URL"],
    expectedResult: '"Application not found" is shown; no data from A is visible.',
    priority: 'CRITICAL',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'RBAC-UI-002',
    preconditions: APPLICANT,
    steps: ['Navigate to /admin', 'Look for admin navigation'],
    expectedResult: 'The applicant is redirected to /dashboard; no Admin links are shown.',
    priority: 'CRITICAL',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'RBAC-UI-003',
    preconditions: ADMIN,
    steps: ['Open /admin', 'Open a submitted application'],
    expectedResult:
      'Stats and review queue are visible; the decision panel offers Approve and Reject.',
    priority: 'HIGH',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'RBAC-API-001',
    preconditions: 'Applicant token and a submitted application.',
    steps: [
      'POST /admin/applications/:id/approve as applicant',
      'POST /reject as applicant',
      'GET /admin/stats as applicant',
    ],
    expectedResult: '403 FORBIDDEN for all; the application stays SUBMITTED.',
    priority: 'CRITICAL',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'RBAC-API-002',
    preconditions: 'None.',
    steps: [
      'GET /applications without a token',
      'GET with a tampered token',
      'GET /api/qa/test-cases without a token',
    ],
    expectedResult: '401 for each request.',
    priority: 'CRITICAL',
    testType: 'SECURITY',
  },
  {
    scenarioKey: 'RBAC-API-003',
    preconditions: 'Two applicants; A has an approved loan.',
    steps: ["As B, GET A's application", 'GET its history', 'GET its repayments'],
    expectedResult: '404 APPLICATION_NOT_FOUND for each; no data from A is returned.',
    priority: 'CRITICAL',
    testType: 'SECURITY',
  },

  // ---- Repayment ----
  {
    scenarioKey: 'REPAY-UI-001',
    preconditions: 'Applicant with an approved loan is logged in.',
    steps: ['Open the approved application', 'Click Pay next instalment'],
    expectedResult: 'Instalment 1 shows Paid and a transaction appears in the history.',
    priority: 'CRITICAL',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'REPAY-UI-002',
    preconditions: 'Applicant with an approved loan is logged in.',
    steps: ['Open the approved application', 'Read the repayment schedule table'],
    expectedResult:
      'One row per month of tenure, principal totals the loan amount and the final closing balance is 0.',
    priority: 'HIGH',
    testType: 'FUNCTIONAL',
  },
  {
    scenarioKey: 'REPAY-API-001',
    preconditions: 'Applicant with an approved loan.',
    steps: [
      'POST repayment for instalment 1 with Idempotency-Key K',
      'Repeat the identical request with key K',
    ],
    expectedResult:
      'First 201; repeat 200 with Idempotent-Replayed: true and the same transaction; only one transaction exists.',
    priority: 'CRITICAL',
    testType: 'API',
  },
  {
    scenarioKey: 'REPAY-API-002',
    preconditions: 'Applicant with an approved loan and two payments.',
    steps: ['GET /applications/:id/repayments'],
    expectedResult:
      'paid + outstanding = total payable; transactions match paid instalments one-to-one.',
    priority: 'HIGH',
    testType: 'API',
  },
  {
    scenarioKey: 'REPAY-API-003',
    preconditions: 'Applicant with an approved loan and a submitted loan.',
    steps: [
      'Pay instalment 2 before 1',
      'Pay instalment 1 twice with different keys',
      'Pay instalment 99',
      'Pay on the submitted loan',
    ],
    expectedResult:
      '409 INSTALLMENT_OUT_OF_ORDER, 409 INSTALLMENT_ALREADY_PAID, 404 INSTALLMENT_NOT_FOUND, 409 LOAN_NOT_ACTIVE.',
    priority: 'HIGH',
    testType: 'API',
  },

  // ---- Data integrity ----
  {
    scenarioKey: 'DB-INTEG-001',
    preconditions: 'Isolated test database with seeded loans.',
    steps: ['GET /api/qa/db-integrity as a QA user'],
    expectedResult:
      'All read-only checks pass: schedules complete, balances chain, transactions match instalments.',
    priority: 'HIGH',
    testType: 'INTEGRATION',
  },

  // ---- Manual-only cases (no automation implemented) ----
  {
    title: 'Session expires after the configured token lifetime',
    feature: 'Authentication',
    objective: 'Verify that an expired session forces a new login.',
    preconditions: 'JWT_TTL_MINUTES set to a short value in a test environment.',
    steps: ['Log in', 'Wait until the token lifetime passes', 'Open any protected page'],
    expectedResult: 'The user is sent to /login with a session-expired message.',
    priority: 'MEDIUM',
    testType: 'SECURITY',
  },
  {
    title: 'Application form is usable on a 375px wide screen',
    feature: 'Loan Application',
    objective: 'Verify the application form layout on small screens.',
    preconditions: APPLICANT,
    steps: ['Open New application at 375px width', 'Fill and review all sections'],
    expectedResult: 'No horizontal scrolling; all fields and errors are readable.',
    priority: 'LOW',
    testType: 'UI',
  },
  {
    title: 'Rejected application shows the reviewer note',
    feature: 'Loan Application',
    objective: 'Verify the applicant sees why the loan was rejected.',
    preconditions: 'Seeded applicant priya.nair@fintest.test (rejected application).',
    steps: ['Log in as priya.nair', 'Open LN-001004'],
    expectedResult: 'Status Rejected with the admin note about the debt-to-income ratio.',
    priority: 'MEDIUM',
    testType: 'FUNCTIONAL',
  },
  {
    title: 'Admin cannot approve an ineligible application',
    feature: 'Authorization',
    objective: 'Verify the approve action is refused for NOT_ELIGIBLE applications.',
    preconditions: 'Seeded application LN-001003 (not eligible).',
    steps: ['Log in as an admin', 'Open LN-001003', 'Try to approve'],
    expectedResult:
      'The approval is refused with APPLICANT_NOT_ELIGIBLE and the application stays Under review.',
    priority: 'HIGH',
    testType: 'FUNCTIONAL',
  },
  {
    title: 'Closed loan shows all instalments paid',
    feature: 'Repayment',
    objective: 'Verify a fully repaid loan is closed.',
    preconditions: 'Seeded applicant arjun.das@fintest.test.',
    steps: ['Log in as arjun.das', 'Open the closed loan'],
    expectedResult: 'Status Closed; every instalment Paid; outstanding INR 0.',
    priority: 'MEDIUM',
    testType: 'REGRESSION',
  },

  // ---- Review examples ----
  {
    title: 'Eligibility preview for a self-employed applicant',
    feature: 'Loan Eligibility',
    objective: 'Check the preview for self-employed applicants.',
    preconditions: APPLICANT,
    steps: ['Choose Self-employed', 'Check eligibility'],
    expectedResult: 'Preview shows the same rules as for salaried applicants.',
    priority: 'LOW',
    testType: 'FUNCTIONAL',
    review: 'DRAFT',
  },
  {
    title: 'Loan amount with paise',
    feature: 'Loan Application',
    objective: 'Check amounts with decimals.',
    preconditions: APPLICANT,
    steps: ['Enter 25000.50 as amount', 'Submit'],
    expectedResult: 'Rejected: loan amount must be whole rupees.',
    priority: 'LOW',
    testType: 'BOUNDARY',
    review: 'REJECTED',
  },
];

export const QA_USERS = [
  { email: 'sana.qureshi@fintest.test', fullName: 'Sana Qureshi', role: 'QA_ENGINEER' as const },
  { email: 'rahul.bose@fintest.test', fullName: 'Rahul Bose', role: 'VIEWER' as const },
];

/**
 * Seeds the QA catalogue. Safe to run again: it adds only the seeded cases that
 * are missing (matched by title among MANUAL cases), so a first run that was
 * interrupted (for example by a dropped connection to a hosted database) is
 * completed on the next run. Cases saved from AI suggestions, edits and
 * execution history are never touched.
 */
export async function seedQa(
  pool: pg.Pool,
  admin: AuthUser,
  engineer: AuthUser,
  log: (msg: string) => void,
): Promise<{ total: number; created: number; approved: number }> {
  const synced = await syncScenarios(pool);
  log(`automation registry: ${synced} scenarios synced`);

  const { rows } = await pool.query<{ title: string }>(
    `SELECT title FROM qa.test_cases WHERE source = 'MANUAL'`,
  );
  const present = new Set(rows.map((r) => r.title));
  const titleOf = (c: SeedCase) => c.title ?? getScenario(c.scenarioKey!)!.title;
  const missing = CASES.filter((c) => !present.has(titleOf(c)));
  if (missing.length === 0) {
    log(`test cases: all ${CASES.length} seeded cases present, nothing to add`);
    return { total: CASES.length, created: 0, approved: 0 };
  }

  let approved = 0;
  for (const c of missing) {
    const scenario = c.scenarioKey ? getScenario(c.scenarioKey) : undefined;
    if (c.scenarioKey && !scenario)
      throw new Error(`Seed references unknown scenario ${c.scenarioKey}`);
    const tc = await createTestCase(pool, engineer, {
      title: titleOf(c),
      description: scenario?.description ?? '',
      feature: c.feature ?? scenario!.feature,
      objective: c.objective ?? `Verify: ${scenario!.description}`,
      preconditions: c.preconditions,
      steps: c.steps,
      testData: c.testData ?? '',
      expectedResult: c.expectedResult,
      priority: c.priority,
      testType: c.testType,
      automationEligible: !!scenario,
      scenarioKey: scenario?.key ?? null,
    });
    const review = c.review ?? 'APPROVED';
    if (review === 'APPROVED') {
      await approveTestCase(pool, admin, tc.id, 'Reviewed against the loan business rules.');
      approved += 1;
    } else if (review === 'REJECTED') {
      await rejectTestCase(pool, admin, tc.id, 'Duplicates the loan amount validation cases.');
    }
  }
  const already = CASES.length - missing.length;
  log(
    `test cases: ${missing.length} created (${approved} approved)` +
      (already ? `, ${already} already present` : '') +
      '; no executions seeded',
  );
  return { total: CASES.length, created: missing.length, approved };
}
