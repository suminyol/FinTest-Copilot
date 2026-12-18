# FinTest Copilot — Implementation Plan

> Status: **Phases 1–4 complete** (scaffolding + demo loan application). Phases 5–13 planned.
> Date: 2026-12-17

---

## 0. Inspection findings

| Item              | Finding                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Working directory | `/home/user` was **empty**: no existing code, no git repo. This is a greenfield build.                                                                                               |
| Node.js / npm     | v22.23 / 10.9                                                                                                                                                                        |
| Python            | 3.13                                                                                                                                                                                 |
| PostgreSQL        | Server 16 installed locally (cluster `16/main`, currently stopped) + `psql` client                                                                                                   |
| Docker            | Available (we will also ship a `docker-compose.yml` for Postgres so the project runs elsewhere)                                                                                      |
| Browser           | Chromium + Playwright preinstalled in this environment                                                                                                                               |
| Groq API key      | **Not present.** The AI service will refuse with a clear `503 LLM_NOT_CONFIGURED` rather than return fake output. Automated tests of the AI service use a clearly-labelled stub LLM. |

---

## 1. Architecture

```
                 ┌──────────────────────────────────────────────────────┐
                 │                 apps/web  (React + TS + Tailwind)     │
                 │  /loan/*  Demo Loan App (system under test, "SUT")    │
                 │  /qa/*    QA Dashboard, AI Generator, Defects, Reports│
                 └───────────────┬──────────────────────────────────────┘
                                 │ REST (JWT)
                 ┌───────────────▼──────────────────────────────────────┐
                 │                 apps/api  (Node + Express + TS)       │
                 │  /api/los/*  Loan Origination (SUT)                   │
                 │  /api/qa/*   Test mgmt, runner, defects, reports      │
                 │  Runner ──execFile──► npx playwright test --grep @KEY │
                 └──────┬───────────────────────────┬───────────────────┘
                        │ SQL                        │ HTTP (internal token)
          ┌─────────────▼──────────┐   ┌─────────────▼───────────────────┐
          │ PostgreSQL             │   │ services/ai (FastAPI+LangChain) │
          │  schema los.*  (SUT)   │   │  /generate-test-cases           │
          │  schema qa.*   (QA)    │   │  /analyze-defect                │
          └────────────────────────┘   │  ChatGroq + Pydantic schemas    │
                                       └─────────────────────────────────┘
          tests/automation  (Playwright UI + API specs = allowlisted scenarios)
          tests/postman     (Postman collection + Newman)
```

### Key design decisions

1. **One Express API, two bounded contexts.** `los` (the simulated loan system being tested) and `qa` (the testing platform) live in separate route namespaces _and_ separate Postgres schemas. This keeps the "app under test" honest: the QA side never reaches into the loan tables to decide outcomes — it only observes test runner output.
2. **TypeScript on the backend too** (Express + `tsx`/`tsc`). TypeScript is pinned to `~6.0` because `typescript-eslint` does not support TypeScript 7 yet. Shared types and Zod schemas for request validation. (Say the word if you want plain JavaScript instead.)
3. **Allowlisted automation, never LLM-generated code.**
   - Every executable scenario is a hand-written Playwright test tagged with a stable key, e.g. `@LOS-ELIG-003`.
   - `qa.automation_scenarios` is the catalog of those keys (synced from the spec files by a script, not typed in by hand).
   - An AI-generated test case can only be _linked_ to an existing key (the AI may _suggest_ one, constrained to an enum of known keys; a human confirms).
   - The runner validates the key against the catalog and the regex `^[A-Z]+-[A-Z]+-\d{3}$`, then calls `execFile('npx', ['playwright','test','--grep', '@KEY', '--reporter=json'])` — no shell, no string interpolation.
4. **Status comes only from Playwright.** `PASS / FAIL / SKIPPED` are parsed from Playwright's JSON reporter (`expected`→PASS, `unexpected`/`timedOut`→FAIL, `skipped`→SKIPPED). A test case that has no linked scenario shows `NOT_AUTOMATED` and is never counted as passed or skipped. The AI services have no write path to `qa.test_results`.
5. **Honest failures via opt-in fault injection.** To demonstrate real failures and defect analysis, the loan API supports `FAULT_INJECTION` flags (e.g. `ELIGIBILITY_OFF_BY_ONE`, `MISSING_ROLE_CHECK`), **off by default**. When enabled, tests really fail against really-wrong behaviour; nothing is faked. Each run records which flags were active.
6. **Deterministic eligibility engine.** Pure, unit-tested function; no randomness, no AI.

---

## 2. Repository layout (target)

```
fintest-copilot/
├── apps/
│   ├── api/                      # Express + TS
│   │   ├── src/
│   │   │   ├── config/           # env loading + validation (zod)
│   │   │   ├── db/               # pg pool, query helpers, transactions
│   │   │   ├── middleware/       # auth, rbac, validate, error handler, rate limit
│   │   │   ├── modules/
│   │   │   │   ├── los/          # auth, applications, eligibility, repayments, admin
│   │   │   │   └── qa/           # testcases, scenarios, runs, results, defects, reports, ai-proxy
│   │   │   ├── runner/           # allowlisted Playwright runner + result parser
│   │   │   └── app.ts / server.ts
│   │   ├── migrations/           # SQL migrations (node-pg-migrate)
│   │   ├── seeds/                # fictional seed data
│   │   └── test/                 # vitest unit + supertest integration
│   └── web/                      # Vite + React + TS + Tailwind + React Router + TanStack Query
├── services/
│   └── ai/                       # FastAPI + LangChain + langchain-groq + pydantic, pytest
├── tests/
│   ├── automation/               # Playwright: ui/*.spec.ts, api/*.spec.ts, fixtures, playwright.config.ts
│   └── postman/                  # collection + environment, run with Newman
├── artifacts/                    # run outputs (screenshots, traces, logs) — gitignored
├── .github/workflows/ci.yml
├── docker-compose.yml            # postgres (+ optional services)
├── .env.example                  # every variable documented, no real secrets
└── README.md
```

---

## 3. Data model (PostgreSQL)

### Schema `los` (system under test)

| Table                        | Key columns                                                                                                                                                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                      | id (uuid), email (unique, citext), password_hash (bcrypt), full_name, role (`APPLICANT`/`ADMIN`), created_at                                                                                                                                                      |
| `applicant_profiles`         | user_id FK, date_of_birth, phone, employment_type, monthly_income, existing_monthly_emi, credit_score (fictional, simulated), address fields                                                                                                                      |
| `loan_applications`          | id, applicant_id, product (`PERSONAL`/`HOME`/`AUTO`), amount, tenure_months, interest_rate, purpose, status (`DRAFT`,`SUBMITTED`,`UNDER_REVIEW`,`APPROVED`,`REJECTED`,`DISBURSED`,`CLOSED`), eligibility_result (jsonb), decision_reason, reviewed_by, timestamps |
| `application_status_history` | application_id, from_status, to_status, changed_by, note, at                                                                                                                                                                                                      |
| `repayment_schedules`        | application_id, installment_no, due_date, principal, interest, emi_amount, status (`DUE`,`PAID`,`OVERDUE`)                                                                                                                                                        |
| `repayments`                 | id, schedule_id, amount, paid_at, reference (fictional, simulated — no payment gateway)                                                                                                                                                                           |

Status transitions enforced by a state machine in code + a CHECK constraint on allowed status values.

### Schema `qa` (testing platform)

| Table                  | Key columns                                                                                                                                                                                                                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requirements`         | id, title, user_story, acceptance_criteria, created_by                                                                                                                                                                                                                                                                 |
| `test_cases`           | id, code (`TC-0001`), title, objective, preconditions, steps (jsonb), test_data (jsonb), expected_result, priority (`P1`–`P4`), test_type (`POSITIVE`,`NEGATIVE`,`BOUNDARY`,`SECURITY`), source (`MANUAL`/`AI`), review_status (`DRAFT`,`APPROVED`,`REJECTED`), requirement_id, scenario_key (nullable FK), timestamps |
| `automation_scenarios` | key (PK, e.g. `LOS-ELIG-003`), title, layer (`UI`/`API`), spec_file, description                                                                                                                                                                                                                                       |
| `test_runs`            | id, triggered_by, trigger (`MANUAL`/`CI`), status (`QUEUED`,`RUNNING`,`COMPLETED`,`ERROR`), fault_flags (jsonb), started_at, finished_at, totals (computed)                                                                                                                                                            |
| `test_results`         | id, run_id, scenario_key, test_case_id, status (`PASS`,`FAIL`,`SKIPPED`), duration_ms, error_message, error_stack, stdout/stderr log path, screenshot paths, trace path, retry                                                                                                                                         |
| `defects`              | id, code (`DEF-0001`), title, test_result_id, severity (`CRITICAL`..`LOW`), priority, status (`OPEN`,`IN_PROGRESS`,`RESOLVED`,`CLOSED`,`WONT_FIX`), steps_to_reproduce, expected, actual, suspected_root_cause, debugging_steps (jsonb), ai_assisted (bool), created_by                                                |
| `ai_generations`       | id, kind (`TEST_CASES`/`DEFECT_ANALYSIS`), input (jsonb), output (jsonb), model, latency_ms, created_by — audit trail of every LLM call                                                                                                                                                                                |

Migrations: `node-pg-migrate` with plain SQL up/down. Seeds: idempotent scripts with clearly fictional people (e.g. "Asha Verma", `asha.verma@example.test`) and the reserved `.test` TLD.

---

## 4. Loan business rules (deterministic, fictional)

Updated to the rules specified for the demo loan app. Full detail: [API.md](API.md#business-rules).

| Rule                             | Value                                                                      |
| -------------------------------- | -------------------------------------------------------------------------- |
| Loan amount                      | INR 10,000 – 1,000,000 (whole rupees) — out of range is a validation error |
| Tenure                           | 6 – 60 months — out of range is a validation error                         |
| Mandatory fields                 | All applicant personal and financial fields; blank text rejected           |
| Applicant age at application     | 21–60 inclusive (eligibility rule)                                         |
| Minimum monthly income           | 25,000 (eligibility rule)                                                  |
| Minimum (simulated) credit score | 650, range 300–900 (eligibility rule)                                      |
| Max debt-to-income incl. new EMI | 50% (eligibility rule)                                                     |
| Interest rate                    | By credit score band: 10.5% / 11.5% / 13% / 14.5% / 18%                    |
| EMI                              | Reducing-balance formula, integer paise, final instalment absorbs rounding |
| Pending applications             | At most 1 `SUBMITTED` per applicant                                        |
| Approvals                        | Admin only; `NOT_ELIGIBLE` cannot be approved                              |
| Repayments                       | Owner only, in order, full instalment, idempotent via `Idempotency-Key`    |

These boundaries are exactly what the boundary tests target.

-------------------------------- | ----------------------------------------------------- |
| Applicant age at application | 21–60 inclusive |
| Minimum monthly income | 25,000 |
| Minimum (simulated) credit score | 650 (range 300–900) |
| Max debt-to-income incl. new EMI | 50% |
| Loan amount | 50,000 – 5,000,000 (per-product caps) |
| Tenure | 6 – 84 months |
| EMI | standard reducing-balance formula, rounded to 2 dp |
| Applicant may have at most | 1 application in `SUBMITTED`/`UNDER_REVIEW` at a time |

These boundaries are exactly what the boundary tests target.

---

## 5. Phased delivery (one phase per response, tested before moving on)

Each phase ends with: **files created · commands to run · how to test · what was actually verified (real output).**

### Phase 1 — Scaffolding & tooling

- npm workspaces monorepo, root `package.json`, TS configs, ESLint + Prettier, `.editorconfig`, `.gitignore`.
- `docker-compose.yml` (Postgres 16), `.env.example`, config loader that fails fast on missing/invalid env.
- Express skeleton with `/health`, central error handler, request-id logging (pino), helmet, CORS.
- **Verify:** `npm run lint`, `npm run typecheck`, health-check integration test.

> **Phases 2–4 were delivered together** as the demo loan application. Deviations from the original outline: the `qa` schema moves to Phase 6 (it is not needed until then); application data is snapshotted on `loan_applications` instead of a separate `applicant_profiles` table; status set is `SUBMITTED/APPROVED/REJECTED/CLOSED`; fault injection moves to Phase 5 with the automation suite.

### Phase 2 — Database: migrations & seed data

- Migrations for `los` and `qa` schemas, constraints, indexes; down migrations.
- Seed: 1 admin, ~8 applicants covering eligible / ineligible / boundary profiles, ~12 applications across all statuses, repayment schedules.
- **Verify:** migrate up → down → up on a clean DB; seed twice (idempotency); row-count assertions.

### Phase 3 — Loan API (system under test)

- Auth: register, login (bcrypt + JWT access token), `/me`; password policy; login rate limiting.
- RBAC middleware (`APPLICANT`, `ADMIN`); ownership checks (applicants see only their own data).
- Applications: create draft, update, submit (runs eligibility), list/get; admin review/approve/reject with reason; status history.
- Eligibility engine (pure function) + EMI calculator + schedule generator.
- Repayments: view schedule, record simulated payment, outstanding balance.
- Zod validation on every input; consistent error envelope `{ error: { code, message, details } }`.
- `FAULT_INJECTION` hooks (off by default).
- **Verify:** Vitest unit tests for eligibility/EMI (boundaries), Supertest integration tests against a test DB.

### Phase 4 — Loan App UI

- Vite + React + TS + Tailwind; React Router; TanStack Query; React Hook Form + Zod.
- Pages: Login, Register, Applicant dashboard, New application wizard, Application detail + status timeline, Repayment schedule, Admin queue + review page.
- Stable `data-testid` attributes for automation.
- **Verify:** build passes; component tests for forms; manual walkthrough with screenshots.

### Phase 5 — Automation suite (allowlisted scenarios)

- `tests/automation` Playwright project: `api/` specs using `APIRequestContext`, `ui/` specs using page objects.
- ~25–35 scenarios tagged `@LOS-<AREA>-NNN` (AUTH, APP, ELIG, RBAC, REPAY, SEC), covering positive/negative/boundary/security.
- Deterministic test data via per-test API setup and DB reset fixtures; `test.skip()` only on explicit, logged preconditions.
- Screenshots on failure, traces retained on failure, JSON reporter.
- `scripts/sync-scenarios` extracts tags → `qa.automation_scenarios`.
- Postman collection + environment covering the same API, runnable with Newman.
- **Verify:** full suite green with faults off; with one fault flag on, the targeted tests fail for the right reason.

### Phase 6 — QA platform API & runner

- CRUD: requirements, test cases (with review workflow), scenarios (read-only catalog).
- Runner: queue a run for selected scenario keys / test cases / all; single concurrent run; child process with timeout; parse JSON report; persist results + artifact paths; serve artifacts through an authenticated, path-traversal-safe endpoint.
- Execution history, per-test history (flakiness view = history only, no invented metrics).
- Defects CRUD, linked to failed results.
- **Verify:** integration tests including a real run of a small scenario subset; assert stored statuses equal Playwright's.

### Phase 7 — QA Dashboard UI

- Overview: totals, pass/fail/skipped, not-automated count, last runs (all computed from DB; empty states when there is no data).
- Test case management (table, filters, edit, review/approve), Run launcher with live status (polling), Run detail (logs, screenshots), Defect board.
- **Verify:** Playwright smoke specs for the QA UI itself.

### Phase 8 — AI service: Test Case Generator

- FastAPI app, Pydantic request/response models, LangChain `ChatGroq` with `with_structured_output`; prompt templates versioned in files.
- Input: requirement / user story / acceptance criteria + list of known scenario keys. Output: list of test cases (title, objective, preconditions, steps, test_data, expected_result, priority, test_type, `suggested_scenario_key` constrained to the supplied enum or null).
- Guardrails: input size limits, prompt-injection-resistant system prompt, schema validation + one repair retry, timeouts, internal service token between API and AI service.
- No key ⇒ `503 LLM_NOT_CONFIGURED`.
- **Verify:** pytest with a stub LLM (schema, validation, error paths); one live call when you provide `GROQ_API_KEY`.

### Phase 9 — AI generator in the platform

- Express proxy `/api/qa/ai/generate` → stores to `ai_generations`, creates test cases as `DRAFT` / `source=AI`.
- Review UI: side-by-side edit, approve / reject / bulk, confirm or change scenario link. Only `APPROVED` + linked cases are executable.
- **Verify:** integration test with AI service stubbed; UI spec for the review flow.

### Phase 10 — AI Defect Analyzer

- Input assembled server-side from a real failed `test_result` (error, stack excerpt, log tail, expected vs actual, scenario description). Secrets/tokens redacted before sending.
- Output: suspected root causes (ranked, each with rationale), suggested severity, debugging steps, draft defect report. **Response schema has no status field;** the analyzer endpoint can only be called for results already `FAIL` and cannot modify results.
- Human reviews → "Create defect" (`ai_assisted=true`).
- **Verify:** pytest + integration tests; a test proving the result row is unchanged after analysis.

### Phase 11 — Reporting

- Run report & period report: stats, pass rate, failures with errors, defects by severity/status, not-automated cases.
- Charts on dashboard (Recharts). Downloads: HTML/PDF report (server-rendered, PDF via Playwright `page.pdf`), CSV/JSON export.
- Every number traceable to rows in `test_results`/`defects`; report footer states run IDs, timestamps, fault flags.
- **Verify:** snapshot test of report data against a known seeded run.

### Phase 12 — CI/CD (GitHub Actions)

- Jobs: lint+typecheck → API unit/integration (Postgres service container) → AI service pytest (stub LLM) → web build → Playwright E2E (start API+web, migrate, seed) → Newman.
- Upload Playwright HTML report, screenshots, traces as artifacts; cache npm/pip/browsers. `GROQ_API_KEY` only as an optional repo secret; live-LLM job skipped (and reported as skipped) when absent.
- **Verify:** push to a branch and see the workflow pass (requires a GitHub remote — I'll ask before pushing anywhere).

### Phase 13 — Hardening & docs

- Security pass (auth, IDOR, injection, headers, rate limits, artifact path traversal), README with architecture diagram, setup, screenshots, test strategy doc, known limitations.

---

## 6. Cross-cutting rules (applied in every phase)

- **Secrets:** only via env vars; `.env` gitignored; `.env.example` with placeholders; config validated at startup.
- **No real finance integrations:** no payment gateways, credit bureaus or KYC providers; credit score and payments are simulated fields.
- **No fabricated results:** stats, reports and badges are computed from stored rows only; empty states when empty. Phase summaries report only commands actually run and their real output.
- **LLM boundaries:** LLM output is data (JSON validated by Pydantic/Zod), never code, never test status.
- **Testing before proceeding:** each phase is closed only when its verification commands pass.

---

## 7. Open choices (defaults in bold — tell me if you want otherwise)

1. Backend language: **TypeScript** vs plain JavaScript.
2. Groq model: **`llama-3.3-70b-versatile`** (configurable via `GROQ_MODEL`).
3. Auth tokens: **decided — bearer JWT (2h) kept in sessionStorage**, no cookies (so no CSRF surface). A refresh-token flow was judged unnecessary for a demo system.
4. Location: **repository `suminyol/AutoTest`** (since renamed to `suminyol/FinTest-Copilot`), work on feature branches; nothing pushed unless you ask.
