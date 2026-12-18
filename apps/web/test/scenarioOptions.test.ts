import { describe, expect, it } from 'vitest';
import { groupScenarioOptions } from '../src/lib/scenarioOptions';

const s = (key: string, feature: string) => ({ key, feature, title: key, layer: 'API' as const });
const ALL = [
  s('AUTH-LOGIN-001', 'Authentication'),
  s('LOAN-API-001', 'Loan Application'),
  s('LOAN-API-002', 'Loan Application'),
  s('LOAN-ELIG-002', 'Loan Eligibility'),
];
const keys = (g: { label: string; options: { key: string }[] }[]) =>
  g.map((x) => [x.label, x.options.map((o) => o.key)]);

describe('groupScenarioOptions', () => {
  it('lists the matching feature first and every other scenario after it', () => {
    const r = groupScenarioOptions(ALL, 'Loan Application');
    expect(r.matched).toBe(true);
    expect(keys(r.groups)).toEqual([
      ['Loan Application', ['LOAN-API-001', 'LOAN-API-002']],
      ['Authentication', ['AUTH-LOGIN-001']],
      ['Loan Eligibility', ['LOAN-ELIG-002']],
    ]);
  });

  it('ignores letter case and extra spaces in the feature name', () => {
    for (const typed of ['loan application', '  Loan   APPLICATION ', 'LOAN APPLICATION']) {
      const r = groupScenarioOptions(ALL, typed);
      expect(r.matched).toBe(true);
      expect(r.groups[0]!.options.map((o) => o.key)).toEqual(['LOAN-API-001', 'LOAN-API-002']);
    }
  });

  it('still offers every scenario, grouped by feature, when nothing matches', () => {
    const r = groupScenarioOptions(ALL, 'Loan tenure');
    expect(r.matched).toBe(false);
    expect(r.groups.flatMap((g) => g.options.map((o) => o.key)).sort()).toEqual(
      ALL.map((x) => x.key).sort(),
    );
  });

  it('shows everything without a mismatch hint when the feature is empty', () => {
    const r = groupScenarioOptions(ALL, '   ');
    expect(r.matched).toBe(true);
    expect(r.groups.flatMap((g) => g.options)).toHaveLength(ALL.length);
  });

  it('returns no groups when the registry is empty', () => {
    expect(groupScenarioOptions([], 'Loan Application')).toEqual({ groups: [], matched: false });
  });
});
