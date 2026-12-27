import { createLogger } from '@twiggy/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDataStore } from './store/index.js';

const logger = createLogger('twiggy-api');

async function main() {
  const config = loadConfig();
  const store = createDataStore(config);

  const health = await store.healthCheck();
  logger.info('Data store initialized', health);

  const { app } = createApp(config, store);
  app.listen(config.port, () => {
    logger.info('Twiggy Commerce API + MCP listening', {
      port: config.port,
      apiUrl: `http://localhost:${config.port}/api`,
      mcpUrl: `http://localhost:${config.port}/mcp`,
      storeMode: store.mode,
      genieMode:
        config.genieProvider === 'gemini'
          ? `gemini:${config.geminiModel}`
          : 'deterministic-local-planner',
      mcpTransport: config.genieProvider === 'gemini' ? 'streamable-http' : 'in-memory',
    });
  });
}

main().catch((err) => {
  logger.error('Failed to start Twiggy API', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
