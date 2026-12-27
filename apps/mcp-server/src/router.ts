import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { createLogger } from '@twiggy/shared';
import type { CommerceGateway } from './api-client.js';
import { McpSessionRegistry } from './session-registry.js';
import { createTwiggyMcpServer } from './server.js';

const logger = createLogger('mcp-transport');

export interface McpRouterOptions {
  sessionTtlMs?: number;
  cleanupIntervalMs?: number;
  now?: () => number;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token?.trim()) return null;
  return token.trim();
}

/**
 * Genuine Streamable HTTP MCP Express router.
 * Enforces Authorization: Bearer <token> on every POST / GET / DELETE /mcp request,
 * binds each MCP session strictly to the authenticated userId to prevent session hijacking.
 */
export function createMcpRouter(gateway: CommerceGateway, options: McpRouterOptions = {}): Router {
  const router = Router();
  const sessionTtlMs = options.sessionTtlMs ?? parseSessionTtl(process.env.MCP_SESSION_TTL_MS);
  const now = options.now ?? Date.now;
  const sessions = new McpSessionRegistry<StreamableHTTPServerTransport>(sessionTtlMs);
  const cleanupIntervalMs =
    options.cleanupIntervalMs ?? Math.min(sessionTtlMs, 60_000);
  if (cleanupIntervalMs > 0) {
    const cleanupTimer = setInterval(() => {
      void sessions.cleanupExpired(now());
    }, cleanupIntervalMs);
    cleanupTimer.unref();
  }

  const authenticate = async (req: Request, res: Response): Promise<{ token: string; userId: string } | null> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Unauthorized: Authorization: Bearer <token> header is required.',
        },
        id: null,
      });
      return null;
    }

    try {
      const verified = await gateway.verifyToken(token);
      return { token, userId: verified.userId };
    } catch {
      res.status(401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Unauthorized: Invalid or expired bearer token.',
        },
        id: null,
      });
      return null;
    }
  };

  router.post('/', async (req: Request, res: Response) => {
    const auth = await authenticate(req, res);
    if (!auth) return;

    try {
      const sessionId = req.headers['mcp-session-id'] as string | undefined;

      if (sessionId) {
        const entry = sessions.get(sessionId, now());
        if (!entry) {
          res.status(404).json({
            jsonrpc: '2.0',
            error: {
              code: -32004,
              message: 'Session not found or expired. Please initialize a new MCP session.',
            },
            id: null,
          });
          return;
        }
        // Strict session-to-user ownership check
        if (entry.userId !== auth.userId) {
          res.status(403).json({
            jsonrpc: '2.0',
            error: {
              code: -32003,
              message: 'Forbidden: MCP session belongs to a different user.',
            },
            id: null,
          });
          return;
        }
        sessions.touch(sessionId, now());
        await entry.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!sessionId && isInitializeRequest(req.body)) {
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            const initializedAt = now();
            sessions.set(newSessionId, {
              transport,
              userId: auth.userId,
              createdAt: initializedAt,
              lastActivityAt: initializedAt,
            });
            logger.info('MCP session initialized', { sessionId: newSessionId, userId: auth.userId });
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            sessions.delete(transport.sessionId);
            logger.info('MCP session closed', { sessionId: transport.sessionId });
          }
        };

        const mcpServer = createTwiggyMcpServer(gateway, auth.token);
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      // Stateless fallback for direct JSON-RPC calls without an initialize session header
      const statelessTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      const mcpServer = createTwiggyMcpServer(gateway, auth.token);
      res.on('close', () => {
        void closeMcpResource('transport', () => statelessTransport.close());
        void closeMcpResource('server', () => mcpServer.close());
      });
      await mcpServer.connect(statelessTransport);
      await statelessTransport.handleRequest(req, res, req.body);
    } catch (err) {
      logger.error('MCP POST handler error', {
        error: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal MCP server error.',
          },
          id: null,
        });
      }
    }
  });

  router.get('/', async (req: Request, res: Response) => {
    const auth = await authenticate(req, res);
    if (!auth) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    const entry = sessionId ? sessions.get(sessionId, now()) : undefined;
    if (!sessionId || !entry) {
      res.status(404).json({
        jsonrpc: '2.0',
        error: {
          code: -32004,
          message: 'Session not found or expired.',
        },
        id: null,
      });
      return;
    }

    if (entry.userId !== auth.userId) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: {
          code: -32003,
          message: 'Forbidden: MCP session belongs to a different user.',
        },
        id: null,
      });
      return;
    }

    sessions.touch(sessionId, now());
    await entry.transport.handleRequest(req, res);
  });

  router.delete('/', async (req: Request, res: Response) => {
    const auth = await authenticate(req, res);
    if (!auth) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    const entry = sessionId ? sessions.get(sessionId, now()) : undefined;
    if (!sessionId || !entry) {
      res.status(404).json({
        jsonrpc: '2.0',
        error: {
          code: -32004,
          message: 'Session not found.',
        },
        id: null,
      });
      return;
    }

    if (entry.userId !== auth.userId) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: {
          code: -32003,
          message: 'Forbidden: MCP session belongs to a different user.',
        },
        id: null,
      });
      return;
    }

    await entry.transport.handleRequest(req, res);
    await sessions.removeAndClose(sessionId);
  });

  return router;
}

async function closeMcpResource(resource: string, close: () => Promise<void>): Promise<void> {
  try {
    await close();
  } catch (error) {
    logger.error('Failed to close stateless MCP resource', {
      resource,
      errorType: error instanceof Error ? error.name : 'UnknownError',
    });
  }
}

function parseSessionTtl(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 30 * 60 * 1000;
  const ttl = Number(value);
  if (!Number.isSafeInteger(ttl) || ttl <= 0) {
    throw new Error('MCP_SESSION_TTL_MS must be a positive integer.');
  }
  return ttl;
}
