import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import { endsSession } from '../src/lib/session';

describe('endsSession', () => {
  it('ends the session only when the server rejects the token (401)', () => {
    expect(endsSession(new ApiError(401, 'AUTH_INVALID', 'Invalid token'))).toBe(true);
  });

  it('keeps the session for failures that say nothing about the token', () => {
    // An aborted request (for example during navigation) or an unreachable server.
    expect(endsSession(new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server'))).toBe(false);
    expect(endsSession(new ApiError(500, 'INTERNAL_ERROR', 'Unexpected'))).toBe(false);
    expect(endsSession(new ApiError(502, 'HTTP_ERROR', 'Request failed (502)'))).toBe(false);
    expect(endsSession(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down'))).toBe(false);
    expect(endsSession(new Error('boom'))).toBe(false);
  });
});
