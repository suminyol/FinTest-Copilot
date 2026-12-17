-- Up Migration

-- Schema for the simulated Loan Origination System (the system under test).
CREATE SCHEMA IF NOT EXISTS los;

CREATE TABLE los.users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL,
  password_hash  text NOT NULL,
  full_name      text NOT NULL,
  role           text NOT NULL DEFAULT 'APPLICANT',
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_role_chk CHECK (role IN ('APPLICANT', 'ADMIN')),
  CONSTRAINT users_email_lower_chk CHECK (email = lower(email)),
  CONSTRAINT users_full_name_chk CHECK (length(btrim(full_name)) > 0)
);
CREATE UNIQUE INDEX users_email_uq ON los.users (email);

CREATE SEQUENCE los.loan_reference_seq START 1001;

CREATE TABLE los.loan_applications (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_no          text NOT NULL UNIQUE
                        DEFAULT ('LN-' || lpad(nextval('los.loan_reference_seq')::text, 6, '0')),
  applicant_id          uuid NOT NULL REFERENCES los.users (id) ON DELETE RESTRICT,

  -- Applicant personal details (snapshot at submission time)
  full_name             text NOT NULL CHECK (length(btrim(full_name)) > 0),
  date_of_birth         date NOT NULL,
  phone                 text NOT NULL CHECK (phone ~ '^[6-9][0-9]{9}$'),
  address_line          text NOT NULL CHECK (length(btrim(address_line)) > 0),
  city                  text NOT NULL CHECK (length(btrim(city)) > 0),
  state                 text NOT NULL CHECK (length(btrim(state)) > 0),
  pincode               text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),

  -- Applicant financial details (self-declared, simulated)
  employment_type       text NOT NULL CHECK (employment_type IN ('SALARIED', 'SELF_EMPLOYED')),
  employer_name         text NOT NULL CHECK (length(btrim(employer_name)) > 0),
  monthly_income        numeric(12, 2) NOT NULL CHECK (monthly_income > 0),
  existing_monthly_emi  numeric(12, 2) NOT NULL DEFAULT 0 CHECK (existing_monthly_emi >= 0),
  credit_score          integer NOT NULL CHECK (credit_score BETWEEN 300 AND 900),

  -- Loan request (business rules: INR 10,000 - 1,000,000; 6 - 60 months)
  loan_purpose          text NOT NULL CHECK (loan_purpose IN
                          ('PERSONAL', 'EDUCATION', 'MEDICAL', 'HOME_RENOVATION', 'VEHICLE', 'BUSINESS', 'OTHER')),
  loan_amount           numeric(12, 2) NOT NULL CHECK (loan_amount BETWEEN 10000 AND 1000000),
  tenure_months         integer NOT NULL CHECK (tenure_months BETWEEN 6 AND 60),

  -- Deterministic eligibility result computed at submission
  annual_interest_rate  numeric(5, 2) NOT NULL CHECK (annual_interest_rate > 0),
  emi_amount            numeric(12, 2) NOT NULL CHECK (emi_amount > 0),
  eligibility_status    text NOT NULL CHECK (eligibility_status IN ('ELIGIBLE', 'NOT_ELIGIBLE')),
  eligibility_details   jsonb NOT NULL,

  -- Lifecycle
  status                text NOT NULL DEFAULT 'SUBMITTED'
                        CHECK (status IN ('SUBMITTED', 'APPROVED', 'REJECTED', 'CLOSED')),
  decision_note         text,
  decided_by            uuid REFERENCES los.users (id),
  decided_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT loan_decision_chk CHECK (
    (status = 'SUBMITTED' AND decided_by IS NULL AND decided_at IS NULL)
    OR (status <> 'SUBMITTED' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
  ),
  CONSTRAINT loan_approve_eligible_chk CHECK (
    status NOT IN ('APPROVED', 'CLOSED') OR eligibility_status = 'ELIGIBLE'
  )
);
CREATE INDEX loan_applications_applicant_idx ON los.loan_applications (applicant_id, created_at DESC);
CREATE INDEX loan_applications_status_idx ON los.loan_applications (status, created_at DESC);
-- An applicant may have at most one application awaiting a decision.
CREATE UNIQUE INDEX loan_applications_one_pending_uq
  ON los.loan_applications (applicant_id) WHERE status = 'SUBMITTED';

CREATE TABLE los.application_status_history (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id  uuid NOT NULL REFERENCES los.loan_applications (id) ON DELETE CASCADE,
  from_status     text,
  to_status       text NOT NULL,
  changed_by      uuid NOT NULL REFERENCES los.users (id),
  note            text,
  changed_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX application_status_history_app_idx
  ON los.application_status_history (application_id, changed_at);

CREATE TABLE los.repayment_schedule (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id   uuid NOT NULL REFERENCES los.loan_applications (id) ON DELETE CASCADE,
  installment_no   integer NOT NULL CHECK (installment_no > 0),
  due_date         date NOT NULL,
  opening_balance  numeric(12, 2) NOT NULL CHECK (opening_balance > 0),
  principal        numeric(12, 2) NOT NULL CHECK (principal > 0),
  interest         numeric(12, 2) NOT NULL CHECK (interest >= 0),
  emi_amount       numeric(12, 2) NOT NULL CHECK (emi_amount > 0),
  closing_balance  numeric(12, 2) NOT NULL CHECK (closing_balance >= 0),
  status           text NOT NULL DEFAULT 'DUE' CHECK (status IN ('DUE', 'PAID')),
  paid_at          timestamptz,
  CONSTRAINT repayment_schedule_installment_uq UNIQUE (application_id, installment_no),
  CONSTRAINT repayment_schedule_paid_chk CHECK ((status = 'PAID') = (paid_at IS NOT NULL))
);

-- Simulated repayment transactions. No payment gateway is involved.
CREATE TABLE los.repayment_transactions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_ref  text NOT NULL UNIQUE,
  application_id   uuid NOT NULL REFERENCES los.loan_applications (id) ON DELETE CASCADE,
  installment_id   uuid NOT NULL REFERENCES los.repayment_schedule (id) ON DELETE CASCADE,
  amount           numeric(12, 2) NOT NULL CHECK (amount > 0),
  paid_by          uuid NOT NULL REFERENCES los.users (id),
  idempotency_key  text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
  request_hash     text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- Duplicate protection: one transaction per installment, one per client key.
  CONSTRAINT repayment_transactions_installment_uq UNIQUE (installment_id),
  CONSTRAINT repayment_transactions_idempotency_uq UNIQUE (paid_by, idempotency_key)
);
CREATE INDEX repayment_transactions_app_idx ON los.repayment_transactions (application_id, created_at);

-- Down Migration

DROP TABLE IF EXISTS los.repayment_transactions;
DROP TABLE IF EXISTS los.repayment_schedule;
DROP TABLE IF EXISTS los.application_status_history;
DROP TABLE IF EXISTS los.loan_applications;
DROP SEQUENCE IF EXISTS los.loan_reference_seq;
DROP TABLE IF EXISTS los.users;
DROP SCHEMA IF EXISTS los;
