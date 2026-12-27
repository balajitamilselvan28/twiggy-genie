export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEYS = ['password', 'passwordHash', 'token', 'authorization', 'secret', 'apiKey', 'geminiApiKey'];

function redact(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_KEYS.some((rk) => k.toLowerCase().includes(rk.toLowerCase()))) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redact(v, depth + 1);
    }
  }
  return out;
}

export class StructuredLogger {
  private minRank: number;
  constructor(
    private service: string,
    level: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info',
  ) {
    this.minRank = LEVEL_RANK[level] ?? LEVEL_RANK.info;
  }

  private emit(level: LogLevel, message: string, meta?: Record<string, unknown>) {
    if (LEVEL_RANK[level] < this.minRank) return;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      message,
      ...(meta ? { meta: redact(meta) } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  debug(msg: string, meta?: Record<string, unknown>) {
    this.emit('debug', msg, meta);
  }
  info(msg: string, meta?: Record<string, unknown>) {
    this.emit('info', msg, meta);
  }
  warn(msg: string, meta?: Record<string, unknown>) {
    this.emit('warn', msg, meta);
  }
  error(msg: string, meta?: Record<string, unknown>) {
    this.emit('error', msg, meta);
  }
}

export function createLogger(service: string): StructuredLogger {
  return new StructuredLogger(service);
}
