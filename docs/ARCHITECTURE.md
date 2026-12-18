# Architecture

FinTest Copilot has two parts: a **system under test**, the FinTest Lending demo loan app, and a **QA platform** that manages, runs and reports tests against it. Both run from one npm-workspace monorepo. A separate Python service provides the AI features.

```mermaid
flowchart LR
  subgraph Browser
    LOS[Loan app pages<br/>applicant / admin]
    QA[QA platform pages<br/>/qa]
  end
  subgraph Node["Express API (apps/api, :4000)"]
    LOSAPI[/api/los<br/>auth, applications,<br/>admin, repayments/]
    QAAPI[/api/qa<br/>test cases, executions,<br/>defects, reports, admin/]
    RUNNER[Runner service]
    ART[/api/artifacts<br/>signed URLs/]
  end
  PG[(PostgreSQL 16<br/>schemas los + qa)]
  PW[Playwright<br/>tests/automation]
  AI["AI service (services/ai, :8000)<br/>FastAPI + LangChain"]
  LLM[(Groq LLM<br/>or mock provider)]

  LOS -- "/api via Vite proxy" --> LOSAPI
  QA --> QAAPI
  QA -- "img / report links" --> ART
  LOSAPI --> PG
  QAAPI --> PG
  QAAPI -- "start run" --> RUNNER
  RUNNER -- "spawn, no shell,<br/>--grep @KEYS" --> PW
  PW -- "HTTP + browser" --> LOSAPI
  PW -- "browser" --> LOS
  RUNNER -- "results.json,<br/>screenshots, traces" --> ART
  QAAPI -- "X-Internal-Token" --> AI
  AI --> LLM
```

## Components

| Component  | Location                       | Responsibility                                                                                                                                                              |
| ---------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app    | `apps/web`                     | React 19 + Vite + Tailwind 4 + TanStack Query. Loan app pages for applicants and admins; the QA platform under `/qa` for ADMIN, QA_ENGINEER and VIEWER.                     |
| API        | `apps/api`                     | Express 5 + TypeScript. `/api/los` is the loan system; `/api/qa` is the QA platform; `/api/artifacts` serves run artifacts through signed, expiring URLs.                   |
| Database   | `apps/api/migrations`          | PostgreSQL 16, SQL migrations (node-pg-migrate). Schema `los` holds loan data; schema `qa` holds QA data.                                                                   |
| Automation | `tests/automation`             | Playwright TypeScript framework: page objects, fixtures, data factories, API client; `api` and `ui` projects.                                                               |
| Runner     | `apps/api/src/modules/qa/runs` | Turns approved test cases into a Playwright run, then stores the real results, logs and artifacts. Usable from the UI (`POST /api/qa/runs`) and the CLI (`npm run qa:run`). |
| AI service | `services/ai`                  | FastAPI + LangChain + Groq. Generates test case suggestions and defect analyses as strictly validated JSON. Can run a deterministic mock provider.                          |
| Postman    | `postman/`                     | Collection, dev and test environments, and a Newman runner.                                                                                                                 |
| CI         | `.github/workflows/ci.yml`     | Lint, unit, integration, AI and end-to-end jobs.                                                                                                                            |

## Data model (schema `qa`)

```mermaid
erDiagram
  automation_scenarios ||--o{ test_cases : "scenario_key"
  ai_generations ||--o{ test_cases : "generation_id"
  test_cases ||--o{ test_case_revisions : versions
  test_runs ||--o{ test_executions : contains
  test_cases ||--o{ test_executions : executed_as
  test_executions ||--o{ execution_logs : logs
  test_cases ||--o{ defects : "defects"
  defects ||--o{ defect_executions : "linked failures"
  test_executions ||--o{ defect_executions : ""
  defects ||--o{ defect_history : history
  defects ||--o{ ai_defect_analyses : "AI suggestions"
```

Integrity is enforced in the database, not only in code:

| Rule                                                      | Enforcement                                                                                                                               |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Only one automated run at a time                          | Partial unique index `test_runs_single_active_uq`                                                                                         |
| A run executes each test case once                        | Unique `(run_id, test_case_id)`                                                                                                           |
| One open manual execution per test case                   | Partial unique index `test_executions_manual_active_uq`                                                                                   |
| A finished execution has a finish time and a final status | Check constraint `executions_final_chk`                                                                                                   |
| No duplicate active defect for the same test case         | Partial unique index `defects_one_active_per_case_uq`. A repeated failure is linked through `defect_executions`, which keeps the history. |
| Roles                                                     | `los.users_role_chk`: APPLICANT, ADMIN, QA_ENGINEER, VIEWER                                                                               |

Human-readable codes (`TC-0001`, `RUN-0001`, `EXE-00001`, `DEF-0001`) come from sequences owned by their tables.

## Test execution flow

```mermaid
sequenceDiagram
  actor QA as QA engineer
  participant API as /api/qa
  participant R as Runner
  participant PW as Playwright
  participant DB as PostgreSQL
  QA->>API: POST /runs {testCaseIds}
  API->>DB: approved cases with an allowlisted scenario?
  API->>DB: insert run + PENDING executions (manual-only cases reported back)
  API-->>QA: 202 {runId, queued, manualOnly}
  API->>R: start in background
  R->>DB: run RUNNING
  R->>PW: node playwright test --grep "@(KEY1|KEY2)(?![\w-])" (no shell, allowlisted env)
  PW-->>R: results.json, HTML report, screenshots, traces
  R->>DB: each execution PASSED / FAILED / SKIPPED from Playwright's own status
  R->>DB: missing result → BLOCKED; run COMPLETED or ERROR
  QA->>API: GET /runs/:id (polled)
```

Guarantees:

- **No fabricated results.** A status is written only from Playwright's JSON report. A case the report does not mention becomes `BLOCKED` with an explanation. Nothing is ever marked `PASSED` without a passing Playwright result.
- **Only allowlisted code runs.** The `--grep` pattern is built only from keys in the static registry (`registry/scenarios.ts`). Any other key is refused. User and AI text never reaches a command line, and the process is spawned without a shell.
- **The child process gets no secrets it does not need.** Its environment is an allowlist: `PATH`, locale, `PLAYWRIGHT_BROWSERS_PATH`, `CI` and `E2E_*`. `DATABASE_URL`, `JWT_SECRET` and AI keys are not passed.
- **Artifacts are served safely.** URLs are signed with HMAC and expire after one hour. Paths are confined to the run directory. HTML is served with a sandboxing CSP (no `allow-same-origin`), so the Playwright report runs in an isolated origin and cannot read the app's session token. Because Web Storage throws in that origin, the report is served with a small in-memory storage shim, and artifact responses allow cross-origin reads (they carry no credentials; the signed URL is the only key). Traces are downloads: the report's "View Trace" needs a service worker, which browsers disable in sandboxed pages, so open a trace with `npx playwright show-trace <file>`.
- **Interrupted runs are recovered.** At API start, `recoverStaleRuns` marks runs left `RUNNING` by a crash as `ERROR` and their pending executions as `BLOCKED`.

Manual executions follow a separate path: `POST /executions/manual` creates a `RUNNING` execution, and the tester records the outcome once with `POST /executions/:id/result`.

## Defect lifecycle

```mermaid
stateDiagram-v2
  [*] --> New
  New --> Assigned
  New --> Open
  New --> Closed: note required
  Assigned --> Open
  Assigned --> InProgress
  Open --> Assigned
  Open --> InProgress
  Open --> Closed: note required
  InProgress --> Fixed
  Fixed --> Retest
  Retest --> Closed
  Retest --> Reopened: note required
  Closed --> Reopened: note required
  Reopened --> Assigned
  Reopened --> InProgress
```

Transitions are validated by the API (`DEFECT_TRANSITIONS`). Every change is written to `defect_history`. Moving to Assigned requires an active ADMIN or QA_ENGINEER assignee. AI analysis is stored in `ai_defect_analyses` and never touches the defect.

## Role-based access control

Every rule is enforced by the API (`apps/api/src/modules/qa/permissions.ts`). The web app only hides controls.

| Permission                                      | ADMIN | QA_ENGINEER | VIEWER |
| ----------------------------------------------- | :---: | :---------: | :----: |
| `qa:read` (approved cases, executions, defects) |   ✓   |      ✓      |   ✓    |
| `reports:read` (summary, CSV, PDF)              |   ✓   |      ✓      |   ✓    |
| `testcases:read-drafts`, `testcases:write`      |   ✓   |      ✓      |        |
| `executions:run`, `defects:write`, `ai:use`     |   ✓   |      ✓      |        |
| `testcases:review` (approve, reject, delete)    |   ✓   |             |        |
| `settings:manage` (fault flags), `users:manage` |   ✓   |             |        |

Applicants have no QA permission (`/api/qa/*` returns 403). Staff users cannot use applicant-only loan endpoints.

## Controlled bug injection

`apps/api/src/modules/qa/faults.ts` defines three flags. Each one deliberately breaks one loan rule so that a specific automated test can be seen to catch it:

| Flag                                  | Broken behaviour                                   | Detected by               |
| ------------------------------------- | -------------------------------------------------- | ------------------------- |
| `ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE` | A credit score of 649 passes the 650 minimum       | LOAN-ELIG-002, Newman     |
| `MISSING_OWNERSHIP_CHECK`             | Applicants can read other applicants' applications | RBAC-API-003, RBAC-UI-001 |
| `REPAYMENT_IDEMPOTENCY_DISABLED`      | A repeated repayment request is not replayed       | REPAY-API-001, Newman     |

Flags require `ALLOW_FAULT_INJECTION=true`, which the API refuses to accept when `NODE_ENV=production`. Only ADMIN can toggle them. Each run records which flags were active, so a failure can always be traced back to an injected bug.

## QA platform API (summary)

All endpoints are under `/api/qa`, require a bearer token and use the same envelope as the loan API (`{data}` or `{error:{code,message,details?,requestId}}`).

| Area            | Endpoints                                                                                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session         | `GET /me`, `GET /meta`, `GET /scenarios`                                                                                                                                                      |
| Test cases      | `GET/POST /test-cases`, `GET /test-cases/features`, `GET/PATCH/DELETE /test-cases/:id`, `POST /test-cases/:id/approve\|reject\|archive\|restore`, `GET /test-cases/:id/revisions\|executions` |
| Runs            | `GET/POST /runs`, `GET /runs/:id`                                                                                                                                                             |
| Executions      | `GET /executions`, `POST /executions/manual`, `GET /executions/:id`, `POST /executions/:id/result`, `GET /executions/:id/report[.pdf]`                                                        |
| Defects         | `GET/POST /defects`, `GET/PATCH /defects/:id`, `POST /defects/:id/transition\|assign\|executions\|comments`, `GET /assignees`                                                                 |
| AI              | `GET /ai/status`, `POST /ai/generate`, `GET /ai/generations[/:id]`, `POST /defects/:id/analyze`, `GET /defects/:id/analyses`                                                                  |
| Reports         | `GET /reports/summary`, `GET /reports/executions.csv`, `GET /reports/summary.pdf`                                                                                                             |
| Data validation | `GET /db-integrity` (12 read-only SQL checks)                                                                                                                                                 |
| Administration  | `GET/POST /users`, `PATCH /users/:id`, `GET/PUT /settings/faults`                                                                                                                             |

The loan API is documented in [API.md](API.md).

## Configuration

All configuration comes from environment variables. The API validates them at start-up (`apps/api/src/config/env.ts`), and the AI service reads them through `services/ai/app/config.py`. See `.env.example` for the full list with comments. No credential is hard-coded. Seeded users get `SEED_USER_PASSWORD`, and the seed refuses to run in production.
