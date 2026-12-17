import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { bearer, PASSWORD, TEST_JWT_SECRET, useIntegrationApp } from './harness.js';

const t = useIntegrationApp();

describe('POST /api/los/auth/register', () => {
  it('creates an APPLICANT and returns a token, never the password hash', async () => {
    const res = await t
      .api()
      .post('/api/los/auth/register')
      .send({ fullName: 'Rohan Mehta', email: '  Rohan.Mehta@Example.TEST ', password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({
      fullName: 'Rohan Mehta',
      email: 'rohan.mehta@example.test',
      role: 'APPLICANT',
    });
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    const { rows } = await t.pool.query('SELECT password_hash FROM los.users');
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
  });

  it('refuses to let a client choose the ADMIN role', async () => {
    const res = await t
      .api()
      .post('/api/los/auth/register')
      .send({ fullName: 'Mallory', email: 'm@example.test', password: PASSWORD, role: 'ADMIN' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await t.count('los.users')).toBe(0);
  });

  it('rejects a duplicate email regardless of case', async () => {
    const body = { fullName: 'Asha Verma', email: 'asha@example.test', password: PASSWORD };
    await t.api().post('/api/los/auth/register').send(body).expect(201);
    const res = await t
      .api()
      .post('/api/los/auth/register')
      .send({ ...body, email: 'ASHA@example.test' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it.each([
    ['short', 'Ab1', /at least 8/],
    ['no digit', 'abcdefghij', /letter and a number/],
    ['no letter', '1234567890', /letter and a number/],
  ])('rejects a weak password (%s)', async (_label, password, message) => {
    const res = await t
      .api()
      .post('/api/los/auth/register')
      .send({ fullName: 'Weak Pass', email: 'weak@example.test', password });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toMatch(message);
  });

  it.each([
    [{ email: 'a@example.test', password: PASSWORD }, 'fullName'],
    [{ fullName: '   ', email: 'a@example.test', password: PASSWORD }, 'fullName'],
    [{ fullName: 'Valid Name', email: 'not-an-email', password: PASSWORD }, 'email'],
  ])('rejects invalid registration input %#', async (body, field) => {
    const res = await t.api().post('/api/los/auth/register').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe(field);
  });
});

describe('POST /api/los/auth/login', () => {
  it('logs in with correct credentials (email is case-insensitive)', async () => {
    const { user } = await t.registerApplicant('Kabir Singh');
    const res = await t
      .api()
      .post('/api/los/auth/login')
      .send({ email: user.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const { user } = await t.registerApplicant();
    const wrong = await t
      .api()
      .post('/api/los/auth/login')
      .send({ email: user.email, password: 'Wrong123' });
    const unknown = await t
      .api()
      .post('/api/los/auth/login')
      .send({ email: 'nobody@example.test', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('rejects a deactivated account', async () => {
    const { user } = await t.registerApplicant();
    await t.pool.query('UPDATE los.users SET is_active = false WHERE id = $1', [user.id]);
    const res = await t
      .api()
      .post('/api/los/auth/login')
      .send({ email: user.email, password: PASSWORD });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/los/auth/me and token checks', () => {
  it('returns the current user for a valid token', async () => {
    const { token, user } = await t.registerApplicant('Priya Nair');
    const res = await t.api().get('/api/los/auth/me').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      id: user.id,
      email: user.email,
      fullName: 'Priya Nair',
      role: 'APPLICANT',
    });
  });

  it('requires a token', async () => {
    const res = await t.api().get('/api/los/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects a tampered token', async () => {
    const { token } = await t.registerApplicant();
    const [h, p, s] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), role: 'ADMIN' }),
    ).toString('base64url');
    const res = await t
      .api()
      .get('/api/los/auth/me')
      .set(bearer(`${h}.${forged}.${s}`));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_INVALID');
  });

  it('rejects an expired token', async () => {
    const { user } = await t.registerApplicant();
    const expired = await new SignJWT({ role: 'APPLICANT' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('fintest-los')
      .setAudience('fintest-web')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new TextEncoder().encode(TEST_JWT_SECRET));
    const res = await t.api().get('/api/los/auth/me').set(bearer(expired));
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with another secret', async () => {
    const { user } = await t.registerApplicant();
    const foreign = await new SignJWT({ role: 'ADMIN' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('fintest-los')
      .setAudience('fintest-web')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('some-other-secret-that-is-long-enough-123'));
    const res = await t.api().get('/api/los/auth/me').set(bearer(foreign));
    expect(res.status).toBe(401);
  });

  it('stops accepting a token as soon as the account is deactivated', async () => {
    const { token, user } = await t.registerApplicant();
    await t.pool.query('UPDATE los.users SET is_active = false WHERE id = $1', [user.id]);
    const res = await t.api().get('/api/los/auth/me').set(bearer(token));
    expect(res.status).toBe(401);
  });
});
