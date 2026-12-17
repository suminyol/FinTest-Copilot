import { SignJWT, jwtVerify } from 'jose';
import type { Role } from './types.js';

const ISSUER = 'fintest-los';
const AUDIENCE = 'fintest-web';

export interface TokenService {
  sign(user: { id: string; role: Role }): Promise<{ token: string; expiresAt: string }>;
  /** Returns the user id, or null for any invalid, expired or tampered token. */
  verify(token: string): Promise<string | null>;
}

export function createTokenService(secret: string, ttlMinutes: number): TokenService {
  const key = new TextEncoder().encode(secret);
  return {
    async sign(user) {
      const expSeconds = Math.floor(Date.now() / 1000) + ttlMinutes * 60;
      const token = await new SignJWT({ role: user.role })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(user.id)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(expSeconds)
        .sign(key);
      return { token, expiresAt: new Date(expSeconds * 1000).toISOString() };
    },
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
          algorithms: ['HS256'],
        });
        return typeof payload.sub === 'string' ? payload.sub : null;
      } catch {
        return null;
      }
    },
  };
}
