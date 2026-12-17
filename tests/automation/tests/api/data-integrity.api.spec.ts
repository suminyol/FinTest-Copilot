import { expect, test } from '../../src/fixtures/index.js';
import { idempotencyKey } from '../../src/data/factories.js';

test.describe('Database integrity', () => {
  test(
    'database integrity checks pass',
    { tag: '@DB-INTEG-001' },
    async ({ api, approvedLoan, qaEngineer }) => {
      // Generate fresh activity, then validate the whole (test) database read-only.
      const { applicant, id } = approvedLoan;
      expect((await api.pay(applicant.token, id, 1, idempotencyKey())).status()).toBe(201);

      const res = await api.dbIntegrity(qaEngineer.token);
      expect(res.status()).toBe(200);
      const report = (await res.json()).data as {
        passed: boolean;
        checks: { key: string; passed: boolean; violationCount: number; sample: unknown[] }[];
      };
      expect(report.checks.length).toBeGreaterThanOrEqual(10);
      const failures = report.checks.filter((c) => !c.passed);
      expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
      expect(report.passed).toBe(true);
    },
  );
});
