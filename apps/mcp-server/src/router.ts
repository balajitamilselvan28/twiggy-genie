import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { createLogger } from '@twiggy/shared';
import type { CommerceGateway } from './api-client.js';
import { createTwiggyMcpServer } from './server.js';

const logger = createLogger('mcp-transport');

interface SessionEntry {
  transport: StreamableHTTPServerTransport;
  userId: string;
  token: string;
  createdAt: number;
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
export function createMcpRouter(gateway: CommerceGateway): Router {
  const router = Router();
  const sessions = new Map<string, SessionEntry>();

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

      if (sessionId && sessions.has(sessionId)) {
        const entry = sessions.get(sessionId)!;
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
        await entry.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!sessionId && isInitializeRequest(req.body)) {
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            sessions.set(newSessionId, {
              transport,
              userId: auth.userId,
              token: auth.token,
              createdAt: Date.now(),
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

      if (sessionId && !sessions.has(sessionId)) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: {
            code: -32004,
            message: 'Session not found. Please initialize a new MCP session.',
          },
          id: null,
        });
        return;
      }

      // Stateless fallback for direct JSON-RPC calls without an initialize session header
      const statelessTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      const mcpServer = createTwiggyMcpServer(gateway, auth.token);
      res.on('close', () => {
        statelessTransport.close().catch(() => {});
        mcpServer.close().catch(() => {});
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
    if (!sessionId || !sessions.has(sessionId)) {
      res.status(400).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Bad Request: No valid mcp-session-id header provided.',
        },
        id: null,
      });
      return;
    }

    const entry = sessions.get(sessionId)!;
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
  });

  router.delete('/', async (req: Request, res: Response) => {
    const auth = await authenticate(req, res);
    if (!auth) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (!sessionId || !sessions.has(sessionId)) {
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

    const entry = sessions.get(sessionId)!;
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
    sessions.delete(sessionId);
  });

  return router;
}
