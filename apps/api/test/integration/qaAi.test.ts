import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAiClient, type AiClient } from '../../src/modules/qa/ai/aiClient.js';
import { bearer, useIntegrationApp } from './harness.js';
import { defectInput, qaHelpers } from './qaFixtures.js';

/** A stand-in for the Python service: records requests and replies with whatever the test queues. */
const received: { path: string; token: string | undefined; body: Record<string, unknown> }[] = [];
const replies: { status: number; body: unknown; headers?: Record<string, string> }[] = [];
let server: Server;
let real: AiClient;
const ai: AiClient = {
  enabled: true,
  health: () => real.health(),
  post: (path, body) => real.post(path, body),
};

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    if (req.url === '/health') {
      res.setHeader('content-type', 'application/json');
      return res.end(
        JSON.stringify({
          status: 'ok',
          llmConfigured: true,
          provider: 'groq',
          model: 'stub-model',
        }),
      );
    }
    received.push({
      path: req.url!,
      token: req.headers['x-internal-token'] as string,
      body: JSON.parse(await readBody(req)),
    });
    const reply = replies.shift() ?? { status: 500, body: {} };
    res.writeHead(reply.status, { 'content-type': 'application/json', ...reply.headers });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  real = createAiClient({
    baseUrl: `http://127.0.0.1:${port}`,
    token: 'stub-internal-token',
    timeoutMs: 2000,
  });
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const h = useIntegrationApp({ ai });
const { api } = h;
const qa = qaHelpers(api);

let admin: { token: string; user: { id: string } };
let engineer: { token: string; user: { id: string } };
let viewer: { token: string; user: { id: string } };
beforeEach(async () => {
  received.length = 0;
  replies.length = 0;
  admin = await h.createAdmin();
  engineer = await h.createStaff('QA_ENGINEER');
  viewer = await h.createStaff('VIEWER');
});

const generateBody = {
  featureName: 'Loan amount validation',
  description: 'Applicants request a personal loan.',
  acceptanceCriteria: ['Amounts below INR 10,000 are rejected'],
  businessRules: ['Loan amount must be between INR 10,000 and INR 1,000,000'],
  testingTypes: ['BOUNDARY'],
};

const aiCase = {
  id: 'GEN-001',
  title: 'Reject INR 9,999',
  objective: 'Verify the minimum boundary',
  preconditions: 'Applicant is logged in',
  steps: ['Open the form', 'Enter 9999', 'Submit'],
  test_data: 'loanAmount = 9999',
  expected_result: 'Minimum amount error',
  priority: 'HIGH',
  test_type: 'BOUNDARY',
  scenario_type: 'BOUNDARY',
  automation_eligible: true,
  scenario_key: 'LOAN-VALID-001',
  traces_to: ['AC-1'],
};

describe('AI test case generation', () => {
  it('reports AI status', async () => {
    const res = await api().get('/api/qa/ai/status').set(bearer(viewer.token)).expect(200);
    expect(res.body.data).toEqual({
      enabled: true,
      reachable: true,
      llmConfigured: true,
      provider: 'groq',
      model: 'stub-model',
    });
  });

  it('sends requirements plus the allowlisted registry, records the generation, and saves nothing automatically', async () => {
    replies.push({
      status: 200,
      body: {
        status: 'SUCCEEDED',
        test_cases: [aiCase],
        missing_information: [],
        regression_suggestions: ['Re-run LOAN-API-001'],
        discarded: [],
        model: 'stub-model',
        latency_ms: 42,
      },
    });
    const res = await api()
      .post('/api/qa/ai/generate')
      .set(bearer(engineer.token))
      .send(generateBody)
      .expect(201);
    expect(received[0]!.path).toBe('/v1/test-cases/generate');
    expect(received[0]!.token).toBe('stub-internal-token');
    expect(received[0]!.body).toMatchObject({
      feature_name: 'Loan amount validation',
      acceptance_criteria: generateBody.acceptanceCriteria,
    });
    expect((received[0]!.body.available_scenarios as unknown[]).length).toBe(30);
    expect(res.body.data).toMatchObject({
      status: 'SUCCEEDED',
      model: 'stub-model',
      testCases: [{ ref: 'GEN-001', scenarioKey: 'LOAN-VALID-001', tracesTo: ['AC-1'] }],
    });
    expect(await h.count('qa.test_cases')).toBe(0);
    expect(await h.count('qa.ai_generations')).toBe(1);

    // Saving a suggestion creates an AI-sourced DRAFT that still needs admin approval.
    const c = res.body.data.testCases[0];
    const saved = await api()
      .post('/api/qa/test-cases')
      .set(bearer(engineer.token))
      .send({
        title: c.title,
        feature: 'Loan Application',
        objective: c.objective,
        preconditions: c.preconditions,
        steps: c.steps,
        testData: c.testData,
        expectedResult: c.expectedResult,
        priority: c.priority,
        testType: c.testType,
        automationEligible: c.automationEligible,
        scenarioKey: c.scenarioKey,
        generationId: res.body.data.id,
      })
      .expect(201);
    expect(saved.body.data).toMatchObject({
      status: 'DRAFT',
      source: 'AI',
      generationId: res.body.data.id,
    });
    await api()
      .post('/api/qa/executions/manual')
      .set(bearer(engineer.token))
      .send({ testCaseId: saved.body.data.id })
      .expect(409);

    const gen = await api()
      .get(`/api/qa/ai/generations/${res.body.data.id}`)
      .set(bearer(engineer.token))
      .expect(200);
    expect(gen.body.data.savedTestCases).toHaveLength(1);
  });

  it('records failures and passes through rate limits', async () => {
    replies.push({
      status: 429,
      body: { error: { code: 'LLM_RATE_LIMITED', message: 'Try again shortly' } },
      headers: { 'retry-after': '20' },
    });
    const res = await api()
      .post('/api/qa/ai/generate')
      .set(bearer(engineer.token))
      .send(generateBody)
      .expect(429);
    expect(res.body.error.code).toBe('LLM_RATE_LIMITED');
    const { rows } = await h.pool.query('SELECT status, error_code FROM qa.ai_generations');
    expect(rows).toEqual([{ status: 'FAILED', error_code: 'LLM_RATE_LIMITED' }]);
  });

  it('maps an unknown upstream failure to 502', async () => {
    replies.push({ status: 500, body: 'oops' });
    const res = await api()
      .post('/api/qa/ai/generate')
      .set(bearer(engineer.token))
      .send(generateBody)
      .expect(502);
    expect(res.body.error.code).toBe('AI_SERVICE_ERROR');
  });

  it('is not available to viewers', async () => {
    await api()
      .post('/api/qa/ai/generate')
      .set(bearer(viewer.token))
      .send(generateBody)
      .expect(403);
  });
});

describe('AI defect analysis', () => {
  const analysis = {
    failure_summary: 'Boundary accepts 649',
    possible_root_causes: ['Off-by-one comparison'],
    suggested_debugging_steps: ['Check the comparison'],
    suggested_severity: 'CRITICAL',
    recommended_action: 'Fix and re-run',
    disclaimer: 'Suggestions only',
    input_warnings: [],
    model: 'stub-model',
    latency_ms: 10,
  };

  it('sends execution evidence, stores a suggestion and changes nothing else', async () => {
    const tc = await qa.approvedCase(engineer.token, admin.token);
    const exe = await qa.failedExecution(engineer.token, tc.id);
    const defect = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput({ executionId: exe.id, severity: 'LOW', priority: 'LOW' }))
      .expect(201);
    replies.push({ status: 200, body: analysis });

    const res = await api()
      .post(`/api/qa/defects/${defect.body.data.id}/analyze`)
      .set(bearer(engineer.token))
      .send({})
      .expect(201);
    expect(res.body.data).toMatchObject({
      status: 'SUCCEEDED',
      model: 'stub-model',
      output: { suggested_severity: 'CRITICAL' },
      executionCode: exe.code,
    });
    expect(received[0]!.body).toMatchObject({
      test_case_id: tc.code,
      expected_result: expect.any(String),
      actual_result: 'Amount accepted',
      error_message: 'Expected 400, got 201',
      logs: expect.stringContaining('Result recorded as FAILED'),
    });

    // The suggestion never changes the defect or the execution.
    const after = await api()
      .get(`/api/qa/defects/${defect.body.data.id}`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(after.body.data).toMatchObject({ status: 'NEW', severity: 'LOW' });
    const exeAfter = await api()
      .get(`/api/qa/executions/${exe.id}`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(exeAfter.body.data.status).toBe('FAILED');

    const list = await api()
      .get(`/api/qa/defects/${defect.body.data.id}/analyses`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    await api()
      .post(`/api/qa/defects/${defect.body.data.id}/analyze`)
      .set(bearer(viewer.token))
      .send({})
      .expect(403);
  });

  it('records a failed analysis attempt', async () => {
    const d = await api()
      .post('/api/qa/defects')
      .set(bearer(engineer.token))
      .send(defectInput())
      .expect(201);
    replies.push({
      status: 503,
      body: { error: { code: 'LLM_NOT_CONFIGURED', message: 'No key' } },
    });
    await api()
      .post(`/api/qa/defects/${d.body.data.id}/analyze`)
      .set(bearer(engineer.token))
      .send({})
      .expect(503);
    const list = await api()
      .get(`/api/qa/defects/${d.body.data.id}/analyses`)
      .set(bearer(engineer.token))
      .expect(200);
    expect(list.body.data[0]).toMatchObject({ status: 'FAILED', errorCode: 'LLM_NOT_CONFIGURED' });
  });
});

describe('AI disabled', () => {
  it('returns 503 when the service is not configured', async () => {
    const off = createAiClient({ baseUrl: '', token: '', timeoutMs: 1000 });
    await expect(off.post('/v1/x', {})).rejects.toMatchObject({
      status: 503,
      code: 'AI_NOT_CONFIGURED',
    });
    expect(await off.health()).toMatchObject({ reachable: false });
  });
});
