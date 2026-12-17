import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, type ErrorBody } from '../lib/errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

/** Shape of errors from body-parser / http-errors. */
interface HttpLikeError extends Error {
  type?: string;
  status?: number;
  expose?: boolean;
}

/** body-parser error types mapped to stable API error codes. */
const BODY_PARSER_ERRORS: Record<string, { status: number; code: string; message: string }> = {
  'entity.parse.failed': {
    status: 400,
    code: 'INVALID_JSON',
    message: 'Request body is not valid JSON',
  },
  'entity.too.large': {
    status: 413,
    code: 'PAYLOAD_TOO_LARGE',
    message: 'Request body is too large',
  },
  'charset.unsupported': {
    status: 415,
    code: 'UNSUPPORTED_CHARSET',
    message: 'Request body charset is not supported',
  },
  'encoding.unsupported': {
    status: 415,
    code: 'UNSUPPORTED_ENCODING',
    message: 'Request Content-Encoding is not supported',
  },
};

function toAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    return new AppError(
      400,
      'VALIDATION_ERROR',
      'Request validation failed',
      err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  const httpErr = err as HttpLikeError;
  const mapped = httpErr?.type ? BODY_PARSER_ERRORS[httpErr.type] : undefined;
  if (mapped) return new AppError(mapped.status, mapped.code, mapped.message);
  // Other client errors that their creator explicitly marked safe to expose.
  if (
    httpErr?.expose === true &&
    typeof httpErr.status === 'number' &&
    httpErr.status >= 400 &&
    httpErr.status < 500
  ) {
    return new AppError(httpErr.status, 'CLIENT_ERROR', httpErr.message);
  }
  return null;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const known = toAppError(err);
  const appError = known ?? new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');

  if (known) {
    req.log?.warn({ code: appError.code }, appError.message);
  } else {
    req.log?.error({ err }, 'Unhandled error');
  }

  const body: ErrorBody = {
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
      ...(req.id !== undefined ? { requestId: String(req.id) } : {}),
    },
  };
  res.status(appError.status).json(body);
};
