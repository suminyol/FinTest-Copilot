import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import {
  newPassword,
  uniqueEmail,
  validApplication,
  type ApplicationData,
} from '../data/factories.js';

export interface Session {
  email: string;
  password: string;
  token: string;
  user: { id: string; email: string; fullName: string; role: string };
}

const auth = (token?: string) => (token ? { Authorization: `Bearer ${token}` } : undefined);

/**
 * Thin client for the loan API. Methods return the raw APIResponse so tests
 * can assert on status codes; helpers ending in OrFail also check success.
 */
export class LoanApi {
  constructor(private readonly request: APIRequestContext) {}

  register(body: { fullName: string; email: string; password: string }) {
    return this.request.post('/api/los/auth/register', { data: body });
  }

  login(email: string, password: string) {
    return this.request.post('/api/los/auth/login', { data: { email, password } });
  }

  async loginOrFail(email: string, password: string): Promise<Session> {
    const res = await this.login(email, password);
    await expectOk(res, `login ${email}`);
    const { data } = await res.json();
    return { email, password, token: data.token, user: data.user };
  }

  async newApplicant(fullName = 'Kavya Iyer'): Promise<Session> {
    const email = uniqueEmail('applicant');
    const password = newPassword();
    const res = await this.register({ fullName, email, password });
    await expectOk(res, 'register applicant');
    const { data } = await res.json();
    return { email, password, token: data.token, user: data.user };
  }

  me(token?: string) {
    return this.request.get('/api/los/auth/me', { headers: auth(token) });
  }

  checkEligibility(token: string, body: unknown) {
    return this.request.post('/api/los/eligibility/check', { headers: auth(token), data: body });
  }

  createApplication(token: string, body: unknown) {
    return this.request.post('/api/los/applications', { headers: auth(token), data: body });
  }

  async createApplicationOrFail(token: string, overrides: Partial<ApplicationData> = {}) {
    const res = await this.createApplication(token, validApplication(overrides));
    await expectOk(res, 'create application');
    return (await res.json()).data as { id: string; referenceNo: string; status: string };
  }

  listApplications(token?: string) {
    return this.request.get('/api/los/applications', { headers: auth(token) });
  }

  getApplication(token: string | undefined, id: string) {
    return this.request.get(`/api/los/applications/${id}`, { headers: auth(token) });
  }

  updateApplication(token: string, id: string, body: unknown) {
    return this.request.patch(`/api/los/applications/${id}`, { headers: auth(token), data: body });
  }

  getHistory(token: string, id: string) {
    return this.request.get(`/api/los/applications/${id}/history`, { headers: auth(token) });
  }

  getRepayments(token: string, id: string) {
    return this.request.get(`/api/los/applications/${id}/repayments`, { headers: auth(token) });
  }

  pay(token: string, id: string, installmentNo: number, key: string) {
    return this.request.post(`/api/los/applications/${id}/repayments`, {
      headers: { ...auth(token), 'Idempotency-Key': key },
      data: { installmentNo },
    });
  }

  approve(token: string, id: string, note?: string) {
    return this.request.post(`/api/los/admin/applications/${id}/approve`, {
      headers: auth(token),
      data: note ? { note } : {},
    });
  }

  reject(token: string, id: string, note: string) {
    return this.request.post(`/api/los/admin/applications/${id}/reject`, {
      headers: auth(token),
      data: { note },
    });
  }

  adminStats(token: string) {
    return this.request.get('/api/los/admin/stats', { headers: auth(token) });
  }

  dbIntegrity(token?: string) {
    return this.request.get('/api/qa/db-integrity', { headers: auth(token) });
  }

  qa(path: string, token?: string) {
    return this.request.get(`/api/qa${path}`, { headers: auth(token) });
  }
}

export async function expectOk(res: APIResponse, what: string) {
  if (!res.ok()) {
    throw new Error(`${what} failed: ${res.status()} ${await res.text()}`);
  }
}

/** Asserts the standard error envelope: { error: { code, message, requestId } }. */
export async function expectApiError(res: APIResponse, status: number, code?: string) {
  expect(res.status(), await res.text()).toBe(status);
  const body = await res.json();
  expect(body.error).toEqual(
    expect.objectContaining({ code: code ?? expect.any(String), message: expect.any(String) }),
  );
  return body.error as {
    code: string;
    message: string;
    details?: { path: string; message: string }[];
  };
}
