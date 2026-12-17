import { ConfigError, loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createPool, poolHealth } from './db/pool.js';
import { createApp } from './app.js';
import { createTokenService } from './modules/los/auth/tokens.js';
import { createFaultService } from './modules/qa/faults.js';
import { syncScenarios } from './modules/qa/registry/scenarios.js';
import { createArtifactSigner } from './modules/qa/runs/artifacts.js';
import { createAiClient } from './modules/qa/ai/aiClient.js';
import { DEFAULT_ARTIFACTS_DIR } from './modules/qa/runs/paths.js';
import { buildChildEnv, recoverStaleRuns } from './modules/qa/runs/runner.service.js';

async function main(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger(env);
  const pool = createPool(env.DATABASE_URL);
  pool.on('error', (err) => logger.error({ err }, 'Idle database client error'));

  const tokens = createTokenService(env.JWT_SECRET, env.JWT_TTL_MINUTES);
  const faults = createFaultService(pool, env.ALLOW_FAULT_INJECTION);
  if (env.ALLOW_FAULT_INJECTION)
    logger.warn('Fault injection is ENABLED (controlled bugs can be switched on)');

  try {
    const count = await syncScenarios(pool);
    logger.info({ count }, 'Automation scenario registry synced');
  } catch (err) {
    logger.error({ err }, 'Could not sync the automation registry (are migrations applied?)');
  }

  const recovered = await recoverStaleRuns(pool).catch(() => 0);
  if (recovered) logger.warn({ recovered }, 'Marked interrupted automated runs as ERROR');

  const artifactsDir = env.ARTIFACTS_DIR || DEFAULT_ARTIFACTS_DIR;
  const artifacts = createArtifactSigner(env.JWT_SECRET, artifactsDir);
  const runner = {
    pool,
    logger,
    faults,
    config: {
      artifactsDir,
      timeoutMs: env.RUNNER_TIMEOUT_MS,
      environment: `${env.NODE_ENV} (${env.E2E_BASE_URL})`,
      childEnv: buildChildEnv(process.env, {
        E2E_BASE_URL: env.E2E_BASE_URL,
        E2E_API_URL: env.E2E_API_URL,
        E2E_ADMIN_EMAIL: env.E2E_ADMIN_EMAIL,
      }),
    },
  };

  const app = createApp({
    env,
    logger,
    db: poolHealth(pool),
    los: {
      pool,
      tokens,
      bcryptRounds: env.BCRYPT_ROUNDS,
      authRateLimitMax: env.AUTH_RATE_LIMIT_MAX,
      now: () => new Date(),
      faults,
    },
    qa: {
      pool,
      tokens,
      bcryptRounds: env.BCRYPT_ROUNDS,
      faults,
      runner,
      artifacts,
      ai: createAiClient({
        baseUrl: env.AI_SERVICE_URL,
        token: env.AI_SERVICE_TOKEN,
        timeoutMs: env.AI_SERVICE_TIMEOUT_MS,
      }),
    },
  });
  const server = app.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'API listening');
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    const forceExit = setTimeout(() => {
      logger.error('Forced exit after 10s shutdown timeout');
      process.exit(1);
    }, 10_000);
    forceExit.unref();
    server.close(() => {
      pool
        .end()
        .catch((err: unknown) => logger.error({ err }, 'Error closing database pool'))
        .finally(() => process.exit(0));
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
