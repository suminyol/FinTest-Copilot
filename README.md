# FinTest Copilot (AutoTest)

An AI-assisted testing platform for a **simulated** Loan Origination Management System (LOS).
It combines a demo loan app (the system under test), a QA dashboard, Playwright automation and
two AI helpers: a test case generator and a defect analyzer.

> All data is fictional. There are no real banking, credit bureau or payment integrations.
> Test statuses come only from Playwright's own results; the AI never decides PASS/FAIL.

See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) for the architecture and the
phased roadmap.

## Status

| Phase | Scope                                                             | State   |
| ----- | ----------------------------------------------------------------- | ------- |
| 1     | Monorepo scaffolding, tooling, Express skeleton                   | Done    |
| 2–13  | Database, loan API/UI, automation, QA platform, AI, reporting, CI | Planned |

## Prerequisites

- Node.js 22+ and npm 10+
- PostgreSQL 16 (local install or `docker compose`)

## Getting started

```bash
npm install
```

```bash
cp .env.example .env
```

Edit `.env`: set `POSTGRES_PASSWORD`, put the same password in `DATABASE_URL`, and set
`JWT_SECRET` to 32+ random characters (`openssl rand -base64 48`).

Start PostgreSQL with Docker (or point `DATABASE_URL` at your own server):

```bash
npm run db:up
```

Run the API in watch mode:

```bash
npm run dev:api
```

Check it:

```bash
curl http://localhost:4000/health/ready
```

## Scripts

| Command                           | What it does                                                   |
| --------------------------------- | -------------------------------------------------------------- |
| `npm run dev:api`                 | API with hot reload (`tsx watch`) on `API_PORT` (default 4000) |
| `npm run build`                   | Compile all workspaces                                         |
| `npm test`                        | Run all workspace tests (Vitest)                               |
| `npm run typecheck`               | TypeScript type check                                          |
| `npm run lint` / `lint:fix`       | ESLint                                                         |
| `npm run format` / `format:check` | Prettier                                                       |
| `npm run db:up` / `db:down`       | Start / stop the Postgres container                            |

## API endpoints (so far)

| Method | Path            | Purpose                                                |
| ------ | --------------- | ------------------------------------------------------ |
| GET    | `/health`       | Liveness: process is serving HTTP                      |
| GET    | `/health/ready` | Readiness: database reachable (503 if not, 2s timeout) |

Errors use one envelope: `{ "error": { "code", "message", "details?", "requestId" } }`.
Every response carries an `X-Request-Id` header.

## Project layout

```
apps/api/          Express + TypeScript API
  src/config/      environment loading and validation (fails fast)
  src/db/          PostgreSQL pool and health check
  src/lib/         logger, error types
  src/middleware/  request context/logging, error handling
  src/routes/      route modules
  test/            Vitest + Supertest tests
docs/              implementation plan
```
