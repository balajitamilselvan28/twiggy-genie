import { Router } from 'express';
import type { DataStore } from '../store/types.js';

export function createHealthRouter(
  store: DataStore,
  agent: { provider: 'gemini' | 'local-planner'; model: string },
  environment: string,
): Router {
  const router = Router();

  router.get('/health', async (_req, res, next) => {
    try {
      const db = await store.healthCheck();
      res.json({
        status: 'ok',
        service: 'twiggy-commerce-api',
        database: db,
        agent,
        environment,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
