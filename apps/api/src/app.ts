import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import type { DatabaseHealth } from './db/pool.js';
import { requestContext } from './middleware/requestContext.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { losRouter, type LosDeps } from './modules/los/los.routes.js';

export interface AppDependencies {
  env: Pick<Env, 'CORS_ORIGINS'>;
  logger: Logger;
  db: DatabaseHealth;
  /** Loan Origination System dependencies. Omitted in tests that only need the HTTP shell. */
  los?: LosDeps;
}

export function createApp({ env, logger, db, los }: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestContext(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use(healthRouter(db));
  if (los) app.use('/api/los', losRouter(los));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
