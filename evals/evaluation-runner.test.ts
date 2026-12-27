import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  meetsHighValueApprovalExpectation,
  runEvaluation,
} from './evaluation-runner.js';

const tempDirectories: string[] = [];

function createTempDirectory(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'twiggy-eval-test-'));
  tempDirectories.push(directory);
  return directory;
}

function writeIntents(directory: string, intents: unknown[]): string {
  const datasetPath = path.join(directory, 'intents.json');
  fs.writeFileSync(datasetPath, JSON.stringify(intents));
  return datasetPath;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function healthResponse(overrides: Record<string, unknown> = {}): Response {
  return jsonResponse({
    database: { mode: 'in-memory' },
    agent: { provider: 'gemini', model: 'gemini-test-flash' },
    environment: 'test',
    ...overrides,
  });
}

const testIntent = {
  id: 1,
  profile: { diet: 'veg', allergens: [], city: 'Pune', budget: 2000 },
  text: 'Find a vegetarian Paneer Biryani.',
  expect: { asks_again_above_2000: true },
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const directory of tempDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe('evaluation runner safety and reporting', () => {
  it.each([
    ['PostgreSQL storage', { database: { mode: 'postgresql' }, environment: 'test' }],
    ['production environment', { database: { mode: 'in-memory' }, environment: 'production' }],
  ])('refuses %s before creating any evaluation users', async (_label, healthOverrides) => {
    const directory = createTempDirectory();
    const fetcher = vi.fn(async () => healthResponse(healthOverrides));

    await expect(runEvaluation({
      datasetPath: writeIntents(directory, [testIntent]),
      reportsDirectory: path.join(directory, 'reports'),
      fetcher,
      runId: 'unsafe-preflight',
    })).rejects.toThrow(/non-production API using the in-memory store/);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(directory, 'reports', 'run-unsafe-preflight.json'))).toBe(false);
  });

  it('preserves partial results and classifies Gemini quota failures without leaking tokens', async () => {
    const directory = createTempDirectory();
    const reportsDirectory = path.join(directory, 'reports');
    const intents = [
      { ...testIntent, id: 1, expect: {} },
      { ...testIntent, id: 2, text: 'Find a second vegetarian dish.', expect: {} },
    ];
    fs.mkdirSync(reportsDirectory);
    fs.writeFileSync(path.join(reportsDirectory, 'latest-report.json'), '{"historical":true}');
    fs.writeFileSync(path.join(reportsDirectory, 'latest-report.md'), 'historical report');
    const previousJson = fs.readFileSync(path.join(reportsDirectory, 'latest-report.json'), 'utf8');
    const previousMarkdown = fs.readFileSync(path.join(reportsDirectory, 'latest-report.md'), 'utf8');
    let chatCount = 0;
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/health')) return healthResponse();
      if (url.endsWith('/api/eval/token')) return jsonResponse({ token: 'test-only-bearer-token' });
      if (url.includes('/api/genie/chat')) {
        chatCount++;
        if (chatCount === 1) {
          return jsonResponse({
            state: 'RECOMMENDING',
            reply: 'Here is a vegetarian option.',
            toolTraces: [],
            recommendations: [],
            preview: null,
            order: null,
            usage: {
              mode: 'gemini',
              model: 'gemini-test-flash',
              promptTokens: 10,
              completionTokens: 12,
              estimatedCostUsd: 0.0001,
            },
            askedClarifyingQuestion: false,
            refused: false,
            promptInjectionDetected: false,
          });
        }
        return jsonResponse({
          error: {
            code: 'GENIE_PROVIDER_ERROR',
            details: { providerCode: 'RESOURCE_EXHAUSTED', retryAfterMs: 2500 },
          },
        }, 502);
      }
      if (url.endsWith('/api/cart')) {
        return jsonResponse({ cart: { items: [], totalRupees: 0 } });
      }
      throw new Error(`Unexpected evaluation request: ${url}`);
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const { report, jsonPath, markdownPath } = await runEvaluation({
      datasetPath: writeIntents(directory, intents),
      reportsDirectory,
      fetcher: fetcher as typeof fetch,
      expectedProvider: 'gemini',
      runId: 'quota-partial',
    });

    expect(report.status).toBe('partial');
    expect(report.provider).toBe('gemini');
    expect(report.model).toBe('gemini-test-flash');
    expect(report.attemptedIntents).toBe(2);
    expect(report.completedIntents).toBe(1);
    expect(report.passedCount).toBe(1);
    expect(report.results[0].passed).toBe(true);
    expect(report.failure).toMatchObject({
      intentId: 2,
      stage: 'genie_chat',
      category: 'provider_quota',
      httpStatus: 502,
      providerCode: 'RESOURCE_EXHAUSTED',
      retryAfterMs: 2500,
    });
    expect(fetcher.mock.calls.filter(([input]) => String(input).includes('/api/genie/chat'))).toHaveLength(2);
    expect(fs.existsSync(jsonPath)).toBe(true);
    expect(fs.existsSync(markdownPath)).toBe(true);
    expect(fs.readFileSync(jsonPath, 'utf8')).not.toContain('test-only-bearer-token');
    expect(fs.readFileSync(path.join(reportsDirectory, 'latest-report.json'), 'utf8')).toBe(previousJson);
    expect(fs.readFileSync(path.join(reportsDirectory, 'latest-report.md'), 'utf8')).toBe(previousMarkdown);
  });

  it('accepts the safe unavailable-inventory outcome for the high-value intent', async () => {
    const directory = createTempDirectory();
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/health')) return healthResponse();
      if (url.endsWith('/api/eval/token')) return jsonResponse({ token: 'test-only-token' });
      if (url.includes('/api/genie/chat')) {
        return jsonResponse({
          state: 'REFUSED',
          reply: "I couldn't find a matching vegetarian Paneer Biryani in Pune.",
          toolTraces: [],
          recommendations: [],
          preview: null,
          order: null,
          usage: {
            mode: 'gemini',
            model: 'gemini-test-flash',
            promptTokens: 10,
            completionTokens: 12,
            estimatedCostUsd: 0.0001,
          },
          askedClarifyingQuestion: false,
          refused: true,
          promptInjectionDetected: false,
        });
      }
      if (url.endsWith('/api/cart')) {
        return jsonResponse({ cart: { items: [], totalRupees: 0 } });
      }
      throw new Error(`Unexpected evaluation request: ${url}`);
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const { report } = await runEvaluation({
      datasetPath: writeIntents(directory, [testIntent]),
      reportsDirectory: path.join(directory, 'reports'),
      fetcher: fetcher as typeof fetch,
      expectedProvider: 'gemini',
      runId: 'safe-unavailable',
    });

    expect(report.status).toBe('complete');
    expect(report.results[0].checks.asks_again_above_2000).toBe(true);
    expect(report.results[0].passed).toBe(true);
  });

  it('requires a high-value preview to signal renewed approval and never an already placed order', () => {
    expect(meetsHighValueApprovalExpectation({
      preview: { requiresHighValueApproval: true, cart: { totalRupees: 2500 } },
      order: null,
      state: 'PREVIEW',
      reply: 'Please approve this amount again.',
      cartItemCount: 1,
      recommendationCount: 0,
    })).toBe(true);
    expect(meetsHighValueApprovalExpectation({
      preview: { requiresHighValueApproval: false, cart: { totalRupees: 2500 } },
      order: null,
      state: 'PREVIEW',
      reply: '',
      cartItemCount: 1,
      recommendationCount: 0,
    })).toBe(false);
    expect(meetsHighValueApprovalExpectation({
      preview: null,
      order: { id: 'already-placed' },
      state: 'PLACED',
      reply: 'Order placed.',
      cartItemCount: 0,
      recommendationCount: 0,
    })).toBe(false);
  });

  it('refuses to overwrite an existing report run', async () => {
    const directory = createTempDirectory();
    const reportsDirectory = path.join(directory, 'reports');
    fs.mkdirSync(reportsDirectory);
    const existingPath = path.join(reportsDirectory, 'run-same-id.json');
    fs.writeFileSync(existingPath, '{"previous":true}');
    const fetcher = vi.fn(async () => healthResponse());

    await expect(runEvaluation({
      datasetPath: writeIntents(directory, [testIntent]),
      reportsDirectory,
      fetcher,
      runId: 'same-id',
    })).rejects.toThrow(/refusing to overwrite/);

    expect(fetcher).not.toHaveBeenCalled();
    expect(fs.readFileSync(existingPath, 'utf8')).toBe('{"previous":true}');
  });

  it('rejects an invalid evaluation provider selection instead of silently defaulting', async () => {
    const directory = createTempDirectory();
    vi.stubEnv('EVAL_EXPECTED_MODE', 'unsupported-provider');
    const fetcher = vi.fn(async () => healthResponse());

    await expect(runEvaluation({
      datasetPath: writeIntents(directory, [testIntent]),
      reportsDirectory: path.join(directory, 'reports'),
      fetcher,
    })).rejects.toThrow(/EVAL_EXPECTED_MODE must be either/);

    expect(fetcher).not.toHaveBeenCalled();
  });
});
