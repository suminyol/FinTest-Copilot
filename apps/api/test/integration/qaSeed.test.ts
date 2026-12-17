import { describe, expect, it } from 'vitest';
import { seedQa } from '../../src/db/seedQa.js';
import type { AuthUser } from '../../src/modules/los/auth/types.js';
import { useIntegrationApp } from './harness.js';

const t = useIntegrationApp();

async function staff(): Promise<{ admin: AuthUser; engineer: AuthUser }> {
  const a = await t.createAdmin();
  const e = await t.createStaff('QA_ENGINEER');
  const user = async (id: string) =>
    (
      await t.pool.query<AuthUser>(
        `SELECT id, email, full_name AS "fullName", role FROM los.users WHERE id = $1`,
        [id],
      )
    ).rows[0]!;
  return { admin: await user(a.user.id), engineer: await user(e.user.id) };
}

const manualTitles = async () =>
  (
    await t.pool.query<{ title: string; status: string }>(
      `SELECT title, status FROM qa.test_cases WHERE source = 'MANUAL' ORDER BY title`,
    )
  ).rows;

describe('QA seed', () => {
  it('creates the catalogue once, then adds nothing on a second run', async () => {
    const { admin, engineer } = await staff();
    const first = await seedQa(t.pool, admin, engineer, () => {});
    expect(first.created).toBeGreaterThan(30);
    expect(first.created).toBe(first.total);
    const afterFirst = await manualTitles();
    expect(afterFirst).toHaveLength(first.total);

    const second = await seedQa(t.pool, admin, engineer, () => {});
    expect(second.created).toBe(0);
    expect(await manualTitles()).toEqual(afterFirst);
  });

  it('completes a partial catalogue (an interrupted first run) without touching other cases', async () => {
    const { admin, engineer } = await staff();
    const full = await seedQa(t.pool, admin, engineer, () => {});
    const expected = await manualTitles();

    // Simulate a first run that stopped after 5 cases, plus a case saved from an AI
    // suggestion that happens to have the same title as one of the missing cases.
    const sixth = (
      await t.pool.query<{ title: string }>(
        `SELECT title FROM qa.test_cases ORDER BY code OFFSET 5 LIMIT 1`,
      )
    ).rows[0]!.title;
    await t.pool.query(
      `INSERT INTO qa.test_cases (code, title, description, feature, objective, preconditions, steps, test_data,
         expected_result, priority, test_type, source, created_by)
       SELECT 'TC-9999', title, description, feature, objective, preconditions, steps, test_data,
         expected_result, priority, test_type, 'AI', created_by FROM qa.test_cases WHERE title = $1`,
      [sixth],
    );
    const seeded = `SELECT id FROM qa.test_cases WHERE source = 'MANUAL' ORDER BY code OFFSET 5`;
    await t.pool.query(`DELETE FROM qa.test_case_revisions WHERE test_case_id IN (${seeded})`);
    await t.pool.query(`DELETE FROM qa.test_cases WHERE id IN (${seeded})`);

    const run = await seedQa(t.pool, admin, engineer, () => {});
    expect(run.created).toBe(full.total - 5);
    expect(await manualTitles()).toEqual(expected);
    // The AI case is left alone, and its namesake seeded case was still added back.
    const ai = await t.pool.query(`SELECT code FROM qa.test_cases WHERE source = 'AI'`);
    expect(ai.rows).toEqual([{ code: 'TC-9999' }]);
  });
});
