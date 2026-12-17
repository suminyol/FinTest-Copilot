# API testing

The loan and QA APIs are tested at three levels. All three use fictional data, and none of them needs a real credential in the repository.

| Level                   | Tool                       | Location                      | Runs against                                                          |
| ----------------------- | -------------------------- | ----------------------------- | --------------------------------------------------------------------- |
| Integration             | Vitest + Supertest         | `apps/api/test/integration/`  | The in-process app and an isolated `*_test` database, rebuilt per run |
| Automated API scenarios | Playwright (`api` project) | `tests/automation/tests/api/` | A running API (dev or CI)                                             |
| Collection              | Postman + Newman           | `postman/`                    | A running API (dev or CI)                                             |

## 1. Integration tests (Vitest)

```bash
npm run test:integration -w @fintest/api
```

- `globalSetup.ts` drops and re-migrates the database named in `TEST_DATABASE_URL`. It **refuses any database whose name does not end in `_test`**, so it cannot touch development or production data.
- Each test file truncates the tables it uses. Files run one at a time (`fileParallelism: false`).
- Coverage includes:
  - authentication, RBAC and record ownership;
  - validation boundaries, approval and rejection, and concurrent approvals;
  - duplicate-safe repayments, including 5 concurrent identical requests;
  - QA test cases (review, versions, conflicts), executions, defects (lifecycle and duplicates), runs, the AI integration, fault flags and the integrity checks.

## 2. Playwright API scenarios

```bash
npm run test:e2e:api
```

There are 13 tagged scenarios (`@AUTH-API-001`, `@LOAN-API-001…004`, `@LOAN-ELIG-002`, `@RBAC-API-001…003`, `@REPAY-API-001…003`, `@DB-INTEG-001`). They use the typed client `tests/automation/src/api/LoanApi.ts` and the assertion helpers in `src/utils/assertions.ts`, which recompute schedules and balances in paise. Each test registers its own fictional applicant, so tests do not depend on each other.

These scenarios are what the QA platform runs when an approved test case maps to them. Run them through the platform to store the results:

```bash
npm run qa:run -- --all                    # every approved automated case
```

```bash
npm run qa:run -- --cases TC-0018,TC-0027  # selected cases
```

The exit code is 0 when everything passes, 1 when anything failed or was blocked, and 2 when the run itself errored.

## 3. Postman collection and Newman

| File                                                         | Purpose                                                                |
| ------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `postman/FinTest_Loan_API_Collection.json`                   | 38 requests in 7 folders, each with test scripts                       |
| `postman/environments/FinTest_Dev.postman_environment.json`  | `baseUrl` = `http://localhost:4000`                                    |
| `postman/environments/FinTest_Test.postman_environment.json` | `baseUrl` = `http://127.0.0.1:4000` (CI)                               |
| `postman/run-newman.mjs`                                     | Runs the collection with Newman                                        |
| `postman/build-collection.py`                                | Generates the collection and environments (edit this, then regenerate) |

### Run it

```bash
npm run test:newman        # dev environment
```

```bash
npm run test:newman:ci     # test environment, as used in CI
```

The admin password is read from `NEWMAN_ADMIN_PASSWORD` or `SEED_USER_PASSWORD` and passed to Newman in memory. `NEWMAN_BASE_URL` overrides the environment's `baseUrl`. A JUnit report is written to `artifacts/newman/newman-<env>.xml`.

To run it in the Postman app instead, import the collection and an environment, then fill in `adminPassword` locally as a _current value_. Do not save it as an _initial value_, because initial values are exported.

### What it covers

| Folder                             | Checks                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 Health                          | Service up                                                                                                                                                                                                                                                                                                                                        |
| 02 Authentication                  | Register (role, token, no password hash returned); login; wrong password gives a generic `INVALID_CREDENTIALS`; missing fields give `VALIDATION_ERROR`; current user; admin login                                                                                                                                                                 |
| 03 Eligibility and applications    | Eligible preview; credit score 649 is not eligible (the CREDIT_SCORE rule fails) and 650 is; amount 9,999 and 10,00,001 rejected; tenure 5 and 61 rejected; blank mandatory field rejected (each pointing at the right field); valid submission; second pending application refused (`PENDING_APPLICATION_EXISTS`); read and list own application |
| 04 Authorization                   | Another applicant gets 404 for the application and its repayments with no data leaked; applicant cannot approve (403); missing and tampered tokens (401); applicant refused by the QA API (403)                                                                                                                                                   |
| 05 Admin decision                  | Admin approves; a second decision is refused (409)                                                                                                                                                                                                                                                                                                |
| 06 Repayment                       | Schedule has 12 instalments, principal adds up to the loan amount, balances chain to zero; out-of-order payment refused; pay instalment 1; same `Idempotency-Key` replays the same transaction with `Idempotent-Replayed: true`; paying twice refused; unknown instalment 404; exactly one transaction exists                                     |
| 07 QA platform and data validation | Admin permissions; report summary shape; each of the 12 database integrity checks reports zero violations                                                                                                                                                                                                                                         |

### Secrets

- The collection and both environments contain no password or token. `adminPassword` is an empty `secret` variable. Tokens and the generated applicant credentials are collection variables, set at run time, and are not exported.
- The Newman runner uses only the CLI and JUnit reporters. The JSON and HTML reporters are not used because they embed environment values.
- This was checked by searching all exported files and the JUnit report for the seeded password: no occurrences.

### Verified results

These runs were performed during development against a live API:

| Run                                                                            | Result                                                                                                         |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Dev environment, no faults                                                     | 38 requests, 101 assertions, 0 failures, exit 0                                                                |
| `ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE` injected                                 | Exit 1. Failed: "649 is below the 650 minimum: not eligible" and "the credit score rule is the one that fails" |
| Fault removed                                                                  | Exit 0                                                                                                         |
| CI-style rehearsal (fresh `_test` database, production builds, random secrets) | 38 requests, 101 assertions, 0 failures                                                                        |
| `REPAYMENT_IDEMPOTENCY_DISABLED` injected (rehearsal)                          | Exit 1. Failed: "replayed with 200, not processed again" and "Idempotent-Replayed header is set"               |

## Database validation

`apps/api/src/db/integrity.ts` defines 12 reusable, read-only SQL checks:

- applications belong to applicants;
- at most one pending application per applicant;
- amount and tenure within the rules;
- status history matches the current status;
- schedules are complete;
- no schedule for undecided or rejected loans;
- schedule principal equals the loan amount;
- schedule balances chain;
- every paid instalment has exactly one transaction;
- transactions match their loan and owner;
- instalments are paid in order;
- loan closure matches repayment state.

They are used by:

- the integration suite (`qaIntegrity.test.ts`), which passes on consistent data and corrupts rows in the isolated test database to prove detection of a broken balance chain, a paid instalment without a transaction and mismatched status history;
- the Playwright scenario `DB-INTEG-001` after real API traffic;
- the Newman folder 07;
- **QA platform → Settings → Database validation** (`GET /api/qa/db-integrity`, any QA role).
