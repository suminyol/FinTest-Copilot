# FinTest Lending API (Loan Origination System)

REST API for the **simulated** loan origination system that FinTest Copilot tests.
All data is fictional, and repayments are simulated: no bank, card network or payment gateway is involved.

- **Base URL:** `http://localhost:4000/api/los` (the web app reaches it through the Vite proxy at `http://localhost:5173/api/los`)
- **Format:** JSON request and response bodies (`Content-Type: application/json`, max 100 kB)
- **Money:** INR as JSON numbers with up to 2 decimals. Loan amounts are whole rupees.
- **Dates:** `YYYY-MM-DD` for calendar dates and ISO-8601 UTC for timestamps

## Contents

1. [Conventions](#conventions)
2. [Business rules](#business-rules)
3. [Endpoints at a glance](#endpoints-at-a-glance)
4. [Auth](#auth)
5. [Applications](#applications)
6. [Admin](#admin)
7. [Repayments](#repayments)
8. [Health](#health)
9. [Error codes](#error-codes)
10. [curl walkthrough](#curl-walkthrough)

---

## Conventions

### Authentication

Log in or register to get a JWT, then send it on every protected request:

```
Authorization: Bearer <token>
```

- Tokens are HS256-signed and expire after `JWT_TTL_MINUTES` (default 120).
- On every request the server re-loads the user, so a deactivated account loses access immediately.
- Roles: `APPLICANT` (anyone who registers) and `ADMIN` (created by the seed script only; registration can never create an admin).

### Success responses

```json
{ "data": { ... } }
```

### Error responses

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "path": "loanAmount", "message": "Loan amount must be at least INR 10,000" }],
    "requestId": "2f1c…"
  }
}
```

`details` only appears on validation errors. Every response carries an `X-Request-Id` header that matches `requestId`, for tracing in the server logs.

### Validation

- Request bodies are **strict**: unknown fields are rejected with `400`. This stops clients from setting server-owned fields such as `status`, `applicantId` or `annualInterestRate`.
- Text fields are trimmed. A field that is blank after trimming fails with "… cannot be empty".
- Numbers must be JSON numbers: `"50000"` (a string) is rejected.

### Access control

| Rule                                            | Enforced by                                                                                     |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Only `ADMIN` can approve, reject or view stats  | `requireRole('ADMIN')` returns `403 FORBIDDEN`                                                  |
| Only `APPLICANT` can submit applications or pay | `requireRole('APPLICANT')` returns `403 FORBIDDEN`                                              |
| Applicants see only their own records           | Another applicant's record returns `404 APPLICATION_NOT_FOUND`, not 403, so ids can't be probed |

### Rate limiting

`POST /auth/login` and `POST /auth/register` allow `AUTH_RATE_LIMIT_MAX` requests (default 20) per IP per 15 minutes, then return `429 TOO_MANY_REQUESTS`. Limit info is in the `RateLimit` / `RateLimit-Policy` headers.

---

## Business rules

All rules are deterministic: the same input on the same date always gives the same result.

### Input validation (request rejected with `400`)

| Field                | Rule                                             |
| -------------------- | ------------------------------------------------ |
| `loanAmount`         | Whole rupees, **₹10,000 – ₹10,00,000** inclusive |
| `tenureMonths`       | Whole months, **6 – 60** inclusive               |
| All applicant fields | Required; blank text is rejected                 |
| `phone`              | 10-digit mobile number starting with 6–9         |
| `pincode`            | 6 digits, not starting with 0                    |
| `dateOfBirth`        | Valid past date, `YYYY-MM-DD`                    |
| `creditScore`        | Integer 300–900 (self-declared, simulated)       |
| `monthlyIncome`      | > 0, max 2 decimals                              |
| `existingMonthlyEmi` | ≥ 0, max 2 decimals                              |

The database enforces the amount and tenure ranges again with `CHECK` constraints.

### Eligibility (evaluated on submission and stored with the application)

| Rule             | Passes when                                       |
| ---------------- | ------------------------------------------------- |
| `AGE`            | Age in completed years is 21–60                   |
| `MIN_INCOME`     | Monthly income ≥ ₹25,000                          |
| `CREDIT_SCORE`   | Credit score ≥ 650                                |
| `DEBT_TO_INCOME` | (existing EMIs + new EMI) ≤ 50% of monthly income |

All four checks are always reported, not just the first failure. An application that fails any rule is stored as `NOT_ELIGIBLE` and **cannot be approved**.

### Interest rate by credit score

| Score   | Rate (p.a.)                                                      |
| ------- | ---------------------------------------------------------------- |
| 800+    | 10.5%                                                            |
| 750–799 | 11.5%                                                            |
| 700–749 | 13%                                                              |
| 650–699 | 14.5%                                                            |
| < 650   | 18% (shown for information; these applications are not eligible) |

EMI uses the reducing-balance formula `P·r·(1+r)^n / ((1+r)^n − 1)` with `r = rate/12/100`, rounded to the paisa. The last instalment absorbs rounding, so the balance ends at exactly ₹0. Instalment 1 is due one month after approval, with the day clamped to the month's end (31 Jan → 28/29 Feb).

### Application lifecycle

```
SUBMITTED ──approve (eligible only)──► APPROVED ──last instalment paid──► CLOSED
    └──────reject (reason required)──► REJECTED
```

- An applicant can have **one** `SUBMITTED` application at a time (`409 PENDING_APPLICATION_EXISTS`).
- Decisions are final. Deciding a non-`SUBMITTED` application returns `409 INVALID_STATUS_TRANSITION`.
- Approval and schedule generation happen in one transaction under a row lock, so two admins approving at once can't create two schedules.

---

## Endpoints at a glance

| Method | Path                              | Auth              | Description                                        |
| ------ | --------------------------------- | ----------------- | -------------------------------------------------- |
| GET    | `/rules`                          | Public            | Current business rules and rate bands              |
| POST   | `/auth/register`                  | Public            | Create an applicant account                        |
| POST   | `/auth/login`                     | Public            | Log in, get a token                                |
| GET    | `/auth/me`                        | Any               | Current user                                       |
| POST   | `/eligibility/check`              | Any               | Preview eligibility, rate and EMI (nothing stored) |
| GET    | `/applications`                   | Any               | Applicant: own applications. Admin: all            |
| POST   | `/applications`                   | Applicant         | Submit an application                              |
| GET    | `/applications/:id`               | Owner / Admin     | Application detail                                 |
| GET    | `/applications/:id/history`       | Owner / Admin     | Status history                                     |
| GET    | `/applications/:id/repayments`    | Owner / Admin     | Schedule, summary and transactions                 |
| POST   | `/applications/:id/repayments`    | Owner (applicant) | Pay an instalment (simulated, idempotent)          |
| GET    | `/admin/stats`                    | Admin             | Counts by status, sanctioned amount                |
| POST   | `/admin/applications/:id/approve` | Admin             | Approve and generate the schedule                  |
| POST   | `/admin/applications/:id/reject`  | Admin             | Reject with a reason                               |

---

## Auth

### `POST /auth/register`

Creates an **APPLICANT** and logs them in.

| Field      | Type   | Rules                                                                 |
| ---------- | ------ | --------------------------------------------------------------------- |
| `fullName` | string | Required, 2–100 chars                                                 |
| `email`    | string | Valid email, stored lowercase, unique                                 |
| `password` | string | 8+ chars and at most 72 bytes, with at least one letter and one digit |

```json
{ "fullName": "Dev Sharma", "email": "dev.sharma@fintest.test", "password": "Demo@Pass123" }
```

**201**

```json
{
  "data": {
    "user": {
      "id": "4b0e…",
      "email": "dev.sharma@fintest.test",
      "fullName": "Dev Sharma",
      "role": "APPLICANT"
    },
    "token": "eyJhbGciOiJIUzI1NiJ9…",
    "expiresAt": "2026-12-17T09:30:00.000Z"
  }
}
```

**Errors:** `400 VALIDATION_ERROR` (including an attempt to send `role`), `409 EMAIL_ALREADY_REGISTERED`, `429 TOO_MANY_REQUESTS`.

### `POST /auth/login`

```json
{ "email": "asha.verma@fintest.test", "password": "Demo@Pass123" }
```

**200** has the same shape as register. **Errors:** `401 INVALID_CREDENTIALS` (the same response for an unknown email, a wrong password or a deactivated account), `429`.

### `GET /auth/me`

**200** `{ "data": { "id", "email", "fullName", "role" } }`. **Errors:** `401 AUTH_REQUIRED` (no token), `401 AUTH_INVALID` (bad, expired or tampered token, or deactivated user).

---

## Applications

### `POST /eligibility/check`

Preview only. Nothing is stored.

```json
{
  "dateOfBirth": "1994-06-21",
  "monthlyIncome": 95000,
  "existingMonthlyEmi": 5000,
  "creditScore": 765,
  "loanAmount": 250000,
  "tenureMonths": 24
}
```

**200**

```json
{
  "data": {
    "status": "ELIGIBLE",
    "annualInterestRate": 11.5,
    "emiAmount": 11710.08,
    "debtToIncomeRatio": 0.1759,
    "applicantAge": 32,
    "evaluatedOn": "2026-12-17",
    "checks": [
      {
        "rule": "AGE",
        "passed": true,
        "message": "Applicant age is 32; must be between 21 and 60."
      },
      {
        "rule": "MIN_INCOME",
        "passed": true,
        "message": "Monthly income is INR 95,000; minimum is INR 25,000."
      },
      { "rule": "CREDIT_SCORE", "passed": true, "message": "Credit score is 765; minimum is 650." },
      {
        "rule": "DEBT_TO_INCOME",
        "passed": true,
        "message": "Total EMIs including this loan would be 17.59% of income; maximum is 50%."
      }
    ]
  }
}
```

### `POST /applications` (Applicant)

| Field                | Type    | Rules                                                                                 |
| -------------------- | ------- | ------------------------------------------------------------------------------------- |
| `fullName`           | string  | Required, ≤ 100                                                                       |
| `dateOfBirth`        | string  | `YYYY-MM-DD`, in the past                                                             |
| `phone`              | string  | `^[6-9]\d{9}$`                                                                        |
| `addressLine`        | string  | Required, ≤ 200                                                                       |
| `city`, `state`      | string  | Required, ≤ 60                                                                        |
| `pincode`            | string  | `^[1-9]\d{5}$`                                                                        |
| `employmentType`     | enum    | `SALARIED`, `SELF_EMPLOYED`                                                           |
| `employerName`       | string  | Required, ≤ 120                                                                       |
| `monthlyIncome`      | number  | > 0                                                                                   |
| `existingMonthlyEmi` | number  | ≥ 0                                                                                   |
| `creditScore`        | integer | 300–900                                                                               |
| `loanPurpose`        | enum    | `PERSONAL`, `EDUCATION`, `MEDICAL`, `HOME_RENOVATION`, `VEHICLE`, `BUSINESS`, `OTHER` |
| `loanAmount`         | integer | 10,000–1,000,000                                                                      |
| `tenureMonths`       | integer | 6–60                                                                                  |

**201** with a `Location: /api/los/applications/{id}` header:

```json
{
  "data": {
    "id": "9c41…",
    "referenceNo": "LN-001006",
    "applicantId": "4b0e…",
    "applicantEmail": "dev.sharma@fintest.test",
    "status": "SUBMITTED",
    "applicant": {
      "fullName": "Dev Sharma",
      "dateOfBirth": "1994-06-21",
      "phone": "9876500021",
      "addressLine": "45 Cedar Apartments, Koramangala",
      "city": "Bengaluru",
      "state": "Karnataka",
      "pincode": "560034"
    },
    "financials": {
      "employmentType": "SALARIED",
      "employerName": "Litware Software Pvt Ltd",
      "monthlyIncome": 95000,
      "existingMonthlyEmi": 5000,
      "creditScore": 765
    },
    "loan": {
      "purpose": "EDUCATION",
      "amount": 250000,
      "tenureMonths": 24,
      "annualInterestRate": 11.5,
      "emiAmount": 11710.08
    },
    "eligibility": { "status": "ELIGIBLE", "checks": ["…as above…"] },
    "decision": null,
    "createdAt": "2026-12-17T07:29:10.000Z",
    "updatedAt": "2026-12-17T07:29:10.000Z"
  }
}
```

An ineligible application is still created (`201`) with `eligibility.status: "NOT_ELIGIBLE"` and the failing checks, so an admin can review and reject it.

**Errors:** `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN` (admin), `409 PENDING_APPLICATION_EXISTS`.

### `GET /applications`

Optional query: `?status=SUBMITTED|APPROVED|REJECTED|CLOSED`. Newest first, max 200.
Applicants get their own applications; admins get everyone's. **200** `{ "data": [Application, …] }`

### `GET /applications/:id`

**200** `{ "data": Application }`. **Errors:** `400` (id is not a UUID), `404 APPLICATION_NOT_FOUND` (missing, or someone else's).

### `GET /applications/:id/history`

```json
{
  "data": [
    {
      "fromStatus": null,
      "toStatus": "SUBMITTED",
      "note": "Submitted. Eligibility: ELIGIBLE",
      "changedAt": "2026-12-17T07:29:10.000Z",
      "changedBy": { "name": "Dev Sharma", "role": "APPLICANT" }
    },
    {
      "fromStatus": "SUBMITTED",
      "toStatus": "APPROVED",
      "note": "Salary slips and address verified.",
      "changedAt": "2026-12-17T07:29:40.000Z",
      "changedBy": { "name": "Neha Kapoor", "role": "ADMIN" }
    }
  ]
}
```

---

## Admin

All admin endpoints need an `ADMIN` token. Applicants get `403 FORBIDDEN`.

### `POST /admin/applications/:id/approve`

Body (optional): `{ "note": "Documents verified" }` (≤ 500 chars).

Approves a `SUBMITTED` + `ELIGIBLE` application and creates its full repayment schedule in the same transaction.
**200** `{ "data": Application }` with `status: "APPROVED"` and a filled `decision`.

**Errors:** `404`, `409 INVALID_STATUS_TRANSITION` (already decided), `422 APPLICANT_NOT_ELIGIBLE`.

### `POST /admin/applications/:id/reject`

Body (required): `{ "note": "Credit score is below the policy minimum of 650." }` (5–500 chars).

**200** `{ "data": Application }` with `status: "REJECTED"`. **Errors:** `400` (missing or short reason), `404`, `409`.

### `GET /admin/stats`

```json
{
  "data": {
    "totalApplications": 6,
    "byStatus": { "SUBMITTED": 1, "APPROVED": 2, "REJECTED": 2, "CLOSED": 1 },
    "pendingReview": { "eligible": 1, "notEligible": 0 },
    "sanctionedAmount": 460000
  }
}
```

`sanctionedAmount` is the sum of `APPROVED` and `CLOSED` loan amounts. All figures are computed live from the database.

---

## Repayments

### `GET /applications/:id/repayments` (owner or admin)

```json
{
  "data": {
    "applicationId": "9c41…",
    "status": "APPROVED",
    "summary": {
      "installments": 24,
      "paidInstallments": 2,
      "totalPayable": 281041.86,
      "totalPaid": 23420.16,
      "outstanding": 257621.7,
      "nextDue": { "installmentNo": 3, "dueDate": "2027-03-17", "amount": 11710.08 }
    },
    "schedule": [
      {
        "installmentNo": 1,
        "dueDate": "2027-01-17",
        "openingBalance": 250000,
        "principal": 9314.25,
        "interest": 2395.83,
        "emiAmount": 11710.08,
        "closingBalance": 240685.75,
        "status": "PAID",
        "paidAt": "2026-12-17T07:30:02.000Z"
      }
    ],
    "transactions": [
      {
        "id": "…",
        "transactionRef": "SIMTXN-A8E90561AB58",
        "installmentNo": 1,
        "amount": 11710.08,
        "paidAt": "2026-12-17T07:30:02.000Z",
        "simulated": true
      }
    ]
  }
}
```

Before approval, `schedule` and `transactions` are empty.

### `POST /applications/:id/repayments` (owning applicant)

Records a simulated full payment of one instalment.

**Headers**

| Header            | Required | Rules                                                                                                                         |
| ----------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Idempotency-Key` | Yes      | 8–100 chars of `A-Z a-z 0-9 _ -`. Generate a new one (e.g. a UUID) per payment, and reuse it only to retry that same payment. |

**Body:** `{ "installmentNo": 1 }`

**201** (new payment) or **200** (repeat of an earlier request). The `Idempotent-Replayed` header is `false` or `true`.

```json
{
  "data": {
    "transaction": {
      "id": "…",
      "transactionRef": "SIMTXN-A8E90561AB58",
      "installmentNo": 1,
      "amount": 11710.08,
      "paidAt": "2026-12-17T07:30:02.000Z",
      "simulated": true
    },
    "replayed": false,
    "loanClosed": false
  }
}
```

**Duplicate protection.** Repeated repayment requests never create duplicate transactions:

| Situation                                                         | Result                                                                                                      |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Same `Idempotency-Key`, same instalment (a retry or double-click) | `200`, the original transaction returned, nothing new created                                               |
| Same key, different instalment                                    | `422 IDEMPOTENCY_KEY_REUSED`                                                                                |
| New key, instalment already paid                                  | `409 INSTALLMENT_ALREADY_PAID`                                                                              |
| Concurrent requests for the same loan                             | Serialised by a row lock on the application; exactly one succeeds                                           |
| Anything that still slips through                                 | Database `UNIQUE (installment_id)` and `UNIQUE (paid_by, idempotency_key)` give `409 DUPLICATE_TRANSACTION` |

Instalments must be paid in order (`409 INSTALLMENT_OUT_OF_ORDER`). Paying the last one moves the loan to `CLOSED` (`loanClosed: true`).

**Errors:** `400` (missing or invalid key or body), `403` (admin), `404 APPLICATION_NOT_FOUND` / `INSTALLMENT_NOT_FOUND`, `409 LOAN_NOT_ACTIVE` (not approved, or already closed), plus the cases above.

---

## Health

These endpoints sit at the server root, not under `/api/los`.

| Method | Path            | Response                                                                                                      |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------- |
| GET    | `/health`       | `200 { "status": "ok", "uptimeSeconds": 42 }`                                                                 |
| GET    | `/health/ready` | `200 { "status": "ready", "checks": { "database": "up" } }`, or `503` with `"database": "down"` (2 s timeout) |

---

## Error codes

| Status | Code                                           | Meaning                                                |
| ------ | ---------------------------------------------- | ------------------------------------------------------ |
| 400    | `VALIDATION_ERROR`                             | Body, query or params failed validation. See `details` |
| 400    | `INVALID_JSON`                                 | Body is not valid JSON                                 |
| 401    | `AUTH_REQUIRED`                                | No bearer token                                        |
| 401    | `AUTH_INVALID`                                 | Token invalid or expired, or user deactivated          |
| 401    | `INVALID_CREDENTIALS`                          | Login failed                                           |
| 403    | `FORBIDDEN`                                    | Role not allowed for this action                       |
| 404    | `APPLICATION_NOT_FOUND`                        | Missing, or not yours                                  |
| 404    | `INSTALLMENT_NOT_FOUND`                        | No such instalment on this loan                        |
| 404    | `ROUTE_NOT_FOUND`                              | Unknown endpoint                                       |
| 409    | `EMAIL_ALREADY_REGISTERED`                     | Email in use                                           |
| 409    | `PENDING_APPLICATION_EXISTS`                   | Applicant already has a `SUBMITTED` application        |
| 409    | `INVALID_STATUS_TRANSITION`                    | Application already decided                            |
| 409    | `LOAN_NOT_ACTIVE`                              | Repayment on a loan that is not `APPROVED`             |
| 409    | `INSTALLMENT_ALREADY_PAID`                     | Instalment already paid                                |
| 409    | `INSTALLMENT_OUT_OF_ORDER`                     | An earlier instalment is still due                     |
| 409    | `DUPLICATE_TRANSACTION`                        | Blocked by a database uniqueness constraint            |
| 413    | `PAYLOAD_TOO_LARGE`                            | Body over 100 kB                                       |
| 415    | `UNSUPPORTED_CHARSET` / `UNSUPPORTED_ENCODING` | Unsupported body charset or `Content-Encoding`         |
| 422    | `APPLICANT_NOT_ELIGIBLE`                       | Approving a `NOT_ELIGIBLE` application                 |
| 422    | `IDEMPOTENCY_KEY_REUSED`                       | Key already used for a different repayment             |
| 429    | `TOO_MANY_REQUESTS`                            | Auth rate limit hit                                    |
| 500    | `INTERNAL_ERROR`                               | Unexpected error (details are logged, never returned)  |

---

## curl walkthrough

Runs against a seeded database (`npm run db:reset`). The seed password is `SEED_USER_PASSWORD` from `.env`. The commands need [`jq`](https://jqlang.org/).

```bash
API=http://localhost:4000/api/los
PW='Demo@Pass123'

# Log in as the applicant with an approved loan, and as an admin
ASHA=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"asha.verma@fintest.test\",\"password\":\"$PW\"}" | jq -r .data.token)
ADMIN=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"neha.kapoor@fintest.test\",\"password\":\"$PW\"}" | jq -r .data.token)

# Asha's application and repayment summary
LOAN=$(curl -s $API/applications -H "Authorization: Bearer $ASHA" | jq -r '.data[0].id')
curl -s $API/applications/$LOAN/repayments -H "Authorization: Bearer $ASHA" | jq .data.summary

# Pay the next instalment, then send the identical request again:
# the second response is 200 with Idempotent-Replayed: true and the same transactionRef
NEXT=$(curl -s $API/applications/$LOAN/repayments -H "Authorization: Bearer $ASHA" | jq .data.summary.nextDue.installmentNo)
KEY="pay-$(date +%s)-$RANDOM"   # any unique 8-100 char string
for i in 1 2; do
  curl -s -i -X POST $API/applications/$LOAN/repayments \
    -H "Authorization: Bearer $ASHA" -H "Idempotency-Key: $KEY" \
    -H 'Content-Type: application/json' -d "{\"installmentNo\":$NEXT}" | grep -E '^HTTP|Idempotent-Replayed|transactionRef'
done

# An applicant cannot approve (403); an admin sees the queue
curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/admin/applications/$LOAN/approve -H "Authorization: Bearer $ASHA"
curl -s "$API/applications?status=SUBMITTED" -H "Authorization: Bearer $ADMIN" | jq '.data[] | {referenceNo, status, eligibility: .eligibility.status}'

# Invalid loan amount is rejected with field-level details
curl -s -X POST $API/eligibility/check -H "Authorization: Bearer $ASHA" -H 'Content-Type: application/json' \
  -d '{"dateOfBirth":"1990-01-01","monthlyIncome":50000,"existingMonthlyEmi":0,"creditScore":700,"loanAmount":9999,"tenureMonths":12}' | jq .error
```
