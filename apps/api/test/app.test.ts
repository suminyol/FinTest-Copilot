import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { DatabaseHealth } from '../src/db/pool.js';
import { failingDb, healthyDb, silentLogger } from './helpers.js';

const env = { CORS_ORIGINS: ['http://localhost:5173'] };
const appWith = (db = healthyDb) => createApp({ env, logger: silentLogger, db });

describe('GET /health', () => {
  it('returns 200 with status ok', async () => {
    const res = await request(appWith()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptimeSeconds).toBe('number');
  });
});

describe('GET /health/ready', () => {
  it('returns 200 when the database answers', async () => {
    const res = await request(appWith(healthyDb)).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready', checks: { database: 'up' } });
  });

  it('returns 503 when the database ping fails', async () => {
    const res = await request(appWith(failingDb)).get('/health/ready');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'not_ready', checks: { database: 'down' } });
  });

  it('returns 503 when the database ping hangs past the timeout', async () => {
    const hangingDb: DatabaseHealth = { ping: () => new Promise(() => {}) };
    const res = await request(appWith(hangingDb)).get('/health/ready');
    expect(res.status).toBe(503);
  }, 5_000);
});

describe('request id', () => {
  it('generates an X-Request-Id when none is sent', async () => {
    const res = await request(appWith()).get('/health');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses a well-formed incoming X-Request-Id', async () => {
    const res = await request(appWith()).get('/health').set('X-Request-Id', 'trace-abc_123');
    expect(res.headers['x-request-id']).toBe('trace-abc_123');
  });

  it('replaces a malformed incoming X-Request-Id', async () => {
    const res = await request(appWith()).get('/health').set('X-Request-Id', 'bad id<script>');
    expect(res.headers['x-request-id']).not.toBe('bad id<script>');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('error envelope', () => {
  it('returns 404 ROUTE_NOT_FOUND for unknown routes', async () => {
    const res = await request(appWith()).get('/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns 400 INVALID_JSON for a malformed JSON body', async () => {
    const res = await request(appWith())
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('returns 413 PAYLOAD_TOO_LARGE for bodies over 100kb', async () => {
    const res = await request(appWith())
      .post('/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'a'.repeat(110 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('client errors raised by the body parser', () => {
  it('returns 415 UNSUPPORTED_CHARSET for an unknown charset', async () => {
    const res = await request(appWith())
      .post('/health')
      .set('Content-Type', 'application/json; charset=klingon')
      .send('{}');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_CHARSET');
  });

  it('returns 415 UNSUPPORTED_ENCODING for an unknown Content-Encoding', async () => {
    const res = await request(appWith())
      .post('/health')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'bogus')
      .send('{}');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_ENCODING');
  });
});

describe('security headers and CORS', () => {
  it('sets helmet headers and hides X-Powered-By', async () => {
    const res = await request(appWith()).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows a configured origin', async () => {
    const res = await request(appWith()).get('/health').set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('does not allow an unknown origin', async () => {
    const res = await request(appWith()).get('/health').set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
