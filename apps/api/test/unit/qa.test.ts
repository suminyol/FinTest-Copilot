import { describe, expect, it } from 'vitest';
import { evaluateEligibility } from '../../src/modules/los/domain/eligibility.js';
import { can, permissionsFor } from '../../src/modules/qa/permissions.js';
import { csvCell } from '../../src/modules/qa/reports/reports.service.js';
import { getScenario, SCENARIOS } from '../../src/modules/qa/registry/scenarios.js';
import { FAULT_FLAGS } from '../../src/modules/qa/faults.js';

const input = {
  dateOfBirth: '1990-01-01',
  monthlyIncome: 100_000,
  existingMonthlyEmi: 0,
  creditScore: 649,
  loanAmount: 100_000,
  tenureMonths: 24,
};

describe('eligibility overrides (fault injection hook)', () => {
  it('uses the business rule by default', () => {
    expect(evaluateEligibility(input, '2026-01-01').status).toBe('NOT_ELIGIBLE');
  });
  it('applies an overridden minimum credit score', () => {
    expect(evaluateEligibility(input, '2026-01-01', { minCreditScore: 649 }).status).toBe(
      'ELIGIBLE',
    );
  });
});

describe('RBAC matrix', () => {
  it('gives applicants no QA permissions', () => {
    expect(permissionsFor('APPLICANT')).toEqual([]);
  });
  it('limits viewers to reading', () => {
    expect(permissionsFor('VIEWER')).toEqual(['qa:read', 'reports:read']);
  });
  it('reserves approvals, settings and users for admins', () => {
    for (const p of ['testcases:review', 'settings:manage', 'users:manage'] as const) {
      expect(can('ADMIN', p)).toBe(true);
      expect(can('QA_ENGINEER', p)).toBe(false);
    }
  });
  it('lets QA engineers write test cases, run tests, manage defects and use AI', () => {
    for (const p of ['testcases:write', 'executions:run', 'defects:write', 'ai:use'] as const) {
      expect(can('QA_ENGINEER', p)).toBe(true);
    }
  });
});

describe('csvCell', () => {
  it('quotes and doubles quotes', () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
  });
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx'])('neutralises formula-like value %j', (v) => {
    expect(csvCell(v).startsWith(`"'`)).toBe(true);
  });
  it('renders null as empty', () => {
    expect(csvCell(null)).toBe('""');
  });
});

describe('automation registry', () => {
  it('has unique, well-formed keys', () => {
    const keys = SCENARIOS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[A-Z]+-[A-Z]+-\d{3}$/);
  });
  it('only resolves allowlisted keys', () => {
    expect(getScenario('AUTH-LOGIN-001')?.layer).toBe('UI');
    expect(getScenario('AUTH-LOGIN-999')).toBeUndefined();
    expect(getScenario('.*')).toBeUndefined();
  });
  it('has a detecting scenario for every fault flag', () => {
    for (const flag of Object.values(FAULT_FLAGS)) {
      for (const key of flag.detectedBy) expect(getScenario(key)).toBeDefined();
    }
  });
});
