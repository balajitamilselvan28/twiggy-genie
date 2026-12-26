import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { DEFAULT_HIGH_VALUE_THRESHOLD_PAISE } from '@twiggy/shared';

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

export interface AppConfig {
  nodeEnv: string;
  port: number;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsOrigins: string[];
  confirmationTtlSeconds: number;
  highValueThresholdPaise: number;
  orderStageSeconds: number;
  openaiApiKey: string | undefined;
  openaiModel: string;
  mcpServerUrl: string;
  enableInMemoryFallback: boolean;
  databaseUrl: string | undefined;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const jwtSecret =
    process.env.JWT_SECRET ||
    (nodeEnv === 'production'
      ? (() => {
          throw new Error('JWT_SECRET must be set in production');
        })()
      : 'twiggy-genie-dev-secret-change-in-production-min-32-chars');

  return {
    nodeEnv,
    port: parsePositiveInt(process.env.API_PORT || process.env.PORT, 4000),
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    confirmationTtlSeconds: parsePositiveInt(process.env.CONFIRMATION_TTL_SECONDS, 600),
    highValueThresholdPaise: parsePositiveInt(
      process.env.HIGH_VALUE_THRESHOLD_PAISE,
      DEFAULT_HIGH_VALUE_THRESHOLD_PAISE,
    ),
    orderStageSeconds: parsePositiveInt(process.env.ORDER_STAGE_SECONDS, 30),
    openaiApiKey: process.env.OPENAI_API_KEY?.trim() || undefined,
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    mcpServerUrl: process.env.MCP_SERVER_URL || 'http://127.0.0.1:4100/mcp',
    enableInMemoryFallback: process.env.ENABLE_IN_MEMORY_FALLBACK === 'true',
    databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  };
}
