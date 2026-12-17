# Test cases

This catalogue lists the **37 test cases seeded** by `npm run db:seed` (`apps/api/src/db/seedQa.ts`). It is generated from the database, so it matches what the QA platform shows on a fresh install. Running the seed again adds only seeded cases that are missing (for example after an interrupted first run); cases added that way get the next free codes, so their TC numbers can differ from this list. Search by scenario key instead.

- **30** approved cases map to an allowlisted Playwright scenario and can run automatically.
- **5** approved cases are **Manual only**: no scenario covers them, so a tester runs them and records the result.
- **1** case is a **Draft** and **1** is **Rejected**. They show the review workflow and cannot be executed.

Status, automation and steps can change in the app (and are versioned in `qa.test_case_revisions`). The app is the source of truth; this file is a snapshot. Execution results are not listed here because none are seeded; they exist only once tests have actually run.

Scenario keys are defined in `apps/api/src/modules/qa/registry/scenarios.ts`. Each one is a Playwright test tagged `@KEY` in `tests/automation/tests/`. A unit test (`apps/api/test/unit/runner.test.ts`) checks the registry and the spec tags match one to one.

## Authentication

| ID      | Title                                                   | Priority | Type       | Status   | Automation        |
| ------- | ------------------------------------------------------- | -------- | ---------- | -------- | ----------------- |
| TC-0001 | Login with valid credentials                            | Critical | Functional | Approved | `AUTH-LOGIN-001`  |
| TC-0002 | Login rejected with invalid credentials                 | High     | Security   | Approved | `AUTH-LOGIN-002`  |
| TC-0003 | Login blocked when fields are missing                   | Medium   | UI         | Approved | `AUTH-LOGIN-003`  |
| TC-0004 | Protected pages require authentication                  | Critical | Security   | Approved | `AUTH-ACCESS-001` |
| TC-0005 | Logout ends the session                                 | High     | Security   | Approved | `AUTH-LOGOUT-001` |
| TC-0006 | Login API accepts valid and rejects invalid credentials | Critical | API        | Approved | `AUTH-API-001`    |

## Loan Application

| ID      | Title                            | Priority | Type       | Status   | Automation        |
| ------- | -------------------------------- | -------- | ---------- | -------- | ----------------- |
| TC-0007 | Submit a valid loan application  | Critical | Functional | Approved | `LOAN-SUBMIT-001` |
| TC-0008 | Reject loan amount below minimum | High     | Boundary   | Approved | `LOAN-VALID-001`  |
| TC-0009 | Reject loan amount above maximum | High     | Boundary   | Approved | `LOAN-VALID-002`  |
| TC-0010 | Reject missing mandatory details | High     | Functional | Approved | `LOAN-VALID-003`  |
| TC-0011 | Reject invalid tenure            | High     | Boundary   | Approved | `LOAN-VALID-004`  |

## Loan Eligibility

| ID      | Title                                          | Priority | Type       | Status   | Automation      |
| ------- | ---------------------------------------------- | -------- | ---------- | -------- | --------------- |
| TC-0012 | Eligibility preview shows correct rate and EMI | High     | Functional | Approved | `LOAN-ELIG-001` |

## Loan Application

| ID      | Title                                           | Priority | Type        | Status   | Automation        |
| ------- | ----------------------------------------------- | -------- | ----------- | -------- | ----------------- |
| TC-0013 | Application status updates after admin decision | High     | Integration | Approved | `LOAN-STATUS-001` |
| TC-0014 | Loan amount boundary values                     | Critical | Boundary    | Approved | `LOAN-API-001`    |
| TC-0015 | Loan tenure boundary values                     | High     | Boundary    | Approved | `LOAN-API-002`    |
| TC-0016 | Mandatory applicant fields cannot be empty      | High     | API         | Approved | `LOAN-API-003`    |
| TC-0017 | Duplicate pending submission is rejected        | Medium   | API         | Approved | `LOAN-API-004`    |

## Loan Eligibility

| ID      | Title                                         | Priority | Type     | Status   | Automation      |
| ------- | --------------------------------------------- | -------- | -------- | -------- | --------------- |
| TC-0018 | Credit score eligibility boundary (649 / 650) | Critical | Boundary | Approved | `LOAN-ELIG-002` |

## Authorization

| ID      | Title                                                     | Priority | Type       | Status   | Automation     |
| ------- | --------------------------------------------------------- | -------- | ---------- | -------- | -------------- |
| TC-0019 | Applicant cannot view another applicant's application     | Critical | Security   | Approved | `RBAC-UI-001`  |
| TC-0020 | Applicant cannot access admin features                    | Critical | Security   | Approved | `RBAC-UI-002`  |
| TC-0021 | Admin can access application management                   | High     | Functional | Approved | `RBAC-UI-003`  |
| TC-0022 | Applicant cannot approve or reject applications           | Critical | Security   | Approved | `RBAC-API-001` |
| TC-0023 | Unauthenticated requests are rejected                     | Critical | Security   | Approved | `RBAC-API-002` |
| TC-0024 | Applicant cannot read another applicant's records via API | Critical | Security   | Approved | `RBAC-API-003` |

## Repayment

| ID      | Title                                         | Priority | Type       | Status   | Automation      |
| ------- | --------------------------------------------- | -------- | ---------- | -------- | --------------- |
| TC-0025 | Successful simulated repayment                | Critical | Functional | Approved | `REPAY-UI-001`  |
| TC-0026 | Repayment schedule is complete and consistent | High     | Functional | Approved | `REPAY-UI-002`  |
| TC-0027 | Duplicate repayment protection                | Critical | API        | Approved | `REPAY-API-001` |
| TC-0028 | Balance and transaction consistency           | High     | API        | Approved | `REPAY-API-002` |
| TC-0029 | Invalid repayments are rejected               | High     | API        | Approved | `REPAY-API-003` |

## Data Integrity

| ID      | Title                          | Priority | Type        | Status   | Automation     |
| ------- | ------------------------------ | -------- | ----------- | -------- | -------------- |
| TC-0030 | Database integrity checks pass | High     | Integration | Approved | `DB-INTEG-001` |

## Authentication

| ID      | Title                                               | Priority | Type     | Status   | Automation  |
| ------- | --------------------------------------------------- | -------- | -------- | -------- | ----------- |
| TC-0031 | Session expires after the configured token lifetime | Medium   | Security | Approved | Manual only |

## Loan Application

| ID      | Title                                             | Priority | Type       | Status   | Automation  |
| ------- | ------------------------------------------------- | -------- | ---------- | -------- | ----------- |
| TC-0032 | Application form is usable on a 375px wide screen | Low      | UI         | Approved | Manual only |
| TC-0033 | Rejected application shows the reviewer note      | Medium   | Functional | Approved | Manual only |

## Authorization

| ID      | Title                                          | Priority | Type       | Status   | Automation  |
| ------- | ---------------------------------------------- | -------- | ---------- | -------- | ----------- |
| TC-0034 | Admin cannot approve an ineligible application | High     | Functional | Approved | Manual only |

## Repayment

| ID      | Title                                  | Priority | Type       | Status   | Automation  |
| ------- | -------------------------------------- | -------- | ---------- | -------- | ----------- |
| TC-0035 | Closed loan shows all instalments paid | Medium   | Regression | Approved | Manual only |

## Loan Eligibility

| ID      | Title                                             | Priority | Type       | Status | Automation  |
| ------- | ------------------------------------------------- | -------- | ---------- | ------ | ----------- |
| TC-0036 | Eligibility preview for a self-employed applicant | Low      | Functional | Draft  | Manual only |

## Loan Application

| ID      | Title                  | Priority | Type     | Status   | Automation  |
| ------- | ---------------------- | -------- | -------- | -------- | ----------- |
| TC-0037 | Loan amount with paise | Low      | Boundary | Rejected | Manual only |

## Full specification of each case

Every case also stores an objective, preconditions, steps, test data and expected result. Examples:

### TC-0018 · Credit score eligibility boundary (649 / 650)

- **Objective:** Verify: Credit score 649 is NOT_ELIGIBLE and 650 is ELIGIBLE, all other inputs identical.
- **Preconditions:** Applicant token available.
- **Test data:** creditScore = 649, 650
- **Steps:**
  1. POST /eligibility/check with credit score 649
  2. Repeat with 650, all other inputs identical
- **Expected result:** 649 is NOT_ELIGIBLE (CREDIT_SCORE check fails); 650 is ELIGIBLE.
- **Automation:** `LOAN-ELIG-002`

### TC-0027 · Duplicate repayment protection

- **Objective:** Verify: Repeating a repayment with the same Idempotency-Key returns the original transaction and creates no new one.
- **Preconditions:** Applicant with an approved loan.
- **Test data:** —
- **Steps:**
  1. POST repayment for instalment 1 with Idempotency-Key K
  2. Repeat the identical request with key K
- **Expected result:** First 201; repeat 200 with Idempotent-Replayed: true and the same transaction; only one transaction exists.
- **Automation:** `REPAY-API-001`

### TC-0024 · Applicant cannot read another applicant's records via API

- **Objective:** Verify: Another applicant's application, history and repayments return 404.
- **Preconditions:** Two applicants; A has an approved loan.
- **Test data:** —
- **Steps:**
  1. As B, GET A's application
  2. GET its history
  3. GET its repayments
- **Expected result:** 404 APPLICATION_NOT_FOUND for each; no data from A is returned.
- **Automation:** `RBAC-API-003`

### TC-0034 · Admin cannot approve an ineligible application

- **Objective:** Verify the approve action is refused for NOT_ELIGIBLE applications.
- **Preconditions:** Seeded application LN-001003 (not eligible).
- **Test data:** —
- **Steps:**
  1. Log in as an admin
  2. Open LN-001003
  3. Try to approve
- **Expected result:** The approval is refused with APPLICANT_NOT_ELIGIBLE and the application stays Under review.
- **Automation:** Manual only

To see the rest, open **QA platform → Test cases**, or call `GET /api/qa/test-cases`.
