import bcrypt from 'bcryptjs';
import type pg from 'pg';
import type { z } from 'zod';
import { AppError } from '../../../lib/errors.js';
import type { TokenService } from './tokens.js';
import type { loginSchema, registerSchema } from './auth.schemas.js';
import { findUserByEmail, insertUser, toAuthUser } from './users.repository.js';
import type { AuthUser } from './types.js';

export interface AuthDeps {
  pool: pg.Pool;
  tokens: TokenService;
  bcryptRounds: number;
}

export interface AuthResult {
  user: AuthUser;
  token: string;
  expiresAt: string;
}

// Compared against when the email is unknown, so response time does not reveal
// whether an account exists.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', 10);

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === '23505';

/** Public registration always creates an APPLICANT. Admins are provisioned by seed only. */
export async function register(
  deps: AuthDeps,
  input: z.infer<typeof registerSchema>,
): Promise<AuthResult> {
  const passwordHash = await bcrypt.hash(input.password, deps.bcryptRounds);
  try {
    const user = await insertUser(deps.pool, {
      email: input.email,
      fullName: input.fullName,
      passwordHash,
      role: 'APPLICANT',
    });
    return { user: toAuthUser(user), ...(await deps.tokens.sign(user)) };
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_REGISTERED',
        'An account with this email already exists',
      );
    }
    throw err;
  }
}

export async function login(
  deps: AuthDeps,
  input: z.infer<typeof loginSchema>,
): Promise<AuthResult> {
  const user = await findUserByEmail(deps.pool, input.email);
  const passwordOk = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk || !user.isActive) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  return { user: toAuthUser(user), ...(await deps.tokens.sign(user)) };
}
