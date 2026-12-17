-- Up Migration

-- 1. Extend the existing user roles. Loan data is untouched.
ALTER TABLE los.users DROP CONSTRAINT users_role_chk;
ALTER TABLE los.users ADD CONSTRAINT users_role_chk
  CHECK (role IN ('APPLICANT', 'ADMIN', 'QA_ENGINEER', 'VIEWER'));

-- 2. QA platform schema.
CREATE SCHEMA IF NOT EXISTS qa;

-- Allowlisted automation scenarios. Rows are synced from the code registry
-- (apps/api/src/modules/qa/registry); a test case can only link to a key here.
CREATE TABLE qa.automation_scenarios (
  key          text PRIMARY KEY CHECK (key ~ '^[A-Z]+-[A-Z]+-[0-9]{3}$'),
  title        text NOT NULL,
  description  text NOT NULL,
  feature      text NOT NULL,
  layer        text NOT NULL CHECK (layer IN ('UI', 'API')),
  spec_file    text NOT NULL,
  is_active    boolean NOT NULL DEFAULT true,
  synced_at    timestamptz NOT NULL DEFAULT now()
);

-- AI test-generation requests and their validated output (audit trail).
CREATE TABLE qa.ai_generations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feature            text NOT NULL,
  input              jsonb NOT NULL,
  status             text NOT NULL CHECK (status IN ('SUCCEEDED', 'INSUFFICIENT_REQUIREMENTS', 'FAILED')),
  output             jsonb,
  error_code         text,
  error_message      text,
  model              text,
  latency_ms         integer,
  created_by         uuid NOT NULL REFERENCES los.users (id),
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_generations_created_idx ON qa.ai_generations (created_at DESC);

CREATE SEQUENCE qa.test_case_code_seq START 1;

CREATE TABLE qa.test_cases (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL UNIQUE
                        DEFAULT ('TC-' || lpad(nextval('qa.test_case_code_seq')::text, 4, '0')),
  title                 text NOT NULL CHECK (length(btrim(title)) > 0),
  description           text NOT NULL DEFAULT '',
  feature               text NOT NULL CHECK (length(btrim(feature)) > 0),
  objective             text NOT NULL CHECK (length(btrim(objective)) > 0),
  preconditions         text NOT NULL DEFAULT '',
  steps                 jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) > 0),
  test_data             text NOT NULL DEFAULT '',
  expected_result       text NOT NULL CHECK (length(btrim(expected_result)) > 0),
  priority              text NOT NULL CHECK (priority IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
  test_type             text NOT NULL CHECK (test_type IN
                          ('FUNCTIONAL', 'REGRESSION', 'INTEGRATION', 'BOUNDARY', 'SECURITY', 'UI', 'API')),
  automation_eligible   boolean NOT NULL DEFAULT false,
  scenario_key          text REFERENCES qa.automation_scenarios (key) ON UPDATE CASCADE ON DELETE SET NULL,
  status                text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'REJECTED', 'ARCHIVED')),
  source                text NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'AI')),
  generation_id         uuid REFERENCES qa.ai_generations (id) ON DELETE SET NULL,
  review_note           text,
  reviewed_by           uuid REFERENCES los.users (id),
  reviewed_at           timestamptz,
  version               integer NOT NULL DEFAULT 1,
  created_by            uuid NOT NULL REFERENCES los.users (id),
  updated_by            uuid REFERENCES los.users (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  -- A scenario key only makes sense on an automation-eligible case.
  CONSTRAINT test_cases_scenario_chk CHECK (scenario_key IS NULL OR automation_eligible),
  CONSTRAINT test_cases_review_chk CHECK (
    status NOT IN ('APPROVED', 'REJECTED') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);
ALTER SEQUENCE qa.test_case_code_seq OWNED BY qa.test_cases.code;
CREATE INDEX test_cases_feature_idx ON qa.test_cases (feature);
CREATE INDEX test_cases_status_idx ON qa.test_cases (status, updated_at DESC);
CREATE INDEX test_cases_scenario_idx ON qa.test_cases (scenario_key) WHERE scenario_key IS NOT NULL;

-- Every saved version of a test case (revision history).
CREATE TABLE qa.test_case_revisions (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_case_id   uuid NOT NULL REFERENCES qa.test_cases (id) ON DELETE CASCADE,
  version        integer NOT NULL,
  action         text NOT NULL,
  snapshot       jsonb NOT NULL,
  changed_by     uuid NOT NULL REFERENCES los.users (id),
  changed_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT test_case_revisions_uq UNIQUE (test_case_id, version, action)
);

CREATE SEQUENCE qa.run_code_seq START 1;

-- One automated run = one invocation of the Playwright runner.
CREATE TABLE qa.test_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE DEFAULT ('RUN-' || lpad(nextval('qa.run_code_seq')::text, 4, '0')),
  trigger         text NOT NULL CHECK (trigger IN ('UI', 'CLI', 'CI')),
  status          text NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'ERROR')),
  fault_flags     jsonb NOT NULL DEFAULT '[]',
  environment     text NOT NULL,
  exit_code       integer,
  error_message   text,
  log_output      text,
  report_dir      text,
  triggered_by    uuid REFERENCES los.users (id),
  started_at      timestamptz,
  finished_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
ALTER SEQUENCE qa.run_code_seq OWNED BY qa.test_runs.code;
-- Only one automated run may be active at a time.
CREATE UNIQUE INDEX test_runs_single_active_uq ON qa.test_runs ((true)) WHERE status IN ('PENDING', 'RUNNING');
CREATE INDEX test_runs_created_idx ON qa.test_runs (created_at DESC);

CREATE SEQUENCE qa.execution_code_seq START 1;

CREATE TABLE qa.test_executions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL UNIQUE DEFAULT ('EXE-' || lpad(nextval('qa.execution_code_seq')::text, 5, '0')),
  run_id            uuid REFERENCES qa.test_runs (id) ON DELETE CASCADE,
  test_case_id      uuid NOT NULL REFERENCES qa.test_cases (id) ON DELETE RESTRICT,
  test_case_version integer NOT NULL,
  execution_type    text NOT NULL CHECK (execution_type IN ('MANUAL', 'AUTOMATED')),
  scenario_key      text REFERENCES qa.automation_scenarios (key) ON UPDATE CASCADE,
  status            text NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'RUNNING', 'PASSED', 'FAILED', 'SKIPPED', 'BLOCKED')),
  expected_result   text NOT NULL,
  actual_result     text,
  error_message     text,
  error_stack       text,
  artifacts         jsonb NOT NULL DEFAULT '[]',
  executed_by       uuid REFERENCES los.users (id),
  started_at        timestamptz,
  finished_at       timestamptz,
  duration_ms       integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- Automated executions always belong to a run and a scenario; manual ones never do.
  CONSTRAINT executions_type_chk CHECK (
    (execution_type = 'AUTOMATED' AND run_id IS NOT NULL AND scenario_key IS NOT NULL)
    OR (execution_type = 'MANUAL' AND run_id IS NULL)
  ),
  -- A final result needs a start and an end; nothing is "passed" without having run.
  CONSTRAINT executions_final_chk CHECK (
    status NOT IN ('PASSED', 'FAILED', 'SKIPPED') OR (started_at IS NOT NULL AND finished_at IS NOT NULL)
  ),
  CONSTRAINT executions_order_chk CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at)
);
ALTER SEQUENCE qa.execution_code_seq OWNED BY qa.test_executions.code;
-- No duplicate execution of the same test case inside one run.
CREATE UNIQUE INDEX test_executions_run_case_uq ON qa.test_executions (run_id, test_case_id) WHERE run_id IS NOT NULL;
-- At most one in-flight manual execution per test case.
CREATE UNIQUE INDEX test_executions_manual_active_uq ON qa.test_executions (test_case_id)
  WHERE execution_type = 'MANUAL' AND status IN ('PENDING', 'RUNNING');
CREATE INDEX test_executions_case_idx ON qa.test_executions (test_case_id, created_at DESC);
CREATE INDEX test_executions_status_idx ON qa.test_executions (status, created_at DESC);

CREATE TABLE qa.execution_logs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  execution_id   uuid NOT NULL REFERENCES qa.test_executions (id) ON DELETE CASCADE,
  level          text NOT NULL CHECK (level IN ('INFO', 'STDOUT', 'STDERR', 'ERROR')),
  message        text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX execution_logs_exec_idx ON qa.execution_logs (execution_id, id);

CREATE SEQUENCE qa.defect_code_seq START 1;

CREATE TABLE qa.defects (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                text NOT NULL UNIQUE DEFAULT ('DEF-' || lpad(nextval('qa.defect_code_seq')::text, 4, '0')),
  title               text NOT NULL CHECK (length(btrim(title)) > 0),
  description         text NOT NULL DEFAULT '',
  feature             text NOT NULL CHECK (length(btrim(feature)) > 0),
  test_case_id        uuid REFERENCES qa.test_cases (id) ON DELETE SET NULL,
  execution_id        uuid REFERENCES qa.test_executions (id) ON DELETE SET NULL,
  preconditions       text NOT NULL DEFAULT '',
  steps_to_reproduce  text NOT NULL CHECK (length(btrim(steps_to_reproduce)) > 0),
  expected_result     text NOT NULL CHECK (length(btrim(expected_result)) > 0),
  actual_result       text NOT NULL CHECK (length(btrim(actual_result)) > 0),
  environment         text NOT NULL,
  severity            text NOT NULL CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
  priority            text NOT NULL CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
  status              text NOT NULL DEFAULT 'NEW' CHECK (status IN
                        ('NEW', 'ASSIGNED', 'OPEN', 'IN_PROGRESS', 'FIXED', 'RETEST', 'CLOSED', 'REOPENED')),
  assignee_id         uuid REFERENCES los.users (id),
  reporter_id         uuid NOT NULL REFERENCES los.users (id),
  closed_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT defects_assigned_chk CHECK (status <> 'ASSIGNED' OR assignee_id IS NOT NULL),
  CONSTRAINT defects_closed_chk CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL))
);
ALTER SEQUENCE qa.defect_code_seq OWNED BY qa.defects.code;
-- One active defect per test case: repeated failures link to it instead of creating duplicates.
CREATE UNIQUE INDEX defects_one_active_per_case_uq ON qa.defects (test_case_id)
  WHERE test_case_id IS NOT NULL AND status <> 'CLOSED';
CREATE INDEX defects_status_idx ON qa.defects (status, updated_at DESC);
CREATE INDEX defects_severity_idx ON qa.defects (severity);

-- Every failed execution linked to a defect (first and repeated failures).
CREATE TABLE qa.defect_executions (
  defect_id      uuid NOT NULL REFERENCES qa.defects (id) ON DELETE CASCADE,
  execution_id   uuid NOT NULL REFERENCES qa.test_executions (id) ON DELETE CASCADE,
  linked_by      uuid NOT NULL REFERENCES los.users (id),
  linked_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (defect_id, execution_id)
);
CREATE INDEX defect_executions_exec_idx ON qa.defect_executions (execution_id);

CREATE TABLE qa.defect_history (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  defect_id    uuid NOT NULL REFERENCES qa.defects (id) ON DELETE CASCADE,
  action       text NOT NULL,
  field        text,
  from_value   text,
  to_value     text,
  note         text,
  changed_by   uuid NOT NULL REFERENCES los.users (id),
  changed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX defect_history_defect_idx ON qa.defect_history (defect_id, id);

-- AI failure analyses. Suggestions only: they never change defect or execution status.
CREATE TABLE qa.ai_defect_analyses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  defect_id       uuid NOT NULL REFERENCES qa.defects (id) ON DELETE CASCADE,
  execution_id    uuid REFERENCES qa.test_executions (id) ON DELETE SET NULL,
  input           jsonb NOT NULL,
  status          text NOT NULL CHECK (status IN ('SUCCEEDED', 'FAILED')),
  output          jsonb,
  error_code      text,
  error_message   text,
  model           text,
  latency_ms      integer,
  created_by      uuid NOT NULL REFERENCES los.users (id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_defect_analyses_defect_idx ON qa.ai_defect_analyses (defect_id, created_at DESC);

-- Platform settings (e.g. controlled fault injection for regression demos).
CREATE TABLE qa.settings (
  key          text PRIMARY KEY,
  value        jsonb NOT NULL,
  updated_by   uuid REFERENCES los.users (id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE IF EXISTS qa.settings;
DROP TABLE IF EXISTS qa.ai_defect_analyses;
DROP TABLE IF EXISTS qa.defect_history;
DROP TABLE IF EXISTS qa.defect_executions;
DROP TABLE IF EXISTS qa.defects;
DROP SEQUENCE IF EXISTS qa.defect_code_seq;
DROP TABLE IF EXISTS qa.execution_logs;
DROP TABLE IF EXISTS qa.test_executions;
DROP SEQUENCE IF EXISTS qa.execution_code_seq;
DROP TABLE IF EXISTS qa.test_runs;
DROP SEQUENCE IF EXISTS qa.run_code_seq;
DROP TABLE IF EXISTS qa.test_case_revisions;
DROP TABLE IF EXISTS qa.test_cases;
DROP SEQUENCE IF EXISTS qa.test_case_code_seq;
DROP TABLE IF EXISTS qa.ai_generations;
DROP TABLE IF EXISTS qa.automation_scenarios;
DROP SCHEMA IF EXISTS qa;

-- Restore the original role constraint (fails if QA users still exist, by design).
DELETE FROM los.users WHERE role IN ('QA_ENGINEER', 'VIEWER')
  AND NOT EXISTS (SELECT 1 FROM los.loan_applications a WHERE a.applicant_id = los.users.id);
ALTER TABLE los.users DROP CONSTRAINT users_role_chk;
ALTER TABLE los.users ADD CONSTRAINT users_role_chk CHECK (role IN ('APPLICANT', 'ADMIN'));
