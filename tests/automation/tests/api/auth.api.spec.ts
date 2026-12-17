import { expect, test } from '../../src/fixtures/index.js';
import { expectApiError } from '../../src/api/LoanApi.js';

test.describe('Authentication API', () => {
  test(
    'login API accepts valid and rejects invalid credentials',
    { tag: '@AUTH-API-001' },
    async ({ api, applicant }) => {
      const ok = await api.login(applicant.email, applicant.password);
      expect(ok.status()).toBe(200);
      const body = await ok.json();
      expect(body.data).toEqual({
        user: {
          id: applicant.user.id,
          email: applicant.email,
          fullName: expect.any(String),
          role: 'APPLICANT',
        },
        token: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/),
        expiresAt: expect.any(String),
      });
      expect(body.data.user).not.toHaveProperty('passwordHash');

      const me = await api.me(body.data.token);
      expect((await me.json()).data.email).toBe(applicant.email);

      await expectApiError(
        await api.login(applicant.email, `${applicant.password}x`),
        401,
        'INVALID_CREDENTIALS',
      );
      // Unknown users get the same answer, so accounts cannot be enumerated.
      const unknown = await expectApiError(
        await api.login('nobody@e2e.fintest.test', 'Whatever123'),
        401,
        'INVALID_CREDENTIALS',
      );
      expect(unknown.message).toBe('Email or password is incorrect');

      const missing = await expectApiError(await api.login('', ''), 400, 'VALIDATION_ERROR');
      expect(missing.details!.map((d) => d.path)).toEqual(
        expect.arrayContaining(['email', 'password']),
      );
    },
  );
});
