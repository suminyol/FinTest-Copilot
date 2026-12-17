import type { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { currentUser } from '../../../middleware/auth.js';
import { requirePermission } from '../permissions.js';
import { idParamSchema, uuidSchema } from '../schemas.js';
import type { AiClient } from './aiClient.js';
import {
  analyzeDefect,
  generateSchema,
  generateTestCases,
  getGeneration,
  listAnalyses,
  listGenerations,
} from './ai.service.js';

const analyzeSchema = z.strictObject({ executionId: uuidSchema.optional() });

export function mountAiRoutes(router: Router, pool: pg.Pool, ai: AiClient) {
  router.get('/ai/status', async (_req, res) => {
    const health = await ai.health();
    res.json({ data: { enabled: ai.enabled, ...health } });
  });
  router.post('/ai/generate', requirePermission('ai:use'), async (req, res) => {
    const input = generateSchema.parse(req.body);
    res.status(201).json({ data: await generateTestCases(pool, ai, currentUser(req), input) });
  });
  router.get('/ai/generations', requirePermission('ai:use'), async (_req, res) => {
    res.json({ data: await listGenerations(pool) });
  });
  router.get('/ai/generations/:id', requirePermission('ai:use'), async (req, res) => {
    res.json({ data: await getGeneration(pool, idParamSchema.parse(req.params).id) });
  });
  router.post('/defects/:id/analyze', requirePermission('ai:use'), async (req, res) => {
    const { executionId } = analyzeSchema.parse(req.body ?? {});
    const id = idParamSchema.parse(req.params).id;
    res
      .status(201)
      .json({ data: await analyzeDefect(pool, ai, currentUser(req), id, executionId) });
  });
  router.get('/defects/:id/analyses', async (req, res) => {
    res.json({ data: await listAnalyses(pool, idParamSchema.parse(req.params).id) });
  });
}
