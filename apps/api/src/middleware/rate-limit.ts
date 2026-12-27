import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';
import type { AppConfig } from '../config.js';

function createLimiter(windowMs: number, limit: number): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please try again later.',
        },
      });
    },
  });
}

export function createAuthRateLimiters(config: AppConfig): {
  auth: RequestHandler;
  evalToken: RequestHandler;
} {
  return {
    auth: createLimiter(config.authRateLimitWindowMs, config.authRateLimitMax),
    evalToken: createLimiter(config.authRateLimitWindowMs, config.evalTokenRateLimitMax),
  };
}
