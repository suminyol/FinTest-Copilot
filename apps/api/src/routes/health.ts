import { Router } from 'express';
import type { DatabaseHealth } from '../db/pool.js';

const READINESS_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function healthRouter(db: DatabaseHealth, timeoutMs = READINESS_TIMEOUT_MS): Router {
  const router = Router();

  // Liveness: the process is up and serving HTTP.
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
  });

  // Readiness: dependencies needed to serve traffic are reachable.
  router.get('/health/ready', async (req, res) => {
    try {
      await withTimeout(db.ping(), timeoutMs);
      res.json({ status: 'ready', checks: { database: 'up' } });
    } catch (err) {
      req.log?.warn({ err }, 'Readiness check failed');
      res.status(503).json({ status: 'not_ready', checks: { database: 'down' } });
    }
  });

  return router;
}
