import { createServer } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MCP_TOOL_NAMES } from '@twiggy/mcp-server';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { InMemoryDataStore } from '../store/memory-store.js';

const { generateContent } = vi.hoisted(() => ({
  generateContent: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  FunctionCallingConfigMode: { AUTO: 'AUTO' },
}));

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not reserve an API test port.');
  }
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}

async function startGeminiTestApi() {
  const port = await reservePort();
  const config = {
    ...loadConfig(),
    nodeEnv: 'test',
    port,
    jwtSecret: 'gemini-test-jwt-secret-key-at-least-32-bytes',
    genieProvider: 'gemini' as const,
    geminiApiKey: 'test-key-not-a-real-credential',
    geminiModel: 'gemini-3.6-flash',
    mcpServerUrl: `http://127.0.0.1:${port}/mcp`,
    enableInMemoryFallback: true,
  };
  const built = createApp(config, new InMemoryDataStore());
  const server = built.app.listen(port, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', resolve);
  });
  return { server, apiUrl: `http://127.0.0.1:${port}`, services: built.services };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function createTestToken(apiUrl: string): Promise<string> {
  const response = await fetch(`${apiUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }),
  });
  if (response.status !== 201) throw new Error('Could not create Gemini test user.');
  return ((await response.json()) as { token: string }).token;
}

async function postChat(apiUrl: string, token: string, message: string): Promise<Response> {
  return fetch(`${apiUrl}/api/genie/chat?stream=false`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message }),
  });
}

describe('Gemini Genie provider', () => {
  let server: Server | undefined;

  beforeEach(() => {
    generateContent.mockReset();
  });

  afterEach(async () => {
    if (server) {
      await closeServer(server);
      server = undefined;
    }
  });

  it('uses Gemini function calling and the authenticated Streamable HTTP MCP client', async () => {
    const toolCall = {
      name: 'search_restaurants',
      id: 'call-search-1',
      args: { city: 'Bengaluru', openOnly: true },
    };
    generateContent
      .mockResolvedValueOnce({
        functionCalls: [toolCall],
        candidates: [{ content: { role: 'model', parts: [{ functionCall: toolCall }] } }],
        usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 5, totalTokenCount: 35 },
        text: '',
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        candidates: [{ content: { role: 'model', parts: [{ text: 'I found restaurants.' }] } }],
        usageMetadata: { promptTokenCount: 60, candidatesTokenCount: 8, totalTokenCount: 68 },
        text: 'I found restaurants.',
      });

    const api = await startGeminiTestApi();
    server = api.server;
    const tokenResponse = await fetch(`${api.apiUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }),
    });
    expect(tokenResponse.status).toBe(201);
    const { token } = (await tokenResponse.json()) as { token: string };

    const chatResponse = await fetch(`${api.apiUrl}/api/genie/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ message: 'Find an open restaurant in Bengaluru.' }),
    });
    expect(chatResponse.status).toBe(200);
    const stream = await chatResponse.text();
    const doneEvent = stream.split('\n\n').find((event) => event.startsWith('event: done'));
    expect(stream).toContain('event: tool_completed');
    expect(stream).toContain('event: token');
    expect(doneEvent).toBeTruthy();
    const doneData = doneEvent?.split('data: ')[1];
    if (!doneData) throw new Error('Gemini SSE stream did not include the completed turn.');
    const turn = JSON.parse(doneData) as {
      reply: string;
      toolTraces: Array<{ toolName: string; status: string }>;
      usage: { mode: string; model: string; promptTokens: number; completionTokens: number };
    };

    expect(turn.reply).toBe('I found restaurants.');
    expect(turn.toolTraces.map((trace) => [trace.toolName, trace.status])).toEqual([
      ['search_restaurants', 'completed'],
    ]);
    expect(turn.usage).toMatchObject({
      mode: 'gemini',
      model: 'gemini-3.6-flash',
      promptTokens: 90,
      completionTokens: 13,
    });
    expect(generateContent).toHaveBeenCalledTimes(2);
    const firstRequest = generateContent.mock.calls[0]?.[0];
    expect(
      firstRequest.config.tools[0].functionDeclarations.map(
        (declaration: { name: string }) => declaration.name,
      ).sort(),
    ).toEqual([...MCP_TOOL_NAMES].sort());
    const placeDeclaration = firstRequest.config.tools[0].functionDeclarations.find(
      (declaration: { name: string }) => declaration.name === 'place_order',
    );
    expect(placeDeclaration.parametersJsonSchema.properties).not.toHaveProperty('highValueConfirmed');
    expect(firstRequest.config.httpOptions).toMatchObject({
      timeout: 60_000,
      retryOptions: { attempts: 1 },
    });
    const followupRequest = generateContent.mock.calls[1]?.[0];
    const functionResponse =
      followupRequest.contents[followupRequest.contents.length - 1].parts[0].functionResponse;
    expect(functionResponse.name).toBe('search_restaurants');
    expect(functionResponse.id).toBe(toolCall.id);
    expect(functionResponse.response.output).toContain('<untrusted_data source="search_restaurants">');
  });

  it('blocks Gemini from previewing and placing an order in the same turn without user approval', async () => {
    const previewCall = {
      name: 'preview_order',
      id: 'call-preview-1',
      args: {},
    };
    generateContent
      .mockResolvedValueOnce({
        functionCalls: [previewCall],
        candidates: [{ content: { role: 'model', parts: [{ functionCall: previewCall }] } }],
        text: '',
      })
      .mockImplementationOnce(async (request) => {
        const output =
          request.contents[request.contents.length - 1].parts[0].functionResponse.response.output;
        const json = output.match(/<untrusted_data[^>]*>\n([\s\S]*?)\n<\/untrusted_data>/)?.[1];
        if (!json) throw new Error('Expected preview tool response in Gemini continuation.');
        const { preview } = JSON.parse(json);
        const placeCall = {
          name: 'place_order',
          id: 'call-place-1',
          args: { confirmationId: preview.confirmationId, highValueConfirmed: true },
        };
        return {
          functionCalls: [placeCall],
          candidates: [{ content: { role: 'model', parts: [{ functionCall: placeCall }] } }],
          text: '',
        };
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        candidates: [{
          content: {
            role: 'model',
            parts: [{ text: 'Please use the order preview to approve before placing.' }],
          },
        }],
        text: 'Please use the order preview to approve before placing.',
      });

    const api = await startGeminiTestApi();
    server = api.server;
    const token = await createTestToken(api.apiUrl);
    await fetch(`${api.apiUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dishId: 'D0001', quantity: 1 }),
    });

    const chatResponse = await postChat(api.apiUrl, token, 'Order this and complete checkout.');
    expect(chatResponse.status).toBe(200);
    const turn = (await chatResponse.json()) as {
      order: unknown;
      toolTraces: Array<{ toolName: string; status: string; error?: string }>;
    };
    expect(turn.order).toBeNull();
    expect(turn.toolTraces.map(({ toolName, status }) => [toolName, status])).toEqual([
      ['preview_order', 'completed'],
      ['place_order', 'error'],
    ]);
    expect(turn.toolTraces[1]?.error).toContain('approval');
    expect(generateContent).toHaveBeenCalledTimes(3);
  });

  it('surfaces Gemini provider failures without falling back to the local planner', async () => {
    generateContent.mockRejectedValueOnce(
      Object.assign(new Error('Quota exceeded for this API key.'), { status: 429 }),
    );
    const api = await startGeminiTestApi();
    server = api.server;
    const tokenResponse = await fetch(`${api.apiUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }),
    });
    const { token } = (await tokenResponse.json()) as { token: string };

    const chatResponse = await fetch(`${api.apiUrl}/api/genie/chat?stream=false`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: 'Find me a vegetarian restaurant.' }),
    });
    expect(chatResponse.status).toBe(502);
    expect(await chatResponse.json()).toMatchObject({
      error: {
        code: 'GENIE_PROVIDER_ERROR',
        message: expect.stringContaining('quota is exhausted'),
      },
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('recovers from a transient 503 before executing any MCP tool', async () => {
    generateContent
      .mockRejectedValueOnce(
        Object.assign(new Error('temporary provider outage'), { status: 503 }),
      )
      .mockResolvedValueOnce({
        functionCalls: undefined,
        candidates: [{ content: { role: 'model', parts: [{ text: 'I can help with that.' }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14 },
        text: 'I can help with that.',
      });
    const api = await startGeminiTestApi();
    server = api.server;
    const token = await createTestToken(api.apiUrl);
    const searchSpy = vi.spyOn(api.services.catalogService, 'searchRestaurants');
    const chatResponse = await postChat(api.apiUrl, token, 'Suggest vegetarian food.');

    expect(chatResponse.status).toBe(200);
    expect((await chatResponse.json()).reply).toBe('I can help with that.');
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(searchSpy).not.toHaveBeenCalled();
    expect(generateContent.mock.calls[0]?.[0].contents).toEqual(
      generateContent.mock.calls[1]?.[0].contents,
    );
  });

  it('retries a function-result continuation without re-executing its MCP tool', async () => {
    const toolCall = {
      name: 'search_restaurants',
      id: 'call-search-retry',
      args: { city: 'Bengaluru', openOnly: true },
    };
    generateContent
      .mockResolvedValueOnce({
        functionCalls: [toolCall],
        candidates: [{ content: { role: 'model', parts: [{ functionCall: toolCall }] } }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 6, totalTokenCount: 26 },
        text: '',
      })
      .mockRejectedValueOnce(
        Object.assign(new Error('temporary provider outage'), { status: 503 }),
      )
      .mockResolvedValueOnce({
        functionCalls: undefined,
        candidates: [{ content: { role: 'model', parts: [{ text: 'Found options.' }] } }],
        usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 8, totalTokenCount: 88 },
        text: 'Found options.',
      });
    const api = await startGeminiTestApi();
    server = api.server;
    const token = await createTestToken(api.apiUrl);
    const searchSpy = vi.spyOn(api.services.catalogService, 'searchRestaurants');
    const chatResponse = await postChat(api.apiUrl, token, 'Find vegetarian restaurants.');

    expect(chatResponse.status).toBe(200);
    const turn = (await chatResponse.json()) as {
      reply: string;
      toolTraces: Array<{ toolName: string; status: string }>;
    };
    expect(turn.reply).toBe('Found options.');
    expect(turn.toolTraces.map((trace) => [trace.toolName, trace.status])).toEqual([
      ['search_restaurants', 'completed'],
    ]);
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(generateContent.mock.calls[1]?.[0].contents).toEqual(
      generateContent.mock.calls[2]?.[0].contents,
    );
    const continuation = generateContent.mock.calls[2]?.[0].contents;
    const functionResponse = continuation[continuation.length - 1].parts[0].functionResponse;
    expect(functionResponse).toMatchObject({
      name: toolCall.name,
      id: toolCall.id,
    });
  });

  it('reports exhausted retries with sanitized status, code, and request stage', async () => {
    generateContent.mockRejectedValue(
      Object.assign(
        new Error(
          JSON.stringify({
            error: {
              code: 503,
              status: 'UNAVAILABLE',
              message: 'Temporary provider outage',
              details: [
                {
                  '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                  retryDelay: '0.05s',
                },
              ],
            },
          }),
        ),
        { status: 503 },
      ),
    );
    const api = await startGeminiTestApi();
    server = api.server;
    const token = await createTestToken(api.apiUrl);
    const chatResponse = await postChat(api.apiUrl, token, 'Suggest vegetarian food.');

    expect(chatResponse.status).toBe(502);
    expect(await chatResponse.json()).toMatchObject({
      error: {
        code: 'GENIE_PROVIDER_ERROR',
        details: {
          stage: 'initial_generation',
          status: 503,
          providerCode: 'UNAVAILABLE',
          attempt: 3,
          maxAttempts: 3,
          retries: 2,
          retryAfterMs: 50,
        },
      },
    });
    expect(generateContent).toHaveBeenCalledTimes(3);
  });

  it('retries network failures but does not retry invalid requests', async () => {
    generateContent
      .mockRejectedValueOnce(
        Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }),
      )
      .mockResolvedValueOnce({
        functionCalls: undefined,
        candidates: [{ content: { role: 'model', parts: [{ text: 'Here are some options.' }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
        text: 'Here are some options.',
      });
    const api = await startGeminiTestApi();
    server = api.server;
    const token = await createTestToken(api.apiUrl);
    const recoveredResponse = await postChat(api.apiUrl, token, 'Suggest vegetarian food.');
    expect(recoveredResponse.status).toBe(200);
    expect(generateContent).toHaveBeenCalledTimes(2);

    generateContent.mockReset();
    generateContent.mockRejectedValueOnce(
      Object.assign(new Error('Invalid tool schema.'), {
        status: 400,
        code: 'INVALID_ARGUMENT',
      }),
    );
    const failedResponse = await postChat(api.apiUrl, token, 'Try an invalid request.');
    expect(failedResponse.status).toBe(502);
    expect(await failedResponse.json()).toMatchObject({
      error: {
        code: 'GENIE_PROVIDER_ERROR',
        message: expect.stringContaining('rejected an invalid request'),
        details: { status: 400, providerCode: 'INVALID_ARGUMENT', retries: 0 },
      },
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('rejects mismatched function-call pairs before invoking MCP', async () => {
    const functionCall = {
      name: 'search_restaurants',
      id: 'provider-id',
      args: { city: 'Bengaluru' },
    };
    generateContent.mockResolvedValueOnce({
      functionCalls: [functionCall],
      candidates: [{
        content: {
          role: 'model',
          parts: [{ functionCall: { ...functionCall, id: 'mismatched-id' } }],
        },
      }],
      text: '',
    });
    const api = await startGeminiTestApi();
    server = api.server;
    const token = await createTestToken(api.apiUrl);
    const searchSpy = vi.spyOn(api.services.catalogService, 'searchRestaurants');
    const chatResponse = await postChat(api.apiUrl, token, 'Find restaurants.');

    expect(chatResponse.status).toBe(502);
    expect(await chatResponse.json()).toMatchObject({
      error: {
        code: 'GENIE_PROVIDER_RESPONSE_ERROR',
        details: {
          providerCode: 'MALFORMED_FUNCTION_CALL_RESPONSE',
          retryable: false,
          retries: 0,
        },
      },
    });
    expect(searchSpy).not.toHaveBeenCalled();
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('reports temporary Gemini unavailability without falling back', async () => {
    generateContent.mockRejectedValue(
      Object.assign(new Error('provider error'), { status: 503 }),
    );
    const api = await startGeminiTestApi();
    server = api.server;
    const tokenResponse = await fetch(`${api.apiUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }),
    });
    const { token } = (await tokenResponse.json()) as { token: string };

    const chatResponse = await fetch(`${api.apiUrl}/api/genie/chat?stream=false`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: 'Find me a vegetarian restaurant.' }),
    });
    expect(chatResponse.status).toBe(502);
    expect(await chatResponse.json()).toMatchObject({
      error: {
        code: 'GENIE_PROVIDER_ERROR',
        message: expect.stringContaining('temporarily unavailable'),
      },
    });
    expect(generateContent).toHaveBeenCalledTimes(3);
  });

  it('requires a Gemini key instead of silently selecting the local planner', () => {
    const config = {
      ...loadConfig(),
      genieProvider: 'gemini' as const,
      geminiApiKey: undefined,
    };
    expect(() => createApp(config, new InMemoryDataStore())).toThrow(
      'GEMINI_API_KEY is required when GENIE_PROVIDER=gemini.',
    );
  });
});
