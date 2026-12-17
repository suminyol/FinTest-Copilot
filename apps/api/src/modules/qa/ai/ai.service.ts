import type pg from 'pg';
import { z } from 'zod';
import { AppError } from '../../../lib/errors.js';
import type { AuthUser } from '../../los/auth/types.js';
import { getDefect } from '../defects/defects.service.js';
import { getExecution } from '../executions/executions.service.js';
import { SCENARIOS } from '../registry/scenarios.js';
import { TEST_TYPES } from '../schemas.js';
import { findTestCase } from '../testCases/testCases.service.js';
import type { AiClient } from './aiClient.js';

const text = (max: number) => z.string().trim().max(max);

export const generateSchema = z.strictObject({
  featureName: z.string().trim().min(1, 'Feature name is required').max(200),
  description: text(8000).default(''),
  userStory: text(8000).default(''),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(4000)).max(40).default([]),
  businessRules: z.array(z.string().trim().min(1).max(4000)).max(40).default([]),
  testingTypes: z.array(z.enum(TEST_TYPES)).max(7).default([]),
  maxCases: z.number().int().min(1).max(25).default(10),
});
export type GenerateInput = z.infer<typeof generateSchema>;

interface AiTestCase {
  id: string;
  title: string;
  objective: string;
  preconditions: string;
  steps: string[];
  test_data: string;
  expected_result: string;
  priority: string;
  test_type: string;
  scenario_type: string;
  automation_eligible: boolean;
  scenario_key: string | null;
  traces_to: string[];
}
interface AiGenerateResponse {
  status: 'SUCCEEDED' | 'INSUFFICIENT_REQUIREMENTS';
  test_cases: AiTestCase[];
  missing_information: string[];
  regression_suggestions: string[];
  discarded: { id: string; title: string; reason: string }[];
  model: string | null;
  latency_ms: number;
}

const toCase = (c: AiTestCase) => ({
  ref: c.id,
  title: c.title,
  objective: c.objective,
  preconditions: c.preconditions,
  steps: c.steps,
  testData: c.test_data,
  expectedResult: c.expected_result,
  priority: c.priority,
  testType: c.test_type,
  scenarioType: c.scenario_type,
  automationEligible: c.automation_eligible,
  scenarioKey: c.scenario_key,
  tracesTo: c.traces_to,
});

/**
 * Asks the AI service for draft test cases and records the attempt. Nothing
 * is saved as a test case here: the user reviews the suggestions and saves
 * the ones they want, which then start as DRAFT and need approval.
 */
export async function generateTestCases(
  pool: pg.Pool,
  ai: AiClient,
  user: AuthUser,
  input: GenerateInput,
) {
  const started = Date.now();
  const request = {
    feature_name: input.featureName,
    description: input.description,
    user_story: input.userStory,
    acceptance_criteria: input.acceptanceCriteria,
    business_rules: input.businessRules,
    testing_types: input.testingTypes,
    max_cases: input.maxCases,
    available_scenarios: SCENARIOS.map((s) => ({
      key: s.key,
      title: s.title,
      description: s.description,
    })),
  };
  try {
    const out = await ai.post<AiGenerateResponse>('/v1/test-cases/generate', request);
    const output = {
      testCases: out.test_cases.map(toCase),
      missingInformation: out.missing_information,
      regressionSuggestions: out.regression_suggestions,
      discarded: out.discarded,
    };
    const { rows } = await pool.query<{ id: string; created_at: Date }>(
      `INSERT INTO qa.ai_generations (feature, input, status, output, model, latency_ms, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
      [
        input.featureName,
        JSON.stringify(input),
        out.status,
        JSON.stringify(output),
        out.model,
        out.latency_ms,
        user.id,
      ],
    );
    return {
      id: rows[0]!.id,
      status: out.status,
      model: out.model,
      feature: input.featureName,
      ...output,
    };
  } catch (err) {
    const e =
      err instanceof AppError ? err : new AppError(502, 'AI_SERVICE_ERROR', 'AI generation failed');
    await pool.query(
      `INSERT INTO qa.ai_generations (feature, input, status, error_code, error_message, latency_ms, created_by)
       VALUES ($1, $2, 'FAILED', $3, $4, $5, $6)`,
      [input.featureName, JSON.stringify(input), e.code, e.message, Date.now() - started, user.id],
    );
    throw e;
  }
}

export async function listGenerations(pool: pg.Pool, limit = 30) {
  const { rows } = await pool.query(
    `SELECT g.id, g.feature, g.status, g.model, g.error_code AS "errorCode", g.error_message AS "errorMessage",
            g.latency_ms AS "latencyMs", g.created_at AS "createdAt",
            jsonb_array_length(coalesce(g.output -> 'testCases', '[]')) AS "suggestedCount",
            (SELECT count(*)::int FROM qa.test_cases tc WHERE tc.generation_id = g.id) AS "savedCount",
            json_build_object('id', u.id, 'fullName', u.full_name) AS "createdBy"
       FROM qa.ai_generations g JOIN los.users u ON u.id = g.created_by
      ORDER BY g.created_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function getGeneration(pool: pg.Pool, id: string) {
  const { rows } = await pool.query(
    `SELECT g.id, g.feature, g.input, g.status, g.output, g.model, g.error_code AS "errorCode",
            g.error_message AS "errorMessage", g.latency_ms AS "latencyMs", g.created_at AS "createdAt",
            coalesce((SELECT json_agg(json_build_object('id', tc.id, 'code', tc.code, 'title', tc.title, 'status', tc.status))
                        FROM qa.test_cases tc WHERE tc.generation_id = g.id), '[]') AS "savedTestCases"
       FROM qa.ai_generations g WHERE g.id = $1`,
    [id],
  );
  if (!rows[0]) throw new AppError(404, 'GENERATION_NOT_FOUND', 'Generation not found');
  return rows[0];
}

interface AiAnalysis {
  failure_summary: string;
  possible_root_causes: string[];
  suggested_debugging_steps: string[];
  suggested_severity: string;
  recommended_action: string;
  disclaimer: string;
  input_warnings: string[];
  model: string | null;
  latency_ms: number;
}

const HTTP_STATUS =
  /\b(?:status(?: code)?|HTTP)[:\s]+([1-5]\d{2})\b|\b[Rr]eceived:\s*([1-5]\d{2})\b/;

/**
 * Requests an AI analysis of a defect's failure. The analysis is stored as a
 * suggestion; it never changes the defect, its status or any execution.
 */
export async function analyzeDefect(
  pool: pg.Pool,
  ai: AiClient,
  user: AuthUser,
  defectId: string,
  executionId?: string,
) {
  const defect = await getDefect(pool, defectId);
  const linkedId =
    executionId ?? defect.executionId ?? (defect.executions[0] as { id?: string } | undefined)?.id;
  if (executionId && !defect.executions.some((e: { id: string }) => e.id === executionId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'The execution is not linked to this defect');
  }
  const execution = linkedId ? await getExecution(pool, linkedId) : null;
  const testCase = defect.testCase ? await findTestCase(pool, defect.testCase.id) : null;
  const logs = execution
    ? execution.logs
        .map((l: { level: string; message: string }) => `[${l.level}] ${l.message}`)
        .join('\n')
    : '';
  const errorText = execution?.errorMessage ?? '';
  const statusMatch = HTTP_STATUS.exec(errorText);

  const input = {
    test_case_id: testCase?.code ?? defect.code,
    test_case_title: testCase?.title ?? defect.title,
    description: [defect.title, defect.description].filter(Boolean).join('\n'),
    steps:
      testCase?.steps ??
      defect.stepsToReproduce
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 50),
    expected_result: execution?.expectedResult ?? defect.expectedResult,
    actual_result: execution?.actualResult ?? defect.actualResult,
    error_message: errorText,
    logs,
    http_status: statusMatch ? Number(statusMatch[1] ?? statusMatch[2]) : null,
    context: [
      `Feature: ${defect.feature}`,
      `Environment: ${defect.environment}`,
      execution
        ? `Execution ${execution.code} (${execution.executionType}${execution.scenarioKey ? `, ${execution.scenarioKey}` : ''})`
        : null,
      `Reported severity: ${defect.severity}`,
    ]
      .filter(Boolean)
      .join('\n'),
  };

  const started = Date.now();
  try {
    const out = await ai.post<AiAnalysis>('/v1/defects/analyze', input);
    const output = {
      failure_summary: out.failure_summary,
      possible_root_causes: out.possible_root_causes,
      suggested_debugging_steps: out.suggested_debugging_steps,
      suggested_severity: out.suggested_severity,
      recommended_action: out.recommended_action,
      disclaimer: out.disclaimer,
      input_warnings: out.input_warnings,
    };
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO qa.ai_defect_analyses (defect_id, execution_id, input, status, output, model, latency_ms, created_by)
       VALUES ($1, $2, $3, 'SUCCEEDED', $4, $5, $6, $7) RETURNING id`,
      [
        defectId,
        execution?.id ?? null,
        JSON.stringify(input),
        JSON.stringify(output),
        out.model,
        out.latency_ms,
        user.id,
      ],
    );
    return (await listAnalyses(pool, defectId)).find((a) => a.id === rows[0]!.id)!;
  } catch (err) {
    const e =
      err instanceof AppError ? err : new AppError(502, 'AI_SERVICE_ERROR', 'AI analysis failed');
    await pool.query(
      `INSERT INTO qa.ai_defect_analyses (defect_id, execution_id, input, status, error_code, error_message, latency_ms, created_by)
       VALUES ($1, $2, $3, 'FAILED', $4, $5, $6, $7)`,
      [
        defectId,
        execution?.id ?? null,
        JSON.stringify(input),
        e.code,
        e.message,
        Date.now() - started,
        user.id,
      ],
    );
    throw e;
  }
}

export async function listAnalyses(pool: pg.Pool, defectId: string) {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT a.id, a.status, a.output, a.model, a.error_code AS "errorCode", a.error_message AS "errorMessage",
            a.latency_ms AS "latencyMs", a.created_at AS "createdAt", e.code AS "executionCode",
            json_build_object('id', u.id, 'fullName', u.full_name) AS "createdBy"
       FROM qa.ai_defect_analyses a
       JOIN los.users u ON u.id = a.created_by
       LEFT JOIN qa.test_executions e ON e.id = a.execution_id
      WHERE a.defect_id = $1 ORDER BY a.created_at DESC`,
    [defectId],
  );
  return rows;
}
