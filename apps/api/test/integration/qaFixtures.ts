import { bearer, type useIntegrationApp } from './harness.js';

export const testCaseInput = (patch: Record<string, unknown> = {}) => ({
  title: 'Reject loan amount below minimum',
  description: 'Boundary check on the minimum loan amount.',
  feature: 'Loan Application',
  objective: 'Verify the API rejects amounts below INR 10,000.',
  preconditions: 'Applicant is logged in.',
  steps: ['Open the new application form', 'Enter INR 9,999 as the amount', 'Submit the form'],
  testData: 'loanAmount = 9999',
  expectedResult: 'A validation error says the amount must be at least INR 10,000.',
  priority: 'HIGH',
  testType: 'BOUNDARY',
  automationEligible: true,
  scenarioKey: 'LOAN-VALID-001',
  ...patch,
});

export const defectInput = (patch: Record<string, unknown> = {}) => ({
  title: 'Minimum amount accepted',
  description: 'The minimum amount rule is not enforced.',
  feature: 'Loan Application',
  stepsToReproduce: '1. Log in\n2. Submit 9,999',
  expectedResult: 'Rejected with 400',
  actualResult: 'Accepted with 201',
  environment: 'test',
  severity: 'HIGH',
  priority: 'HIGH',
  ...patch,
});

type Api = ReturnType<typeof useIntegrationApp>['api'];

export function qaHelpers(api: Api) {
  async function createCase(token: string, patch: Record<string, unknown> = {}) {
    const res = await api()
      .post('/api/qa/test-cases')
      .set(bearer(token))
      .send(testCaseInput(patch));
    if (res.status !== 201) throw new Error(`create case failed: ${JSON.stringify(res.body)}`);
    return res.body.data as { id: string; code: string; version: number; status: string };
  }
  async function approvedCase(
    qaToken: string,
    adminToken: string,
    patch: Record<string, unknown> = {},
  ) {
    const tc = await createCase(qaToken, patch);
    const res = await api()
      .post(`/api/qa/test-cases/${tc.id}/approve`)
      .set(bearer(adminToken))
      .send({});
    if (res.status !== 200) throw new Error(`approve failed: ${JSON.stringify(res.body)}`);
    return res.body.data as { id: string; code: string; version: number; status: string };
  }
  async function failedExecution(token: string, testCaseId: string) {
    const start = await api()
      .post('/api/qa/executions/manual')
      .set(bearer(token))
      .send({ testCaseId });
    if (start.status !== 201) throw new Error(`start failed: ${JSON.stringify(start.body)}`);
    const res = await api()
      .post(`/api/qa/executions/${start.body.data.id}/result`)
      .set(bearer(token))
      .send({
        status: 'FAILED',
        actualResult: 'Amount accepted',
        errorMessage: 'Expected 400, got 201',
      });
    if (res.status !== 200) throw new Error(`record failed: ${JSON.stringify(res.body)}`);
    return res.body.data as { id: string; code: string; status: string };
  }
  return { createCase, approvedCase, failedExecution };
}
