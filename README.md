# FinTest Copilot

An AI-assisted testing platform for a **simulated** Loan Origination System (LOS).
It combines a demo loan app (the system under test), a QA dashboard, a Playwright automation framework,
a Postman/Newman API suite, and two AI helpers: a test case generator and a defect analyzer.

> All data is fictional. There are no real banking, credit bureau or payment integrations.
> Test statuses come only from Playwright's own results; the AI never decides PASS/FAIL,
> never runs generated code and never changes a defect's status.

## Documentation

| Document                                           | Contents                                                                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| [Architecture](docs/ARCHITECTURE.md)               | Components, data model, execution flow, defect lifecycle, RBAC, controlled faults |
| [Test plan](docs/TEST_PLAN.md)                     | Scope, business-rule traceability, levels, entry/exit criteria, risks             |
| [Test cases](docs/TEST_CASES.md)                   | The seeded test case catalogue, by feature                                        |
| [Bug reports](docs/BUG_REPORTS.md)                 | Real bugs found while building this, and a defect found by the platform itself    |
| [API testing](docs/API_TESTING.md)                 | Vitest, Playwright, Newman and database validation                                |
| [AI module](docs/AI_MODULE.md)                     | Generator and analyzer: guardrails, configuration, errors, mock provider          |
| [Loan API reference](docs/API.md)                  | Endpoints and business rules of the demo loan app                                 |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | The original plan and roadmap                                                     |

## Status

| Phase | Scope                                                              | State                                                                                              |
| ----- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 1     | Monorepo scaffolding, tooling, Express skeleton                    | Done                                                                                               |
| 2–4   | **Demo loan application**: database, REST API, React UI, seed data | Done                                                                                               |
| 5     | QA schema, test case management, executions, defects, RBAC         | Done                                                                                               |
| 6     | Playwright framework, automation registry, runner                  | Done                                                                                               |
| 7     | AI service: test generation and defect analysis                    | Done (generation and defect analysis verified live on Groq; see [Limitations](#known-limitations)) |
| 8     | QA dashboard, reports (CSV/PDF), Postman/Newman, GitHub Actions    | Done                                                                                               |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    LOS[Loan app pages]
    QA[QA platform /qa]
  end
  subgraph API["Express API :4000"]
    LOSAPI[/api/los/]
    QAAPI[/api/qa/]
    RUNNER[Runner service]
  end
  PG[(PostgreSQL 16<br/>schemas los + qa)]
  PW[Playwright suite]
  AI["AI service :8000<br/>FastAPI + LangChain"]
  LLM[(Groq or mock)]
  LOS --> LOSAPI
  QA --> QAAPI
  LOSAPI --> PG
  QAAPI --> PG
  QAAPI -- "approved, allowlisted cases" --> RUNNER
  RUNNER -- "spawn, no shell, --grep @KEYS" --> PW
  PW -- "HTTP + browser" --> LOSAPI
  RUNNER -- "results.json, screenshots, traces" --> PG
  QAAPI -- "X-Internal-Token" --> AI
  AI --> LLM
```

More diagrams (data model, execution sequence, defect state machine) are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## The demo loan application ("FinTest Lending")

| Applicant                                            | Admin                                              |
| ---------------------------------------------------- | -------------------------------------------------- |
| Register and log in                                  | Review queue with filters and live stats           |
| Apply with personal, financial and loan details      | Full application view with eligibility breakdown   |
| Live eligibility preview (rate, EMI, debt-to-income) | Approve eligible applications (schedule generated) |
| Track status with a timeline and reviewer notes      | Reject with a mandatory reason                     |
| Repayment schedule and simulated payments            | Read-only repayment view                           |

**Business rules** (deterministic; full detail in [docs/API.md](docs/API.md#business-rules)):

- Loan amount ₹10,000 – ₹10,00,000; tenure 6 – 60 months; invalid amounts are rejected.
- Every applicant field is mandatory; blank values are rejected.
- Eligibility: age 21–60, income ≥ ₹25,000, credit score ≥ 650, total EMIs ≤ 50% of income.
- Only admins can approve or reject; ineligible applications cannot be approved.
- Applicants can only see their own records (another applicant's record returns 404).
- Repeated repayment requests never create duplicate transactions (`Idempotency-Key` + row locks + unique constraints).

|                                                              |                                                             |
| ------------------------------------------------------------ | ----------------------------------------------------------- |
| ![Admin review](docs/screenshots/07-admin-review-detail.png) | ![Repayments](docs/screenshots/09-applicant-repayments.png) |

## The QA platform ("FinTest Copilot", `/qa`)

| Area                   | What it does                                                                                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**           | Live KPIs from the database (pass rate, executions, open defects, coverage), outcome trend, coverage by feature, defects by severity, recent runs and defects. Filters for date, type, status and priority.                        |
| **Test cases**         | Create, edit (optimistic versioning), approve/reject (admin), archive/restore, delete, search, group by feature, revision and execution history. Cases are **Automated** (linked to an allowlisted scenario) or **Manual only**.   |
| **Test execution**     | Run selected or all approved automated cases with Playwright; record manual results. Screenshots, traces and an HTML report are kept for every failure.                                                                            |
| **Defects**            | Create from a failed execution, lifecycle `NEW → ASSIGNED → IN_PROGRESS → FIXED → RETEST → CLOSED` (plus reopen/reject), comments, field history. A repeated failure is linked to the open defect instead of creating a duplicate. |
| **AI test generator**  | Turns a requirement into suggested test cases. Missing information is flagged, never invented. Each suggestion is reviewed and saved as a **Draft**; nothing generated is ever executed.                                           |
| **AI defect analysis** | Suggests a failure summary, possible root causes, debugging steps, severity and an action. Suggestions only, stored as history.                                                                                                    |
| **Reports**            | Summary, coverage, trends, manual vs automated, CSV and PDF export, and a PDF per execution.                                                                                                                                       |
| **Settings**           | AI status, automation registry, DB integrity checks, users and roles (admin), controlled faults (admin).                                                                                                                           |

|                                                                  |                                                                      |
| ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| ![QA overview](docs/screenshots/11-qa-overview.png)              | ![Test cases](docs/screenshots/12-qa-test-cases.png)                 |
| ![AI review](docs/screenshots/13-qa-ai-review.png)               | ![Runs](docs/screenshots/14-qa-runs.png)                             |
| ![Failed execution](docs/screenshots/15-qa-failed-execution.png) | ![Defect AI analysis](docs/screenshots/16-qa-defect-ai-analysis.png) |
| ![Reports](docs/screenshots/17-qa-reports.png)                   | ![Settings](docs/screenshots/18-qa-settings.png)                     |

More screenshots are in [`docs/screenshots/`](docs/screenshots).

### Roles

Enforced by the API; the UI only hides controls.

| Role        | Can do                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------- |
| ADMIN       | Everything, including approving/rejecting test cases, managing users and toggling controlled faults |
| QA_ENGINEER | Read drafts, write test cases, run tests, record results, manage defects, use AI                    |
| VIEWER      | Read approved cases, executions, defects and reports                                                |

### Controlled faults

To show that the suite catches regressions, an admin can switch on one of three deliberate bugs (Settings → Controlled faults). They require `ALLOW_FAULT_INJECTION=true` and are refused when `NODE_ENV=production`. Each run records which faults were active. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#controlled-bug-injection).

## Prerequisites

- Node.js 22+ and npm 10+
- PostgreSQL 16 or newer: a local install, `docker compose`, or a hosted database such as Supabase (see [Using a hosted database](#using-a-hosted-database-supabase))
- Python 3.12+ for the AI service (optional: the rest works without it)

## Run it locally

**1. Get the code and install dependencies**

```bash
git clone https://github.com/suminyol/FinTest-Copilot.git
cd FinTest-Copilot
```

```bash
npm install
```

**2. Configure the environment**

```bash
cp .env.example .env
```

Edit `.env`:

- `POSTGRES_PASSWORD`: choose a local password, and put the same one inside `DATABASE_URL` and `TEST_DATABASE_URL`.
- `JWT_SECRET`: 32+ random characters (`openssl rand -base64 48`).
- `SEED_USER_PASSWORD`: the password every demo user gets.
- `AI_SERVICE_TOKEN`: a shared secret for the API and the AI service (`openssl rand -hex 32`).
- `LLM_PROVIDER`: `groq` with a `GROQ_API_KEY`, or `mock` for a deterministic, clearly labelled offline provider.
- `AUTH_RATE_LIMIT_MAX`: raise it (for example `1000`) if you run the automation suite locally.

**3. Start PostgreSQL** (skip if you use your own server)

```bash
npm run db:up
```

Create the test database once (used only by `npm test`):

```bash
docker compose exec postgres createdb -U fintest fintest_test
```

**4. Create the tables and load demo data**

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

This creates the loan data and the QA data (QA staff accounts and 37 test cases).

**5. Start the API and the web app** (in two terminals)

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open **http://localhost:5173**. The API runs on http://localhost:4000, and the web dev server proxies `/api` to it.

**6. Start the AI service** (optional, third terminal)

```bash
cd services/ai && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

```bash
cd services/ai && set -a && . ../../.env && set +a && .venv/bin/python -m uvicorn app.main:app --port 8000
```

Without it, or with no `GROQ_API_KEY` and `LLM_PROVIDER=groq`, the AI pages show that AI is unavailable and everything else keeps working.

### Demo accounts

All accounts use the password from `SEED_USER_PASSWORD` (`.env.example` sets `Demo@Pass123`).

| Email                       | Role        | Seeded state                                                            |
| --------------------------- | ----------- | ----------------------------------------------------------------------- |
| `neha.kapoor@fintest.test`  | Admin       | —                                                                       |
| `vikram.rao@fintest.test`   | Admin       | —                                                                       |
| `asha.verma@fintest.test`   | Applicant   | LN-001001 approved, 3 of 12 instalments paid                            |
| `rohan.mehta@fintest.test`  | Applicant   | LN-001002 awaiting review (eligible)                                    |
| `kabir.singh@fintest.test`  | Applicant   | LN-001003 awaiting review (not eligible: credit score)                  |
| `priya.nair@fintest.test`   | Applicant   | LN-001004 rejected (debt-to-income)                                     |
| `arjun.das@fintest.test`    | Applicant   | LN-001005 fully repaid (closed)                                         |
| `meera.iyer@fintest.test`   | Applicant   | No applications yet                                                     |
| `sana.qureshi@fintest.test` | QA engineer | Writes, runs and triages tests; cannot approve cases or change settings |
| `rahul.bose@fintest.test`   | Viewer      | Read-only QA dashboards and reports                                     |

Admins land on the loan review queue and reach the QA platform from the **QA platform** link; QA engineers and viewers land on `/qa`.

To return to this exact state at any time:

```bash
npm run db:reset
```

## Testing

| Command                                                                                         | What it does                                                                                                   |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                      | API unit + integration tests (Vitest, against `fintest_test`) and web unit tests. It does not start Playwright |
| `npm run test:unit -w @fintest/api`                                                             | API unit tests only (no database needed)                                                                       |
| `npm run test:integration -w @fintest/api`                                                      | API integration tests                                                                                          |
| `npm run test:e2e`                                                                              | Whole Playwright suite (API + UI) against a running app, one worker unless `PW_WORKERS` is set                 |
| `npm run test:e2e:api` / `npm run test:e2e:ui`                                                  | Only the API or UI Playwright projects                                                                         |
| `npm run qa:run -- --all`                                                                       | Run every approved automated case through the platform runner and store the results (exit 1 on any failure)    |
| `npm run qa:run -- --cases TC-0001,TC-0007`                                                     | Run selected cases                                                                                             |
| `npm run test:newman`                                                                           | Postman collection via Newman against the dev environment                                                      |
| `npm run test:newman:ci`                                                                        | Same, against the test environment                                                                             |
| `cd services/ai && .venv/bin/pip install -r requirements-dev.txt && .venv/bin/python -m pytest` | AI service tests (no network; the LLM is faked)                                                                |
| `npm run typecheck` / `npm run lint` / `npm run format:check`                                   | Static checks                                                                                                  |

The integration setup rebuilds the test database schema on each run and refuses to touch any database whose name does not end in `_test`. The runner refuses to start when `NODE_ENV=production`.

Newman reads the admin password from `NEWMAN_ADMIN_PASSWORD` or `SEED_USER_PASSWORD` (the shell, or the repository `.env`); the exported collection and environments contain no credentials. If `API_PORT` is not 4000, the web dev server's `/api` proxy, the Playwright suite and `npm run test:newman` all follow it (restart `npm run dev:web` after changing it); `VITE_API_PROXY_TARGET`, `E2E_API_URL` and `NEWMAN_BASE_URL` override that. The collection is in [`postman/`](postman).

Details and the latest verified results are in [docs/API_TESTING.md](docs/API_TESTING.md).

The same collection run in the Postman app by the project owner, before and after switching on `ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE`:

| Postman, all 101 assertions passing                                                     | Postman, injected credit-score bug caught                                                                     |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| ![Postman run: 38 requests, 101 passed](docs/screenshots/19-postman-run-101-passed.png) | ![Postman run with the fault on: 2 failed on the 649 request](docs/screenshots/20-postman-fault-detected.png) |

**Measured on Windows 11 with Supabase** (205 ms per query): API 278 passed in 733 s, web 22, Playwright 30, Newman 101 assertions, AI service 20; the controlled-fault demo was completed through to a closed defect. Full figures in [docs/API_TESTING.md](docs/API_TESTING.md#measured-on-a-hosted-database-supabase-windows).

### Using a hosted database (Supabase)

The app and the tests work with a hosted PostgreSQL such as Supabase; no code change is needed.

- Use the **Session pooler** connection string (port 5432). The transaction pooler (6543) is not suitable: migrations take a session-level lock.
- Keep TLS verification on. Trust the provider's certificate authority with `NODE_EXTRA_CA_CERTS=<path to the CA file>` or `?sslmode=verify-full&sslrootcert=<path>`. Writing `sslmode=verify-full` instead of `require` also avoids the `pg-connection-string` notice about `sslmode` aliases.
- Create a **separate database whose name ends in `_test`** (for example `fintest_test`) for `TEST_DATABASE_URL`. The integration tests drop and recreate its schemas and refuse any other name.
- Run `npm run db:probe -- --test` to see the round trip to the test database. Every query pays it, so integration tests are much slower than against a local database: measured with an added 300 ms round trip, the 128 integration tests took 17 minutes instead of 16 seconds (median 4.9 s per test, slowest 35 s). On a real Supabase database at 205 ms the API suite took 733 s (see [docs/API_TESTING.md](docs/API_TESTING.md#running-against-a-hosted-database)). For frequent runs, a local PostgreSQL (for example inside WSL2) is far faster; use the hosted test database for occasional verification.
- Some networks block outgoing PostgreSQL traffic (port 5432). If connections are refused while the provider's dashboard works, try another network.

## Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pushes to `main` and `feat/**`, on pull requests, and on manual dispatch:

1. **quality**: lint, format check, typecheck, API unit tests, web tests.
2. **integration**: API integration tests against a Postgres 16 service.
3. **ai-service**: pytest.
4. **e2e** (after the three above): migrate and seed an isolated `fintest_e2e_test` database, build and start the AI service (mock provider), API and web app, run `qa:run --all` and Newman, then upload screenshots, traces, HTML/JUnit reports and logs as the `test-artifacts-<run id>` artifact. Any failed test fails the job.

Secrets: `CI_JWT_SECRET`, `CI_SEED_USER_PASSWORD` and `CI_AI_SERVICE_TOKEN`. If they are not set, the job generates random masked values, so forks still work. CI never calls a real LLM.

A manual dispatch can switch on one controlled fault to demonstrate that the pipeline fails on a regression. Verified in [run 50132842085](https://github.com/suminyol/FinTest-Copilot/actions/runs/50132842085) with `ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE`: Playwright 29 passed and 1 failed (TC-0018, `LOAN-ELIG-002`: `credit score 649 must not be eligible`), Newman 2 of 101 assertions failed, the job failed, and the artifact with the failing trace was still uploaded.

## Scripts

| Command                               | What it does                                                                                                                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev:api` / `npm run dev:web` | API (port 4000) and web app (port 5173) with hot reload                                                                                      |
| `npm run build`                       | Compile the API and build the web app                                                                                                        |
| `npm run db:migrate` / `db:rollback`  | Apply all pending migrations / roll back the last one                                                                                        |
| `npm run db:seed`                     | Load fictional demo data (idempotent; refuses when `NODE_ENV=production`)                                                                    |
| `npm run db:reset`                    | Roll back everything, migrate, seed                                                                                                          |
| `npm run db:probe` (`-- --test`)      | Read-only: database name, version, TLS, connect time and query round trip for `DATABASE_URL` (or `TEST_DATABASE_URL`). Prints no credentials |
| `npm run db:up` / `db:down`           | Start / stop the Postgres container                                                                                                          |

## Environment variables

All are documented in [`.env.example`](.env.example). The main groups:

| Group       | Variables                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| Database    | `DATABASE_URL`, `TEST_DATABASE_URL`, `POSTGRES_*`                                                                       |
| API         | `API_PORT`, `JWT_SECRET`, `JWT_TTL_MINUTES`, `BCRYPT_ROUNDS`, `CORS_ORIGINS`, `AUTH_RATE_LIMIT_MAX`, `LOG_LEVEL`        |
| Seed        | `SEED_USER_PASSWORD`                                                                                                    |
| QA platform | `ALLOW_FAULT_INJECTION`, `ARTIFACTS_DIR`, `RUNNER_TIMEOUT_MS`                                                           |
| Automation  | `E2E_BASE_URL`, `E2E_API_URL`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`, `E2E_QA_EMAIL`, `E2E_QA_PASSWORD`, `PW_WORKERS` |
| AI          | `LLM_PROVIDER`, `GROQ_API_KEY`, `GROQ_MODEL`, `AI_SERVICE_URL`, `AI_SERVICE_TOKEN`, `AI_SERVICE_TIMEOUT_MS`             |
| Newman      | `NEWMAN_ADMIN_PASSWORD`, `NEWMAN_BASE_URL`                                                                              |

## Project layout

```
apps/
  api/                      Express + TypeScript
    migrations/             SQL migrations: los-schema, qa-schema
    src/modules/los/        demo loan app: domain rules, auth, applications, admin, repayments
    src/modules/qa/         QA platform: test cases, executions, runs (runner + CLI), defects,
                            ai (client for the AI service), reports, registry, admin, permissions, faults
    test/unit/, test/integration/
  web/                      React + TypeScript + Tailwind (Vite)
    src/pages/              loan app pages, and pages/qa/ for the QA platform
services/ai/                FastAPI + LangChain AI service and its pytest suite
tests/automation/           Playwright suite (tests/api, tests/ui) tagged with registry keys
postman/                    Collection, environments, generator and Newman runner
.github/workflows/ci.yml    CI pipeline
docs/                       documentation and screenshots
```

## Known limitations

- **Live Groq was verified by hand, not in CI.** Test generation (`openai/gpt-oss-120b`) and defect analysis ran successfully against Groq on the project owner's machine. CI and the automated tests use the `mock` provider or a fake LLM, so a Groq-side change (for example a retired model) is only noticed when someone uses the AI pages. See [docs/AI_MODULE.md](docs/AI_MODULE.md#limitations).
- The mock provider produces simple, rule-shaped suggestions and analyses. The UI labels them as mock output.
- Playwright runs Chromium only. Each worker runs its own browser, and the default is one worker; on a laptop that also runs the dev servers, more workers can exhaust memory.
- Integration tests against a distant hosted database are slow (seconds per test), because each test makes many sequential queries. They pass, but a local test database is recommended for routine runs.
- In the Playwright HTML report opened from the QA platform, **View Trace** does not open: the trace viewer needs a service worker, which browsers disable in the sandbox the report runs in for security. Download the trace from the execution page and run `npx playwright show-trace <file>`.
- The runner executes one automated run at a time; starting another while one is active is refused (`409 RUN_IN_PROGRESS`).

- GitGuardian flagged the documented demo password `Demo@Pass123` in `.env.example` on the pull request. It is a placeholder for fictional seed users, not a real credential.
