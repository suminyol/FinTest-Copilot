import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { artifactsRouter, createArtifactSigner } from '../../src/modules/qa/runs/artifacts.js';

const root = mkdtempSync(path.join(tmpdir(), 'artifacts-'));
const runDir = path.join(root, 'RUN-0001');
mkdirSync(path.join(runDir, 'html', 'data'), { recursive: true });
writeFileSync(
  path.join(runDir, 'html', 'index.html'),
  '<html><head><script>localStorage.getItem("x")</script></head><body></body></html>',
);
writeFileSync(path.join(runDir, 'html', 'data', 'context.md'), '# error context');
writeFileSync(path.join(runDir, 'html', '.hidden.html'), '<p>hidden</p>');
writeFileSync(path.join(root, 'outside.txt'), 'outside');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const signer = createArtifactSigner('k'.repeat(40), root);
const app = express().use('/api/artifacts', artifactsRouter(signer)).use(errorHandler);
const base = signer.baseUrl('RUN-0001');

describe('artifacts route', () => {
  it('serves the report sandboxed, with the storage shim before its own scripts', async () => {
    const res = await request(app).get(`${base}html/index.html`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toMatch(
      /^sandbox allow-scripts allow-popups allow-downloads;/,
    );
    expect(res.headers['content-security-policy']).not.toMatch(/allow-same-origin/);
    const shimAt = res.text.indexOf('data-fintest-storage-shim');
    expect(shimAt).toBeGreaterThan(-1);
    expect(shimAt).toBeLessThan(res.text.indexOf('localStorage.getItem("x")'));
  });

  it('lets the sandboxed report read its own files (no credentials involved)', async () => {
    const res = await request(app)
      .get(`${base}html/data/context.md`)
      .set('Origin', 'null')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    expect(res.text).toBe('# error context');
  });

  it('refuses hidden files, paths outside the run, and bad signatures', async () => {
    await request(app).get(`${base}html/.hidden.html`).expect(404);
    await request(app).get(`${base}..%2Foutside.txt`).expect(404);
    await request(app)
      .get(base.replace(/\/[^/]+\/$/, '/forged/') + 'html/index.html')
      .expect(403);
  });
});
