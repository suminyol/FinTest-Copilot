import { describe, expect, it } from 'vitest';
import { ConfigError, loadEnv } from '../src/config/env.js';
import { validEnv } from './helpers.js';

describe('loadEnv', () => {
  it('parses a valid environment and applies types', () => {
    const env = loadEnv(validEnv);
    expect(env.API_PORT).toBe(4001);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
    expect(env.NODE_ENV).toBe('test');
  });

  it('applies defaults for optional variables', () => {
    const env = loadEnv({ DATABASE_URL: validEnv.DATABASE_URL, JWT_SECRET: validEnv.JWT_SECRET });
    expect(env.API_PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('rejects a missing DATABASE_URL', () => {
    const { DATABASE_URL: _omit, ...rest } = validEnv;
    expect(() => loadEnv(rest)).toThrow(ConfigError);
    expect(() => loadEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(() => loadEnv({ ...validEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL: must be a postgres/,
    );
  });

  it('rejects a short JWT_SECRET without echoing its value', () => {
    const secret = 'short-secret-value';
    try {
      loadEnv({ ...validEnv, JWT_SECRET: secret });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).toMatch(/JWT_SECRET: must be at least 32 characters/);
      expect((err as Error).message).not.toContain(secret);
    }
  });

  it('rejects an out-of-range port', () => {
    expect(() => loadEnv({ ...validEnv, API_PORT: '70000' })).toThrow(/API_PORT/);
  });

  it('rejects an invalid CORS origin', () => {
    expect(() => loadEnv({ ...validEnv, CORS_ORIGINS: 'not a url' })).toThrow(/CORS_ORIGINS/);
  });

  it('reports every problem at once', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL[\s\S]*JWT_SECRET/);
  });

  it('points Playwright at the API port unless E2E_API_URL is set', () => {
    const base = { DATABASE_URL: validEnv.DATABASE_URL, JWT_SECRET: validEnv.JWT_SECRET };
    expect(loadEnv(base).E2E_API_URL).toBe('http://localhost:4000');
    expect(loadEnv({ ...base, API_PORT: '5000' }).E2E_API_URL).toBe('http://localhost:5000');
    expect(
      loadEnv({ ...base, API_PORT: '5000', E2E_API_URL: 'http://127.0.0.1:4100' }).E2E_API_URL,
    ).toBe('http://127.0.0.1:4100');
    // An empty value (E2E_API_URL= in .env) counts as unset.
    expect(loadEnv({ ...base, API_PORT: '5000', E2E_API_URL: '' }).E2E_API_URL).toBe(
      'http://localhost:5000',
    );
  });
});
