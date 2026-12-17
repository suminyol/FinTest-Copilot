import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url()).min(1)),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// URL' }),
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(120),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    /** Max login/register attempts per IP per 15 minutes. */
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(20),

    // ---- QA platform ----
    /** Enables the controlled-bug switches used for regression demos. Never honoured in production. */
    ALLOW_FAULT_INJECTION: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    /** Base URL of the Python AI service. Empty disables AI features (endpoints return 503). */
    AI_SERVICE_URL: z.union([z.literal(''), z.url()]).default(''),
    /** Shared secret sent to the AI service in X-Internal-Token. */
    AI_SERVICE_TOKEN: z.string().default(''),
    AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(60_000),
    /** Where the web app and API are reachable for Playwright runs started by the platform. */
    E2E_BASE_URL: z.url().default('http://localhost:5173'),
    /** Defaults to http://localhost:<API_PORT>, so changing the port needs no second setting. */
    E2E_API_URL: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
    /** Seeded admin used by automated tests that need an admin session. */
    E2E_ADMIN_EMAIL: z.string().default('neha.kapoor@fintest.test'),
    SEED_USER_PASSWORD: z.string().default(''),
    /** Directory where run artifacts (reports, screenshots, traces) are written. */
    ARTIFACTS_DIR: z.string().default(''),
    RUNNER_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(900_000),
  })
  .refine((env) => !(env.ALLOW_FAULT_INJECTION && env.NODE_ENV === 'production'), {
    message: 'ALLOW_FAULT_INJECTION must not be true when NODE_ENV=production',
    path: ['ALLOW_FAULT_INJECTION'],
  })
  .transform((env) => ({
    ...env,
    E2E_API_URL: env.E2E_API_URL ?? `http://localhost:${env.API_PORT}`,
  }));

export type Env = z.infer<typeof EnvSchema>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Parses and validates configuration. Fails fast with a list of problems.
 * Error messages name the variable and the rule, never the value, so secrets
 * are not echoed into logs.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new ConfigError(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
