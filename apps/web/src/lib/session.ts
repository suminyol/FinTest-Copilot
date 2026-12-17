import { ApiError } from './api';

/**
 * Whether a failed session check means the stored token is no longer valid.
 * Only a 401 says that. A network error, an aborted request (the browser aborts
 * in-flight requests when the user navigates away) or a server error says
 * nothing about the token, so the session must be kept.
 */
export function endsSession(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}
