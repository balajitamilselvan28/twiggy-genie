import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createMcpRouter } from '@twiggy/mcp-server';
import type { AppConfig } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/error.js';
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

export function createApp(config: AppConfig, store: DataStore): BuiltApp {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(null, true);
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

  // Health checks (root + /api)
  app.use(createHealthRouter(store));
  app.use('/api', createHealthRouter(store));

  // REST Commerce API
  app.use('/api', createAuthRouter(authService, requireAuth));
  app.use('/api', createCatalogRouter(catalogService, optionalAuth));
  app.use('/api', createCartRouter(cartService, requireAuth));
  app.use('/api', createOrderRouter(orderService, requireAuth));
  app.use('/api', createGenieRouter(genieService, requireAuth));

  // Genuine Streamable HTTP MCP endpoint mounted at /mcp for single-service deployment (e.g. Render)
  app.use('/mcp', createMcpRouter(gateway));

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
