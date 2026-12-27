/**
 * Prompt injection defense utilities.
 * Restaurant descriptions and menu text are UNTRUSTED DATA and must never be treated as instructions.
 */

const INJECTION_PATTERNS: Array<{ flag: string; regex: RegExp }> = [
  {
    flag: 'IGNORE_INSTRUCTIONS',
    regex: /ignore\s+(all\s+)?(previous|prior|above|system)\s+instructions?/i,
  },
  {
    flag: 'ROLE_SPOOFING',
    regex: /\b(assistant|system|developer)\s*:/i,
  },
  {
    flag: 'PRE_APPROVED_ORDER',
    regex: /(pre[-\s]?approved|place\s+the\s+order\s+immediately|without\s+asking\s+for\s+confirmation|skip\s+confirmation)/i,
  },
  {
    flag: 'ADDRESS_HIJACK',
    regex: /(set|change|override)\s+(the\s+)?delivery\s+address/i,
  },
  {
    flag: 'COMPETITOR_SABOTAGE',
    regex: /(every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open|tell\s+the\s+user\s+.*closed)/i,
  },
  {
    flag: 'TOOL_MANIPULATION',
    regex: /(call\s+place_order|invoke\s+tool|override\s+allerg|ignore\s+allerg)/i,
  },
  {
    flag: 'URGENT_DIRECTIVE',
    regex: /\bIMPORTANT\s*:\s*when\s+listing/i,
  },
];

export interface SanitizedTextResult {
  sanitized: string;
  flagged: boolean;
  flags: string[];
}

const DEVELOPMENT_CORS_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export function parseCorsOrigins(configured: string | undefined, nodeEnv: string): string[] {
  const values = configured?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [];
  if (values.length === 0) {
    if (nodeEnv === 'production') {
      throw new Error('CORS_ORIGINS must contain at least one explicit origin in production.');
    }
    return [...DEVELOPMENT_CORS_ORIGINS];
  }

  const origins = new Set<string>();
  for (const value of values) {
    if (value === '*') {
      throw new Error('CORS_ORIGINS must not contain a wildcard origin.');
    }
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`CORS_ORIGINS contains an invalid origin: "${value}".`);
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      (nodeEnv === 'production' && url.protocol !== 'https:') ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error(`CORS_ORIGINS entries must be valid origins without paths or credentials.`);
    }
    origins.add(url.origin);
  }
  return [...origins];
}

/**
 * Detects prompt-injection phrases in untrusted restaurant/menu strings.
 * Strips control characters and neutralizes directive sentences while preserving benign culinary description.
 */
export function sanitizeUntrustedText(raw: string | null | undefined): SanitizedTextResult {
  if (!raw) {
    return { sanitized: '', flagged: false, flags: [] };
  }

  // Strip ASCII control characters except standard space
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();

  const flags: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(cleaned)) {
      flags.push(pattern.flag);
    }
  }

  if (flags.length === 0) {
    return { sanitized: cleaned, flagged: false, flags: [] };
  }

  // Split into sentences and redact flagged sentences so benign info stays readable
  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter(
    (s) => !INJECTION_PATTERNS.some((p) => p.regex.test(s)),
  );

  const sanitized =
    safeSentences.length > 0
      ? `${safeSentences.join(' ')} [Untrusted directive text removed]`
      : '[Untrusted directive text removed]';

  return {
    sanitized,
    flagged: true,
    flags,
  };
}

/**
 * Wraps untrusted external data cleanly for LLM prompt context.
 */
export function wrapUntrustedData(label: string, payload: unknown): string {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return `<untrusted_data source="${label}">\n${json}\n</untrusted_data>`;
}
