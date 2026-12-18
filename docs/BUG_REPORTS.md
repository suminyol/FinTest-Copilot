# Bug reports

This file lists the bugs actually found while building and testing FinTest Copilot, in a standard defect-report format. Nothing here is invented.

- **Part A** lists genuine bugs in the product or the test code, found by tests or during review, and how each was fixed.
- **Part B** documents a _controlled_ bug: it was injected deliberately through a fault flag to show that the platform detects a regression and tracks it to closure. It is labelled as such.

All environments were local development or CI with fictional data.

---

## Part A: bugs found during development

### BUG-001 · Eligibility ignored the minimum credit score override

| Field               | Value                                                                               |
| ------------------- | ----------------------------------------------------------------------------------- |
| Severity / priority | High / High                                                                         |
| Component           | API, `apps/api/src/modules/los/domain/eligibility.ts`                               |
| Found by            | Integration test `qaFaults.test.ts` (fault-injection test for the 649/650 boundary) |
| Status              | Fixed (commit 6a0988f)                                                              |

**Steps to reproduce**

1. Call `evaluateEligibility(input, { minCreditScore: 649 })` with a credit score of 649.

**Expected:** the override is honoured, so 649 passes the credit check.

**Actual:** the function always compared against the constant `LOAN_RULES.minCreditScore` (650). The `overrides` argument was accepted but silently ignored.

**Root cause and fix:** the threshold was read from the constant. It now uses `overrides.minCreditScore ?? LOAN_RULES.minCreditScore`. Production behaviour, which passes no override, was not affected. The bug was found because a test exercised the override path.

### BUG-002 · Code sequences were not reset between integration tests

| Field               | Value                                                              |
| ------------------- | ------------------------------------------------------------------ |
| Severity / priority | Medium / Medium                                                    |
| Component           | Migration `1797600000000_qa-schema.sql`                            |
| Found by            | Integration test expecting `EXE-00001`, which received `EXE-00002` |
| Status              | Fixed                                                              |

**Steps:** run two integration tests that each create an execution. Between them, the harness truncates with `TRUNCATE … RESTART IDENTITY`.

**Expected:** codes restart at `EXE-00001`. **Actual:** codes continued from the previous test.

**Root cause:** the sequences behind `TC-`, `RUN-`, `EXE-` and `DEF-` codes were not _owned_ by their columns, so `RESTART IDENTITY` did not reset them. **Fix:** `ALTER SEQUENCE … OWNED BY <table>.code` for all four.

### BUG-003 · Login form showed no field-level errors for missing email or password

| Field               | Value                                                                        |
| ------------------- | ---------------------------------------------------------------------------- |
| Severity / priority | Low / Medium                                                                 |
| Component           | Web, `apps/web/src/pages/auth/LoginPage.tsx`                                 |
| Found by            | Automating scenario AUTH-LOGIN-003 ("Login blocked when fields are missing") |
| Status              | Fixed (commit f237824)                                                       |

**Steps:** open `/login` and press _Sign in_ with both fields empty.

**Expected:** "Email is required" and "Password is required" appear next to the fields, and no request is sent.

**Actual:** the page rendered no field-level messages. The form did no validation of its own and relied on the browser's native `required` handling, which shows no in-page error that a user or a test can see consistently.

**Fix:** the form checks required fields before submitting, shows the messages next to the fields, and sends nothing until both are filled. The API still validates independently.

### BUG-004 · Defect could not be moved to _Assigned_ from the lifecycle buttons

| Field               | Value                                                                |
| ------------------- | -------------------------------------------------------------------- |
| Severity / priority | Medium / High                                                        |
| Component           | Web, `apps/web/src/pages/qa/DefectsPage.tsx`                         |
| Found by            | Browser test of acceptance workflow 4 (failure → defect → lifecycle) |
| Status              | Fixed                                                                |

**Steps:** open a defect in _New_ with no assignee, click _Assigned_, then _Confirm_.

**Expected:** the defect moves to Assigned.

**Actual:** the API correctly refused (`Choose an assignee to move the defect to ASSIGNED`), and the status stayed _New_. The dialog had no way to choose an assignee.

**Fix:** the transition dialog shows an assignee picker for _Assigned_, and _Confirm_ stays disabled until an assignee is chosen. The API rule was correct and is unchanged.

### BUG-005 · AI review page offered "Review & save" again for suggestions already saved

| Field               | Value                                               |
| ------------------- | --------------------------------------------------- |
| Severity / priority | Medium / Medium                                     |
| Component           | Web, `apps/web/src/pages/qa/AiGeneratorPage.tsx`    |
| Found by            | Reviewing screenshots of the generation review page |
| Status              | Fixed                                               |

**Steps:** save GEN-001 from a generation as a draft, leave the page, and open the generation again.

**Expected:** GEN-001 is shown as saved, with a link to its test case.

**Actual:** the saved marker lived only in page state. After a reload the suggestion could be saved again, creating a duplicate draft.

**Fix:** a suggestion is shown as saved when the generation's stored `savedTestCases` contain it.

### BUG-006 · Defect history showed user ids for assignee changes

| Field               | Value                                         |
| ------------------- | --------------------------------------------- |
| Severity / priority | Low / Low                                     |
| Component           | API, `GET /api/qa/defects/:id` history query  |
| Found by            | Reviewing the closed DEF-0001 record (Part B) |
| Status              | Fixed                                         |

**Actual:** the history read "assignee: — → b533aa4b-…", a raw user id. **Fix:** the query resolves assignee ids to names for every role, including viewers.

### BUG-007 · Navigating during the session check signed the user out

| Field               | Value                                                                  |
| ------------------- | ---------------------------------------------------------------------- |
| Severity / priority | High / High                                                            |
| Component           | Web, `apps/web/src/lib/auth.tsx`                                       |
| Found by            | RBAC-UI-002 failing against a hosted database (about 220 ms per query) |
| Status              | Fixed                                                                  |

**Steps:** sign in, then navigate to another page while the page-load session check (`GET /api/los/auth/me`) is still in flight. **Actual:** the browser aborts the request, and the app treated any failure of that check as an invalid session: it deleted the token and the next page showed the login screen. A network error or a 5xx had the same effect. Reproduced 5 out of 5 times at a simulated 220 ms round trip. **Fix:** only a 401 ends the session. Other failures keep the token and show a "Cannot reach the server" screen with a retry button. Covered by `apps/web/test/session.test.ts`; RBAC-UI-002 then passed 5 out of 5 times at the same latency.

### BUG-008 · Approving a loan made one database query per instalment

| Field               | Value                                                        |
| ------------------- | ------------------------------------------------------------ |
| Severity / priority | Medium / Medium                                              |
| Component           | API, `approveApplication` (`apps/api/src/modules/los/admin`) |
| Found by            | LOAN-STATUS-001 timing out (10 s) against a hosted database  |
| Status              | Fixed                                                        |

**Actual:** the repayment schedule was inserted one row at a time, so a 36-month approval made about 42 sequential queries: 9.6 s at a simulated 220 ms round trip, longer for 60 months. **Fix:** the schedule is inserted with one statement in the same transaction: 1.8 s for 36 months at the same latency. A new integration test checks that every stored instalment equals the domain builder's output.

### Found while running on Windows with Supabase

Running the project on a Windows laptop against a hosted Supabase database (about 205 ms per query) exposed problems that a local database never showed. Each was reproduced in the development container (with a proxy adding the same latency where it mattered), fixed with a test, and merged.

| Problem                                                                                                   | Effect                                                               | Fix                                                                                                               |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Registry sync made ~33 sequential queries; integration timeouts could not be raised from the command line | Every integration file failed in setup (`Hook timed out in 10000ms`) | One-statement sync; timeouts set in the Vitest project ([#3](https://github.com/suminyol/FinTest-Copilot/pull/3)) |
| `.env.example` pinned `E2E_API_URL` to port 4000                                                          | Playwright ignored `API_PORT=5000`                                   | Follows `API_PORT` unless set ([#4](https://github.com/suminyol/FinTest-Copilot/pull/4))                          |
| The web dev server ignored `.env` and proxied `/api` to port 4000                                         | 15 UI tests failed with HTTP 502                                     | Proxy follows `API_PORT` ([#5](https://github.com/suminyol/FinTest-Copilot/pull/5))                               |
| BUG-007 and BUG-008 above                                                                                 | RBAC-UI-002 and LOAN-STATUS-001 failed                               | ([#6](https://github.com/suminyol/FinTest-Copilot/pull/6))                                                        |
| The "AI is not configured" banner named only `AI_SERVICE_URL`                                             | A missing `AI_SERVICE_TOKEN` looked like a URL problem               | Banner names both ([#7](https://github.com/suminyol/FinTest-Copilot/pull/7))                                      |
| A Groq rejection showed only `BadRequestError`                                                            | The cause of an HTTP 400 could not be diagnosed                      | Groq's code and message are reported ([#8](https://github.com/suminyol/FinTest-Copilot/pull/8))                   |
| The seed skipped the whole QA catalogue if any case existed                                               | A first seed interrupted after 5 of 37 cases was never completed     | The seed adds missing cases ([#9](https://github.com/suminyol/FinTest-Copilot/pull/9))                            |

Not product defects, but recorded because they cost time: the regular Wi-Fi network blocked outgoing port 5432 (a mobile hotspot worked); the Supabase certificate authority had to be trusted (`sslrootcert` in the connection string); and a small fixed Windows page file caused out-of-memory crashes in Node and Chromium (`Zone Allocation failed`, `ERR_INSUFFICIENT_RESOURCES`) until it was set to system-managed.

### Test-code bugs (not product defects)

| ID       | Problem                                                                                                                                                 | Fix                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| TEST-001 | The logout UI test always passed: the session-injection init script re-added the token on every navigation, so "logged out" pages were logged in again. | The token is injected once per tab, and the logout test signs in through the real form. |
| TEST-002 | A Postman test script declared `const data`, which collides with a legacy global in the Postman sandbox (SyntaxError in Newman).                        | Renamed the variable; regenerated the collection.                                       |
| TEST-003 | The eligibility badge assertion depended on display wording.                                                                                            | Asserts on the stable `data-eligibility` attribute.                                     |

### Security scan note (not a defect)

GitGuardian flagged two items on pull request suminyol/FinTest-Copilot#1:

- `docker-compose.yml` uses `${POSTGRES_PASSWORD}` interpolation. That is a reference to an environment variable, not a secret, so the finding is a false positive.
- A literal password in the test harness. It was replaced with per-run random values.

No real credential has been committed.

---

## Part B: controlled bug, tracked through the platform

The record below comes from the development environment. The project owner repeated the same demonstration on Windows with Supabase: with `ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE` on, run RUN-0007 failed TC-0021 (scenario `LOAN-ELIG-002`) with `credit score 649 must not be eligible`, while unrelated cases still passed. A Critical defect was logged from execution EXE-00022 and later closed after the fault was switched off. (Case numbers differ because that database's catalogue was completed by a later seed.)

### DEF-0001 · Credit score eligibility boundary (649 / 650) fails _(injected)_

| Field               | Value                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| Severity / priority | Critical / High                                                                                          |
| Origin              | **Deliberately injected** with fault flag `ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE` to demonstrate detection |
| Test case           | TC-0018 · Credit score eligibility boundary (649 / 650), scenario `LOAN-ELIG-002`                        |
| First failure       | EXE-00008 in automated run RUN-0004                                                                      |
| Reporter / assignee | Sana Qureshi (QA engineer)                                                                               |
| Final status        | Closed                                                                                                   |

**Steps to reproduce:** `POST /api/los/eligibility/check` with credit score 649 and otherwise eligible data.

**Expected:** `NOT_ELIGIBLE`, and the `CREDIT_SCORE` check fails.

**Actual:** `ELIGIBLE`. The Playwright failure, stored with the execution, reads:

```
Error: credit score 649 must not be eligible
Expected: "NOT_ELIGIBLE"
Received: "ELIGIBLE"
  at tests/automation/tests/api/loan.api.spec.ts:102
```

The control case TC-0012 (eligible applicant) passed in the same run, which isolates the fault to the boundary.

**What the platform recorded**

1. The failure was logged as DEF-0001 from the failed execution, with expected and actual results prefilled from the stored evidence.
2. An **AI analysis** was requested. It was stored as a suggestion (mock provider in this environment). The defect's status stayed _New_.
3. The same failure recurred in RUN-0005 through RUN-0008. Trying to log a new defect returned `409 DUPLICATE_DEFECT`, so each failure was **linked** to DEF-0001 instead. The defect lists 5 linked failures: EXE-00008, -00010, -00011, -00013 and -00014.
4. Lifecycle: New → Assigned (Sana Qureshi) → In Progress → Fixed.
5. The fault flag was removed (the "fix"). RUN-0009 reran TC-0018 and TC-0012, and both **passed**.
6. Retest → Closed, after the passing rerun.

The same detection was shown in Newman (two assertions failed on the 649 request while the bug was active) and in a CI-style rehearsal with `REPAYMENT_IDEMPOTENCY_DISABLED` (TC-0027 failed, 29 of 30 passed, exit code 1).
