import { describe, expect, it } from 'vitest';
import { useIntegrationApp } from './harness.js';

const t = useIntegrationApp({ authRateLimitMax: 3 });

describe('auth rate limiting', () => {
  it('returns 429 after the configured number of login attempts', async () => {
    const attempt = () =>
      t.api().post('/api/los/auth/login').send({ email: 'x@example.test', password: 'Wrong1234' });
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
  });
});
