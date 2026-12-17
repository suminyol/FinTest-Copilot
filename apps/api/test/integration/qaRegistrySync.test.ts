import { describe, expect, it } from 'vitest';
import { SCENARIOS, syncScenarios } from '../../src/modules/qa/registry/scenarios.js';
import { useIntegrationApp } from './harness.js';

const h = useIntegrationApp();

const STALE_KEY = 'OLD-STALE-999';

async function registry() {
  const { rows } = await h.pool.query<{
    key: string;
    title: string;
    description: string;
    feature: string;
    layer: string;
    spec_file: string;
    is_active: boolean;
  }>(
    'SELECT key, title, description, feature, layer, spec_file, is_active FROM qa.automation_scenarios ORDER BY key',
  );
  return rows;
}

describe('Automation registry synchronisation', () => {
  it('upserts every allowlisted scenario, restores edited rows and deactivates unknown keys', async () => {
    await h.pool.query(
      `INSERT INTO qa.automation_scenarios (key, title, description, feature, layer, spec_file, is_active)
       VALUES ($1, 'Removed scenario', 'No longer in the registry', 'Legacy', 'API', 'tests/api/old.spec.ts', true)
       ON CONFLICT (key) DO UPDATE SET is_active = true`,
      [STALE_KEY],
    );
    const edited = SCENARIOS[0]!;
    await h.pool.query(
      `UPDATE qa.automation_scenarios SET title = 'tampered', spec_file = 'x', is_active = false WHERE key = $1`,
      [edited.key],
    );

    try {
      expect(await syncScenarios(h.pool)).toBe(SCENARIOS.length);

      const rows = await registry();
      const byKey = new Map(rows.map((r) => [r.key, r]));
      for (const s of SCENARIOS) {
        expect(byKey.get(s.key)).toEqual({
          key: s.key,
          title: s.title,
          description: s.description,
          feature: s.feature,
          layer: s.layer,
          spec_file: s.specFile,
          is_active: true,
        });
      }
      // Unknown keys are kept for history (test cases may reference them) but made inactive.
      expect(byKey.get(STALE_KEY)?.is_active).toBe(false);
      expect(rows.filter((r) => r.is_active)).toHaveLength(SCENARIOS.length);

      // Idempotent: a second sync changes nothing.
      expect(await syncScenarios(h.pool)).toBe(SCENARIOS.length);
      expect(await registry()).toEqual(rows);
    } finally {
      await h.pool.query('DELETE FROM qa.automation_scenarios WHERE key = $1', [STALE_KEY]);
    }
  });
});
