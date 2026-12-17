# FinTest Copilot (AutoTest)

An AI-assisted testing platform for a **simulated** Loan Origination System (LOS).
It combines a demo loan app (the system under test), a QA dashboard, Playwright automation and
two AI helpers: a test case generator and a defect analyzer.

> All data is fictional. There are no real banking, credit bureau or payment integrations.
> Test statuses come only from Playwright's own results; the AI never decides PASS/FAIL.

- [Implementation plan and roadmap](docs/IMPLEMENTATION_PLAN.md)
- [API documentation](docs/API.md)

## Status

| Phase | Scope                                                              | State   |
| ----- | ------------------------------------------------------------------ | ------- |
| 1     | Monorepo scaffolding, tooling, Express skeleton                    | Done    |
| 2–4   | **Demo loan application**: database, REST API, React UI, seed data | Done    |
| 5+    | Automation suite, QA platform, AI modules, reporting, CI           | Planned |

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

More screenshots are in [`docs/screenshots/`](docs/screenshots).

## Prerequisites

- Node.js 22+ and npm 10+
- PostgreSQL 16, either a local install or `docker compose`

## Run it locally

**1. Install dependencies**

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

**5. Start the API and the web app** (in two terminals)

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Open **http://localhost:5173**. The API runs on http://localhost:4000, and the web dev server proxies `/api` to it.

### Demo accounts

All accounts use the password from `SEED_USER_PASSWORD` (`.env.example` sets `Demo@Pass123`).

| Email                      | Role      | Seeded state                                           |
| -------------------------- | --------- | ------------------------------------------------------ |
| `neha.kapoor@fintest.test` | Admin     | —                                                      |
| `vikram.rao@fintest.test`  | Admin     | —                                                      |
| `asha.verma@fintest.test`  | Applicant | LN-001001 approved, 3 of 12 instalments paid           |
| `rohan.mehta@fintest.test` | Applicant | LN-001002 awaiting review (eligible)                   |
| `kabir.singh@fintest.test` | Applicant | LN-001003 awaiting review (not eligible: credit score) |
| `priya.nair@fintest.test`  | Applicant | LN-001004 rejected (debt-to-income)                    |
| `arjun.das@fintest.test`   | Applicant | LN-001005 fully repaid (closed)                        |
| `meera.iyer@fintest.test`  | Applicant | No applications yet                                    |

To return to this exact state at any time:

```bash
npm run db:reset
```

## Testing

```bash
npm test
```

This runs every workspace:

- **API unit tests**: eligibility boundaries, EMI and schedule maths, date edge cases, input validation.
- **API integration tests**: real HTTP calls against the real `fintest_test` database, covering auth, RBAC, record ownership, validation, approval and rejection, concurrent approvals, and duplicate-safe repayments (including 5 concurrent identical requests).
- **Web unit tests**: the form schema and formatters.

The integration setup rebuilds the test database schema on each run and refuses to touch any database whose name does not end in `_test`.

| Command                                                       | What it does                             |
| ------------------------------------------------------------- | ---------------------------------------- |
| `npm test`                                                    | All tests                                |
| `npm run test:unit -w @fintest/api`                           | API unit tests only (no database needed) |
| `npm run test:integration -w @fintest/api`                    | API integration tests                    |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Static checks                            |

## Scripts

| Command                               | What it does                                                              |
| ------------------------------------- | ------------------------------------------------------------------------- |
| `npm run dev:api` / `npm run dev:web` | API (port 4000) and web app (port 5173) with hot reload                   |
| `npm run build`                       | Compile the API and build the web app                                     |
| `npm run db:migrate` / `db:rollback`  | Apply all pending migrations / roll back the last one                     |
| `npm run db:seed`                     | Load fictional demo data (idempotent; refuses when `NODE_ENV=production`) |
| `npm run db:reset`                    | Roll back everything, migrate, seed                                       |
| `npm run db:up` / `db:down`           | Start / stop the Postgres container                                       |

## Project layout

```
apps/
  api/                      Express + TypeScript
    migrations/             SQL migrations (node-pg-migrate)
    src/config/             environment validation (fails fast)
    src/db/                 pool, transactions, migration runner, seed
    src/middleware/         request context, auth/RBAC, error handling
    src/modules/los/
      domain/               pure business rules: eligibility, EMI, schedule, dates
      auth/                 register, login, JWT, users
      applications/         validation schemas, repository, service
      admin/                approve / reject / stats
      repayments/           schedule view, idempotent simulated payments
      los.routes.ts         REST routes
    test/unit/              unit tests
    test/integration/       HTTP + database tests
  web/                      React + TypeScript + Tailwind (Vite)
    src/lib/                API client, auth context, types, form schema
    src/components/         UI kit, layout, eligibility, timeline, repayments
    src/pages/              auth, applicant and admin pages
docs/                       plan, API reference, screenshots
```
