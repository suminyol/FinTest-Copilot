import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../../src/modules/qa/registry/scenarios.js';
import { AUTOMATION_DIR } from '../../src/modules/qa/runs/paths.js';
import { mapStatus, parseResults, stripAnsi } from '../../src/modules/qa/runs/playwrightResults.js';
import { buildChildEnv, buildGrep } from '../../src/modules/qa/runs/runner.service.js';
import { createArtifactSigner, withStorageShim } from '../../src/modules/qa/runs/artifacts.js';

function specFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? specFiles(path.join(dir, e.name))
      : e.name.endsWith('.spec.ts')
        ? [path.join(dir, e.name)]
        : [],
  );
}

describe('automation registry <-> Playwright specs', () => {
  const files = specFiles(path.join(AUTOMATION_DIR, 'tests'));
  const tags = files.flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/tag: '@([A-Z]+-[A-Z]+-\d{3})'/g)].map((m) => ({
      key: m[1]!,
      file: path.relative(AUTOMATION_DIR, f).split(path.sep).join('/'),
    })),
  );

  it('implements every registry scenario exactly once, in the registered spec file', () => {
    for (const s of SCENARIOS) {
      const found = tags.filter((t) => t.key === s.key);
      expect(found, s.key).toHaveLength(1);
      expect(found[0]!.file, s.key).toBe(s.specFile);
    }
  });

  it('has no tagged test that is missing from the registry', () => {
    const keys = new Set(SCENARIOS.map((s) => s.key));
    expect(tags.filter((t) => !keys.has(t.key))).toEqual([]);
  });
});

describe('buildGrep', () => {
  it('matches exactly the requested tags', () => {
    const re = new RegExp(buildGrep(['AUTH-LOGIN-001', 'LOAN-API-001']));
    expect(re.test('login with valid credentials @AUTH-LOGIN-001')).toBe(true);
    expect(re.test('x @LOAN-API-001')).toBe(true);
    expect(re.test('x @AUTH-LOGIN-002')).toBe(false);
  });
  it.each([['.*'], ['AUTH-LOGIN-999'], ['AUTH-LOGIN-001|.*'], ['$(rm -rf /)']])(
    'refuses %s',
    (bad) => {
      expect(() => buildGrep([bad])).toThrow(/non-allowlisted/);
    },
  );
  it('refuses an empty selection', () => {
    expect(() => buildGrep([])).toThrow();
  });
});

describe('buildChildEnv', () => {
  it('passes only allowlisted variables to the test process', () => {
    const env = buildChildEnv(
      {
        PATH: '/bin',
        DATABASE_URL: 'postgres://secret',
        JWT_SECRET: 'x'.repeat(40),
        GROQ_API_KEY: 'gsk_x',
        AI_SERVICE_TOKEN: 't',
        SEED_USER_PASSWORD: 'Demo1234',
        E2E_QA_EMAIL: 'qa@x.test',
      },
      { E2E_BASE_URL: 'http://web' },
    );
    expect(env).toEqual({
      PATH: '/bin',
      E2E_QA_EMAIL: 'qa@x.test',
      E2E_ADMIN_PASSWORD: 'Demo1234',
      E2E_QA_PASSWORD: 'Demo1234',
      E2E_BASE_URL: 'http://web',
    });
  });
});

describe('parseResults', () => {
  const root = '/tmp/runs/RUN-0001';
  const report = {
    suites: [
      {
        suites: [
          {
            specs: [
              {
                title: 'passing',
                tags: ['@AUTH-LOGIN-001'],
                tests: [
                  {
                    projectName: 'ui',
                    status: 'expected',
                    results: [
                      {
                        status: 'passed',
                        startTime: '2026-12-17T08:00:00.000Z',
                        duration: 1500.4,
                        attachments: [],
                      },
                    ],
                  },
                ],
              },
              {
                title: 'failing',
                tags: ['@LOAN-API-001'],
                tests: [
                  {
                    projectName: 'api',
                    status: 'unexpected',
                    results: [
                      {
                        status: 'failed',
                        startTime: '2026-12-17T08:00:01.000Z',
                        duration: 200,
                        errors: [
                          { message: '\u001b[31mExpected 400\u001b[39m', stack: 'Error: x\n at y' },
                        ],
                        stdout: [{ text: 'hello\n' }],
                        attachments: [
                          {
                            name: 'screenshot',
                            path: `${root}/test-results/a/test-failed-1.png`,
                            contentType: 'image/png',
                          },
                          {
                            name: 'trace',
                            path: `${root}/test-results/a/trace.zip`,
                            contentType: 'application/zip',
                          },
                          { name: 'leak', path: '/etc/passwd', contentType: 'text/plain' },
                        ],
                      },
                    ],
                  },
                ],
              },
              {
                title: 'timed out',
                tags: ['@REPAY-API-001'],
                tests: [
                  {
                    projectName: 'api',
                    status: 'unexpected',
                    results: [
                      {
                        status: 'timedOut',
                        startTime: '2026-12-17T08:00:02.000Z',
                        duration: 30000,
                      },
                    ],
                  },
                ],
              },
              {
                title: 'skipped',
                tags: ['@REPAY-API-002'],
                tests: [
                  {
                    projectName: 'api',
                    status: 'skipped',
                    results: [
                      { status: 'skipped', startTime: '2026-12-17T08:00:03.000Z', duration: 0 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  it('maps Playwright statuses without inventing results', () => {
    const r = parseResults(report, root);
    expect([...r.keys()].sort()).toEqual([
      'AUTH-LOGIN-001',
      'LOAN-API-001',
      'REPAY-API-001',
      'REPAY-API-002',
    ]);
    expect(r.get('AUTH-LOGIN-001')).toMatchObject({
      status: 'PASSED',
      durationMs: 1500,
      errorMessage: null,
    });
    expect(r.get('REPAY-API-001')!.status).toBe('FAILED');
    expect(r.get('REPAY-API-002')!.status).toBe('SKIPPED');
    expect(r.get('AUTH-LOGIN-001')!.finishedAt.toISOString()).toBe('2026-12-17T08:00:01.500Z');
  });

  it('keeps errors (without colour codes), output and in-run artifacts only', () => {
    const f = parseResults(report, root).get('LOAN-API-001')!;
    expect(f).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Expected 400',
      stdout: ['hello\n'],
    });
    expect(f.attachments).toEqual([
      {
        kind: 'screenshot',
        name: 'screenshot',
        path: 'test-results/a/test-failed-1.png',
        contentType: 'image/png',
      },
      {
        kind: 'trace',
        name: 'trace',
        path: 'test-results/a/trace.zip',
        contentType: 'application/zip',
      },
    ]);
  });

  it('maps interrupted and unknown statuses to BLOCKED', () => {
    expect(mapStatus('interrupted')).toBe('BLOCKED');
    expect(mapStatus('whatever')).toBe('BLOCKED');
    expect(stripAnsi('\u001b[2mx\u001b[22m')).toBe('x');
  });
});

describe('artifact signer', () => {
  const signer = createArtifactSigner('s'.repeat(40), '/tmp/runs');
  it('verifies its own links and rejects tampering, other runs and expiry', () => {
    const [, , , run, exp, sig] = signer.baseUrl('RUN-0001').split('/');
    expect(signer.verify(run!, Number(exp), sig!)).toBe(true);
    expect(signer.verify('RUN-0002', Number(exp), sig!)).toBe(false);
    expect(signer.verify(run!, Number(exp) + 1, sig!)).toBe(false);
    expect(signer.verify(run!, Math.floor(Date.now() / 1000) - 10, sig!)).toBe(false);
    expect(signer.verify('../etc', Number(exp), sig!)).toBe(false);
  });
});

describe('report storage shim', () => {
  const report =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><script>window.onload=()=>localStorage.getItem("theme")</script></head><body></body></html>';

  it("runs before the report's own scripts", () => {
    const out = withStorageShim(report);
    const shimAt = out.indexOf('data-fintest-storage-shim');
    expect(shimAt).toBeGreaterThan(out.indexOf('<head>'));
    expect(shimAt).toBeLessThan(out.indexOf('window.onload'));
    // The original document is otherwise unchanged.
    expect(out.replace(/<script data-fintest-storage-shim>[\s\S]*?<\/script>/, '')).toBe(report);
  });

  it('only replaces storage that throws, and keeps nothing between page loads', () => {
    const out = withStorageShim(report);
    expect(out).toContain("['localStorage', 'sessionStorage']");
    expect(out).toContain('catch');
    expect(out).not.toMatch(/document\.cookie|indexedDB/);
  });

  it('still adds the shim when the document has no <head>', () => {
    expect(withStorageShim('<html><body>x</body></html>')).toMatch(
      /^<script data-fintest-storage-shim>/,
    );
  });
});
