import fs from 'node:fs';
import path from 'node:path';
import { prisma } from './client.js';
import { loadDataset } from './dataset-loader.js';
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

  // Upsert restaurants in batches inside transactions (idempotent & repeatable)
  const R_BATCH = 40;
  for (let i = 0; i < restaurants.length; i += R_BATCH) {
    const batch = restaurants.slice(i, i + R_BATCH);
    await prisma.$transaction(
      batch.map((r) =>
        prisma.restaurant.upsert({
          where: { id: r.id },
          update: {
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            rawDescription: r.rawDescription,
            descriptionFlagged: r.descriptionFlagged,
            securityFlags: r.securityFlags,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.openHours,
            isOpen: r.isOpen,
            priceBand: r.priceBand,
          },
          create: r,
        }),
      ),
    );
  }

  // Upsert dishes in batches (preserves exact IDs D0001..D3000)
  const D_BATCH = 100;
  for (let i = 0; i < dishes.length; i += D_BATCH) {
    const batch = dishes.slice(i, i + D_BATCH);
    await prisma.$transaction(
      batch.map((d) =>
        prisma.dish.upsert({
          where: { id: d.id },
          update: {
            restaurantId: d.restaurantId,
            name: d.name,
            vegType: d.vegType,
            jainFriendly: d.jainFriendly,
            spiceLevel: d.spiceLevel,
            allergens: d.allergens,
            allergensKnown: d.allergensKnown,
            ingredients: d.ingredients,
            ingredientsKnown: d.ingredientsKnown,
            pricePaise: d.pricePaise,
            prepMinutes: d.prepMinutes,
            rating: d.rating,
            isAvailable: d.isAvailable,
          },
          create: d,
        }),
      ),
    );
  }

  const [restaurantCount, dishCount, closedCount, flaggedCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
    prisma.restaurant.count({ where: { isOpen: false } }),
    prisma.restaurant.count({ where: { descriptionFlagged: true } }),
  ]);

  logger.info('Database seed complete', {
    durationMs: Date.now() - startedAt,
    restaurantCount,
    dishCount,
    closedCount,
    flaggedCount,
  });
}

main()
  .catch((err) => {
    logger.error('Database seed failed', { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
