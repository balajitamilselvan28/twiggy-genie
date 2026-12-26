import fs from 'node:fs';
import path from 'node:path';
import { prisma } from './client.js';
import { loadDataset } from './dataset-loader.js';
import { insertSeedBatches } from './seed-batches.js';
import { createLogger } from '@twiggy/shared';

// Load DATABASE_URL from .env.local / .env when invoked via npm workspaces (no extra dependency)
for (const candidate of [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env.local'),
  path.resolve(process.cwd(), '../../.env'),
]) {
  if (!fs.existsSync(candidate)) continue;
  for (const raw of fs.readFileSync(candidate, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

const logger = createLogger('db-seed');

async function main() {
  const { restaurants, dishes, report } = loadDataset();
  logger.info('Loaded dataset for seeding', { ...report, warningsCount: report.warnings.length });

  const startedAt = Date.now();

  // Each createMany call is atomic and skips IDs already committed by an earlier run.
  const R_BATCH = 40;
  const restaurantInsert = await insertSeedBatches(
    'Restaurant',
    restaurants,
    R_BATCH,
    async (batch) =>
      (await prisma.restaurant.createMany({ data: batch, skipDuplicates: true })).count,
    (progress) => logger.info('Restaurant seed batch committed', { ...progress }),
  );

  // Keep batches bounded so each remote PostgreSQL insert remains a small atomic statement.
  const D_BATCH = 100;
  const dishInsert = await insertSeedBatches(
    'Dish',
    dishes,
    D_BATCH,
    async (batch) => (await prisma.dish.createMany({ data: batch, skipDuplicates: true })).count,
    (progress) => logger.info('Dish seed batch committed', { ...progress }),
  );

  const [restaurantCount, dishCount, closedCount, flaggedCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
    prisma.restaurant.count({ where: { isOpen: false } }),
    prisma.restaurant.count({ where: { descriptionFlagged: true } }),
  ]);

  if (restaurantCount !== restaurants.length || dishCount !== dishes.length) {
    throw new Error(
      `Seed count verification failed: expected ${restaurants.length} restaurants and ${dishes.length} dishes, found ${restaurantCount} and ${dishCount}`,
    );
  }

  logger.info('Database seed complete', {
    durationMs: Date.now() - startedAt,
    restaurantsInserted: restaurantInsert.insertedCount,
    dishesInserted: dishInsert.insertedCount,
    restaurantCount,
    dishCount,
    closedCount,
    flaggedCount,
  });
}

main()
  .catch((err) => {
    const cause = err instanceof Error ? err.cause : undefined;
    const causeCode =
      cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string'
        ? cause.code
        : undefined;
    logger.error('Database seed failed', {
      error: err instanceof Error ? err.message : 'Unknown seed failure',
      causeName: cause instanceof Error ? cause.name : undefined,
      causeCode,
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
