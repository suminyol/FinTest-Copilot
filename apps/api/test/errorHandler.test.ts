import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { AppError } from '../src/lib/errors.js';
import { requestContext } from '../src/middleware/requestContext.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { silentLogger } from './helpers.js';

function appThrowing(err: unknown) {
  const app = express();
  app.use(requestContext(silentLogger));
  app.get('/boom', async () => {
    throw err;
  });
  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('maps AppError to its status, code, message and details', async () => {
    const res = await request(
      appThrowing(
        new AppError(409, 'DUPLICATE_EMAIL', 'Email already registered', { field: 'email' }),
      ),
    ).get('/boom');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'DUPLICATE_EMAIL',
      message: 'Email already registered',
      details: { field: 'email' },
    });
  });

  it('maps ZodError to 400 VALIDATION_ERROR with field paths', async () => {
    const parsed = z.object({ amount: z.number().positive() }).safeParse({ amount: -5 });
    const res = await request(appThrowing(parsed.error)).get('/boom');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('amount');
  });

  it('passes through other exposed 4xx http errors as BAD_REQUEST-style client errors', async () => {
    const err = Object.assign(new Error('Range not satisfiable'), { status: 416, expose: true });
    const res = await request(appThrowing(err)).get('/boom');
    expect(res.status).toBe(416);
    expect(res.body.error).toMatchObject({
      code: 'CLIENT_ERROR',
      message: 'Range not satisfiable',
    });
  });

  it('does not trust a status on errors that are not marked exposable', async () => {
    const err = Object.assign(new Error('internal detail'), { status: 404 });
    const res = await request(appThrowing(err)).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('hides internal details of unexpected errors (async handler)', async () => {
    const res = await request(appThrowing(new Error('db password is hunter2'))).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });
});
