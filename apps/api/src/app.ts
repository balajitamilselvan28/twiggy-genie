import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createMcpRouter, type McpRouterOptions } from '@twiggy/mcp-server';
import type { AppConfig } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/error.js';
import { createAuthRateLimiters } from './middleware/rate-limit.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCartRouter } from './routes/cart.routes.js';
import { createCatalogRouter } from './routes/catalog.routes.js';
import { createGenieRouter } from './routes/genie.routes.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createOrderRouter } from './routes/order.routes.js';
import { AuthService } from './services/auth.service.js';
import { CartService } from './services/cart.service.js';
import { CatalogService } from './services/catalog.service.js';
import { DirectCommerceGateway } from './services/direct-gateway.js';
import { GenieAgentService } from './services/genie/agent.js';
import { OrderService } from './services/order.service.js';
import type { DataStore } from './store/types.js';

export interface BuiltApp {
  app: express.Express;
  services: {
    store: DataStore;
    authService: AuthService;
    catalogService: CatalogService;
    cartService: CartService;
    orderService: OrderService;
    genieService: GenieAgentService;
  };
}

export function createApp(
  config: AppConfig,
  store: DataStore,
  mcpRouterOptions?: McpRouterOptions,
): BuiltApp {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.set('trust proxy', config.nodeEnv === 'production' ? 1 : false);
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin && !config.corsOrigins.includes(origin)) {
      res.status(403).json({
        error: { code: 'CORS_ORIGIN_DENIED', message: 'Origin is not allowed.' },
      });
      return;
    }
    next();
  });

  app.use(
    cors({
      origin: (origin, cb) => {
        cb(null, Boolean(origin && config.corsOrigins.includes(origin)));
      },
      credentials: true,
      exposedHeaders: ['mcp-session-id'],
      allowedHeaders: ['Content-Type', 'Authorization', 'mcp-session-id', 'Last-Event-ID'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  const authService = new AuthService(store, config);
  const catalogService = new CatalogService(store);
  const cartService = new CartService(store, config);
  const orderService = new OrderService(store, config);
  const gateway = new DirectCommerceGateway(
    authService,
    store,
    catalogService,
    cartService,
    orderService,
  );
  const genieService = new GenieAgentService(config, gateway, catalogService, cartService);
  const { requireAuth, optionalAuth } = createAuthMiddleware(authService, store);
  const authRateLimiters = createAuthRateLimiters(config);

  // Health checks (root + /api)
  const healthRouter = createHealthRouter(
    store,
    {
      provider: config.genieProvider,
      model: config.genieProvider === 'gemini' ? config.geminiModel : 'deterministic-mcp-planner',
    },
    config.nodeEnv,
  );
  app.use(healthRouter);
  app.use('/api', healthRouter);

  // REST Commerce API
  app.use('/api', createAuthRouter(authService, requireAuth, authRateLimiters));
  app.use('/api', createCatalogRouter(catalogService, optionalAuth));
  app.use('/api', createCartRouter(cartService, requireAuth));
  app.use('/api', createOrderRouter(orderService, requireAuth));
  app.use('/api', createGenieRouter(genieService, requireAuth));

  // Genuine Streamable HTTP MCP endpoint mounted at /mcp for single-service deployment (e.g. Render)
  app.use('/mcp', createMcpRouter(gateway, mcpRouterOptions));

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Route not found.' },
    });
  });

  app.use(errorHandler);

  return {
    app,
    services: {
      store,
      authService,
      catalogService,
      cartService,
      orderService,
      genieService,
    },
  };
}
