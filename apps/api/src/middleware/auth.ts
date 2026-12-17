import type { RequestHandler } from 'express';
import type pg from 'pg';
import { AppError } from '../lib/errors.js';
import type { TokenService } from '../modules/los/auth/tokens.js';
import { findUserById, toAuthUser } from '../modules/los/auth/users.repository.js';
import type { AuthUser, Role } from '../modules/los/auth/types.js';

/**
 * Verifies the bearer token and re-loads the user, so a deactivated account or
 * a changed role takes effect immediately rather than when the token expires.
 */
export function requireAuth(tokens: TokenService, pool: pg.Pool): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    const match = header ? /^Bearer ([A-Za-z0-9._-]+)$/.exec(header) : null;
    if (!match) {
      throw new AppError(401, 'AUTH_REQUIRED', 'A valid bearer token is required');
    }
    const userId = await tokens.verify(match[1]!);
    const user = userId ? await findUserById(pool, userId) : null;
    if (!user || !user.isActive) {
      throw new AppError(401, 'AUTH_INVALID', 'Token is invalid or expired');
    }
    req.user = toAuthUser(user);
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
    next();
  };
}

/** Narrows req.user after requireAuth has run. */
export function currentUser(req: { user?: AuthUser }): AuthUser {
  if (!req.user) throw new AppError(401, 'AUTH_REQUIRED', 'A valid bearer token is required');
  return req.user;
}
