import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { DEFAULT_HIGH_VALUE_THRESHOLD_PAISE, parseCorsOrigins } from '@twiggy/shared';

// Load repo-root .env.local (written by `neon init`) then .env without overriding explicit env vars
for (const candidate of [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env.local'),
  path.resolve(process.cwd(), '../../.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
  }
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function parseConfiguredPositiveInt(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  jwtSecret: string;
  jwtExpiresIn: string;
  evalTokenExpiresIn: string;
  corsOrigins: string[];
  authRateLimitWindowMs: number;
  authRateLimitMax: number;
  evalTokenRateLimitMax: number;
  confirmationTtlSeconds: number;
  highValueThresholdPaise: number;
  orderStageSeconds: number;
  genieProvider: 'gemini' | 'local-planner';
  geminiApiKey: string | undefined;
  geminiModel: string;
  mcpServerUrl: string;
  enableInMemoryFallback: boolean;
  databaseUrl: string | undefined;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = parsePositiveInt(process.env.API_PORT || process.env.PORT, 4000);
  const configuredProvider = process.env.GENIE_PROVIDER;
  if (configuredProvider && configuredProvider !== 'gemini' && configuredProvider !== 'local-planner') {
    throw new Error('GENIE_PROVIDER must be either "gemini" or "local-planner".');
  }
  const jwtSecret =
    process.env.JWT_SECRET ||
    (nodeEnv === 'production'
      ? (() => {
          throw new Error('JWT_SECRET must be set in production');
        })()
      : 'twiggy-genie-dev-secret-change-in-production-min-32-chars');

  return {
    nodeEnv,
    port,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    evalTokenExpiresIn: process.env.EVAL_TOKEN_EXPIRES_IN || '2h',
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS, nodeEnv),
    authRateLimitWindowMs: parseConfiguredPositiveInt('AUTH_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    authRateLimitMax: parseConfiguredPositiveInt('AUTH_RATE_LIMIT_MAX', 10),
    evalTokenRateLimitMax: parseConfiguredPositiveInt('EVAL_TOKEN_RATE_LIMIT_MAX', 60),
    confirmationTtlSeconds: parsePositiveInt(process.env.CONFIRMATION_TTL_SECONDS, 600),
    highValueThresholdPaise: parsePositiveInt(
      process.env.HIGH_VALUE_THRESHOLD_PAISE,
      DEFAULT_HIGH_VALUE_THRESHOLD_PAISE,
    ),
    orderStageSeconds: parsePositiveInt(process.env.ORDER_STAGE_SECONDS, 30),
    genieProvider: configuredProvider === 'local-planner' ? 'local-planner' : 'gemini',
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || undefined,
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
    mcpServerUrl: process.env.MCP_SERVER_URL || `http://127.0.0.1:${port}/mcp`,
    enableInMemoryFallback: process.env.ENABLE_IN_MEMORY_FALLBACK === 'true',
    databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  };
}
