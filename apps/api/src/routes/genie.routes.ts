import { Router, type RequestHandler } from 'express';
import { GenieChatSchema } from '@twiggy/shared';
import type { GenieAgentService } from '../services/genie/agent.js';

export function createGenieRouter(
  genieService: GenieAgentService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();

  /**
   * SSE streaming chat endpoint.
   * Streams real events: state, token, tool_started, tool_completed, tool_error,
   * cart_updated, preview_created, order_updated, recommendations, done, error.
   */
  router.post('/genie/chat', requireAuth, async (req, res, next) => {
    try {
      const input = GenieChatSchema.parse(req.body);
      const wantsStream =
        req.headers.accept?.includes('text/event-stream') || req.query.stream !== 'false';

      if (!wantsStream) {
        const result = await genieService.handleMessage({
          user: req.authUser!,
          bearerToken: req.authToken!,
          message: input.message,
          conversationId: input.conversationId,
        });
        res.json(result);
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const writeEvent = (type: string, data: unknown) => {
        if (!res.writableEnded) {
          res.write(`event: ${type}\n`);
          res.write(`data: ${JSON.stringify(data)}\n\n`);
        }
      };

      try {
        await genieService.handleMessage({
          user: req.authUser!,
          bearerToken: req.authToken!,
          message: input.message,
          conversationId: input.conversationId,
          onEvent: (event) => writeEvent(event.type, event.data),
        });
      } catch (err) {
        writeEvent('error', {
          message: err instanceof Error ? err.message : 'Genie agent failed.',
        });
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
    } catch (err) {
      next(err);
    }
  });

  router.get('/genie/conversations/:id', requireAuth, async (req, res) => {
    const conv = genieService.getConversation(req.authUser!.id, String(req.params.id));
    if (!conv) {
      res.status(404).json({ error: { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found.' } });
      return;
    }
    res.json({ conversation: conv });
  });

  return router;
}
