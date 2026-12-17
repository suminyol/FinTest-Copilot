import type { AuthUser } from '../modules/los/auth/types.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth after the bearer token and user record are verified. */
      user?: AuthUser;
    }
  }
}

export {};
