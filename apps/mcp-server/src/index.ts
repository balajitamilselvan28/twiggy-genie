import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createLogger } from '@twiggy/shared';
import { HttpCommerceGateway } from './api-client.js';
import { createMcpRouter } from './router.js';
import { MCP_TOOL_NAMES } from './schemas.js';

const logger = createLogger('mcp-server');

const port = Number(process.env.MCP_PORT || process.env.PORT || 4100);
const commerceApiUrl = process.env.COMMERCE_API_URL || 'http://127.0.0.1:4000';
const corsOrigins = (process.env.CORS_ORIGINS || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.use(
  cors({
    origin: corsOrigins.includes('*') ? true : corsOrigins,
    exposedHeaders: ['mcp-session-id'],
    allowedHeaders: ['Content-Type', 'Authorization', 'mcp-session-id', 'Last-Event-ID'],
  }),
);
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'twiggy-mcp-server',
    transport: 'streamable-http',
    endpoint: '/mcp',
    tools: MCP_TOOL_NAMES,
    commerceApiUrl,
    timestamp: new Date().toISOString(),
  });
});

const gateway = new HttpCommerceGateway(commerceApiUrl);
app.use('/mcp', createMcpRouter(gateway));

app.listen(port, () => {
  logger.info('Twiggy MCP Server listening', {
    port,
    mcpUrl: `http://localhost:${port}/mcp`,
    commerceApiUrl,
    toolCount: MCP_TOOL_NAMES.length,
  });
});
