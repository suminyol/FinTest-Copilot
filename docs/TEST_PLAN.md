# Test plan: FinTest Lending (Loan Origination System)

## 1. Purpose and scope

This plan covers testing of the **FinTest Lending** demo loan system and of the QA platform that manages that testing. All data is fictional. There are no real banking, credit bureau or payment integrations.

**In scope**

- Authentication: registration, login, logout and session handling.
- Loan application: field validation, amount and tenure limits, and eligibility (age, income, credit score, debt-to-income).
- Admin decisions (approve and reject) and the application status lifecycle.
- Authorization: role checks and record ownership.
- Repayment: schedule correctness, payment ordering and idempotency.
- Data integrity of the stored loan data.
- The QA platform itself: test cases, review, execution, defects, reports, RBAC and the AI guardrails.

**Out of scope**

- Performance and load testing.
- Penetration testing beyond the authorization checks listed here.
- Cross-browser runs other than Chromium.
- Real payment rails and real LLM output quality (see the limitations in [AI_MODULE.md](AI_MODULE.md)).

## 2. Business rules under test

| ID   | Rule                                                                                     | Verified by                                                      |
| ---- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| BR-1 | Loan amount ₹10,000 – ₹10,00,000; invalid amounts rejected                               | LOAN-API-001, LOAN-VALID-001/002, Newman 03, unit tests          |
| BR-2 | Tenure 6 – 60 months                                                                     | LOAN-API-002, LOAN-VALID-004, Newman 03                          |
| BR-3 | Mandatory applicant fields cannot be empty                                               | LOAN-API-003, LOAN-VALID-003, Newman 03                          |
| BR-4 | Eligibility: age 21–60, income ≥ ₹25,000, credit score ≥ 650, total EMIs ≤ 50% of income | LOAN-ELIG-001/002, unit boundary tests, Newman 03                |
| BR-5 | Only admins approve or reject; ineligible applications cannot be approved                | RBAC-API-001, RBAC-UI-002/003, LOAN-STATUS-001, TC-0034 (manual) |
| BR-6 | Applicants can only access their own records                                             | RBAC-API-003, RBAC-UI-001, Newman 04                             |
| BR-7 | Repeated repayment requests never create duplicate transactions                          | REPAY-API-001, integration (5 concurrent requests), Newman 06    |
| BR-8 | Repayments are made in order; schedule principal equals the loan amount                  | REPAY-API-002/003, REPAY-UI-002, DB-INTEG-001                    |

## 3. Test levels and approach

| Level           | Tooling                         | What it proves                                                                                                                                                                           | Command                                                         |
| --------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Unit            | Vitest                          | Pure rules: eligibility boundaries, EMI and schedule maths in paise, date edge cases, validation schemas, runner helpers (grep pattern, env allowlist, result parsing, artifact signing) | `npm run test:unit -w @fintest/api`, `npm test -w @fintest/web` |
| Integration     | Vitest + Supertest + PostgreSQL | API behaviour with a real database: RBAC, ownership, concurrency, idempotency, QA workflows, AI integration through a stub                                                               | `npm run test:integration -w @fintest/api`                      |
| AI service      | pytest                          | Schema validation, repair, guardrails, error mapping (fake LLM)                                                                                                                          | `cd services/ai && .venv/bin/python -m pytest`                  |
| API end to end  | Playwright `api` project        | Business rules over HTTP against a running system                                                                                                                                        | `npm run test:e2e:api`                                          |
| UI end to end   | Playwright `ui` project         | User journeys in Chromium: auth, application, authorization, repayment                                                                                                                   | `npm run test:e2e:ui`                                           |
| Collection      | Postman + Newman                | Contract and rules, runnable by non-developers                                                                                                                                           | `npm run test:newman`                                           |
| Data validation | 12 read-only SQL checks         | Stored data is consistent after real traffic                                                                                                                                             | QA platform Settings, `DB-INTEG-001`, Newman 07                 |
| Manual          | QA platform manual execution    | Cases without automation (TC-0031…TC-0035)                                                                                                                                               | Test case → Record manual execution                             |

Test design techniques:

- **Boundary value analysis** for amount, tenure, credit score (649/650), age and debt-to-income.
- **Equivalence partitioning** for employment types and eligibility outcomes.
- **State transition testing** for the application lifecycle and the defect lifecycle.
- **Negative testing** for authorization and validation.
- **Concurrency tests** for approvals and repayments.

## 4. Test environments

| Environment       | Database                               | How it is created                                                                | Used by                                            |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| Local development | `fintest`                              | `npm run db:migrate && npm run db:seed`                                          | Manual exploration, QA platform runs, Newman (dev) |
| Integration       | `fintest_test`                         | Rebuilt by the test setup on every run. Refused unless the name ends in `_test`. | Vitest integration                                 |
| CI end to end     | `fintest_e2e_test` (service container) | Migrated and seeded in the workflow                                              | Playwright via the QA runner, Newman (test)        |

Destructive operations (dropping schemas, truncating tables) exist only in the integration setup, and it refuses any database not named `*_test`. The seed and the QA runner refuse to run when `NODE_ENV=production`. Fault injection is rejected at start-up in production.

## 5. Test data

- Seeded users and loans are fictional (`*.fintest.test`, Indian names, made-up employers). The password comes from `SEED_USER_PASSWORD`.
- Automated tests create their own applicants with unique emails (`*@e2e.fintest.test`) and random passwords, so runs are independent and repeatable.
- Monetary assertions compare in paise to avoid floating-point drift.

## 6. Entry and exit criteria

**Entry:** the build compiles, migrations apply on an empty database, and the seed succeeds.

**Exit (enforced by CI on every push and pull request):**

- lint, format check and typecheck are clean;
- all unit, integration and AI service tests pass;
- every approved automated test case passes through the QA runner (exit code 0);
- the Newman collection passes with zero failed assertions;
- no open Critical defect for the release scope.

## 7. Defect management

Failures are logged as defects from the failed execution, so the evidence is attached automatically. A repeated failure of the same test case is linked to the open defect instead of creating a duplicate. Lifecycle, severity and RBAC are described in [ARCHITECTURE.md](ARCHITECTURE.md#defect-lifecycle), and found defects in [BUG_REPORTS.md](BUG_REPORTS.md).

Severity guide:

- **Critical:** money, ownership or authorization is wrong.
- **High:** a business rule is wrong.
- **Medium:** a workflow is broken but has a workaround.
- **Low:** cosmetic.

## 8. Demonstrating detection (controlled bugs)

To show the suite catches real regressions, an admin can inject one of three controlled bugs (QA platform → Settings). This requires `ALLOW_FAULT_INJECTION=true` and is impossible in production. Verified during development:

| Injected bug                   | Detected by                     | Observed                                                                                                                            |
| ------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Credit score 649 accepted      | LOAN-ELIG-002 (TC-0018), Newman | TC-0018 failed ("credit score 649 must not be eligible"); the control case TC-0012 passed; after removing the bug, the rerun passed |
| Missing ownership check        | RBAC-API-003, RBAC-UI-001       | Both failed; screenshot captured for the UI case                                                                                    |
| Repayment idempotency disabled | REPAY-API-001, Newman           | 29 of 30 passed, TC-0027 failed; Newman failed on replay assertions                                                                 |

## 9. Risks

| Risk                                  | Mitigation                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Flaky UI timing                       | Web-first assertions, `data-testid` locators, no fixed sleeps, retries set to 0 so flakiness is visible                     |
| Tests depending on each other's data  | Each test creates its own applicant; worker-scoped staff sessions only act on that test's own records                       |
| Login rate limiting during large runs | `AUTH_RATE_LIMIT_MAX` is raised only in test environments                                                                   |
| Secrets leaking into reports          | Child process env allowlist; Newman CLI and JUnit reporters only; masked CI secrets; searches of generated files found none |
| AI suggestions inventing requirements | Traceability filter, strict schema, draft-only saving, admin approval                                                       |

## 10. Deliverables

- Test cases: [TEST_CASES.md](TEST_CASES.md), live in the QA platform.
- Automation: `tests/automation` (Playwright), `postman/` (Newman).
- Reports: QA platform Reports (CSV and PDF), the per-execution PDF, the Playwright HTML report per run, and JUnit from Newman.
- Defect reports: [BUG_REPORTS.md](BUG_REPORTS.md).
