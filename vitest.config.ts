import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: {
    jsx: {
      runtime: 'automatic',
    },
  },
  test: {
    environment: 'node',
    include: [
      'apps/api/src/tests/**/*.test.ts',
      'apps/mcp-server/src/**/*.test.ts',
      'apps/web/src/**/*.test.{ts,tsx}',
      'evals/**/*.test.ts',
    ],
    testTimeout: 30000,
  },
});
