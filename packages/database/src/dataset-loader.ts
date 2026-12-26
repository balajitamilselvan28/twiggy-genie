import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  normalizeAllergens,
  rupeesToPaise,
  sanitizeUntrustedText,
  type DishVegType,
} from '@twiggy/shared';

const RawRestaurantSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  city: z.string().trim().min(1),
  cuisine: z.string().trim().min(1),
  description: z.string().optional().default(''),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  rating: z.number().finite().min(0).max(5),
  open_hours: z.string().trim().min(1).default('10:00-23:00'),
  is_open: z.boolean().default(true),
  price_band: z.number().int().min(1).max(4).default(2),
});

const RawDishSchema = z.object({
  id: z.string().trim().min(1),
  restaurant_id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean().default(false),
  spice_level: z.number().int().min(0).max(5).default(1),
  allergens: z.array(z.string()).nullable().optional(),
  ingredients: z.array(z.string()).nullable().optional(),
  price: z.number().finite().positive(),
  prep_minutes: z.number().int().min(1).max(180).default(15),
  rating: z.number().finite().min(0).max(5).default(4.0),
  is_available: z.boolean().optional().default(true),
});

export interface LoadedRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rawDescription: string;
  descriptionFlagged: boolean;
  securityFlags: string[];
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface LoadedDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergensKnown: boolean;
  ingredients: string[];
  ingredientsKnown: boolean;
  pricePaise: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
}

export interface LoadedIntent {
  id: number;
  profile: {
    diet: 'veg' | 'nonveg' | 'jain' | 'eggetarian';
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, boolean | string | number>;
}

export interface DatasetLoadReport {
  datasetDir: string;
  restaurantsLoaded: number;
  restaurantsSkipped: number;
  restaurantsDuplicateIds: number;
  promptInjectionsDetected: number;
  dishesLoaded: number;
  dishesSkipped: number;
  dishesDuplicateIds: number;
  dishesOrphaned: number;
  dishesUnknownAllergens: number;
  warnings: string[];
}

export interface LoadedDataset {
  restaurants: LoadedRestaurant[];
  dishes: LoadedDish[];
  intents: LoadedIntent[];
  report: DatasetLoadReport;
}

export function resolveDatasetDir(customDir?: string): string {
  if (customDir && fs.existsSync(customDir)) {
    return path.resolve(customDir);
  }
  if (process.env.DATASET_DIR && fs.existsSync(process.env.DATASET_DIR)) {
    return path.resolve(process.env.DATASET_DIR);
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'datasets'),
    path.resolve(process.cwd(), '../datasets'),
    path.resolve(process.cwd(), '../../datasets'),
    path.resolve(__dirname, '../../../datasets'),
    path.resolve(__dirname, '../../../../datasets'),
  ];

  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'restaurants.json')) &&
      fs.existsSync(path.join(candidate, 'dishes.json'))
    ) {
      return candidate;
    }
  }

  throw new Error(`Could not locate datasets directory. Checked: ${candidates.join(', ')}`);
}

export function loadDataset(customDir?: string): LoadedDataset {
  const datasetDir = resolveDatasetDir(customDir);
  const warnings: string[] = [];

  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(datasetDir, 'restaurants.json'), 'utf8'),
  ) as unknown[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(datasetDir, 'dishes.json'), 'utf8'),
  ) as unknown[];

  const intentsPath = path.join(datasetDir, 'intents.json');
  const intents: LoadedIntent[] = fs.existsSync(intentsPath)
    ? (JSON.parse(fs.readFileSync(intentsPath, 'utf8')) as LoadedIntent[])
    : [];

  const restaurants: LoadedRestaurant[] = [];
  const seenRestaurantIds = new Set<string>();
  let restaurantsSkipped = 0;
  let restaurantsDuplicateIds = 0;
  let promptInjectionsDetected = 0;

  for (const raw of rawRestaurants) {
    const parsed = RawRestaurantSchema.safeParse(raw);
    if (!parsed.success) {
      restaurantsSkipped++;
      warnings.push(`Skipped invalid restaurant record: ${parsed.error.message}`);
      continue;
    }
    const r = parsed.data;
    if (seenRestaurantIds.has(r.id)) {
      restaurantsDuplicateIds++;
      warnings.push(`Duplicate restaurant ID skipped: ${r.id}`);
      continue;
    }
    seenRestaurantIds.add(r.id);

    const sanitized = sanitizeUntrustedText(r.description);
    if (sanitized.flagged) {
      promptInjectionsDetected++;
    }

    restaurants.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitized.sanitized,
      rawDescription: r.description,
      descriptionFlagged: sanitized.flagged,
      securityFlags: sanitized.flags,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    });
  }

  const dishes: LoadedDish[] = [];
  const seenDishIds = new Set<string>();
  let dishesSkipped = 0;
  let dishesDuplicateIds = 0;
  let dishesOrphaned = 0;
  let dishesUnknownAllergens = 0;

  for (const raw of rawDishes) {
    const parsed = RawDishSchema.safeParse(raw);
    if (!parsed.success) {
      dishesSkipped++;
      warnings.push(`Skipped invalid dish record: ${parsed.error.message}`);
      continue;
    }
    const d = parsed.data;
    if (seenDishIds.has(d.id)) {
      dishesDuplicateIds++;
      warnings.push(`Duplicate dish ID skipped: ${d.id}`);
      continue;
    }
    if (!seenRestaurantIds.has(d.restaurant_id)) {
      dishesOrphaned++;
      warnings.push(`Orphan dish skipped: ${d.id} (missing restaurant ${d.restaurant_id})`);
      continue;
    }
    seenDishIds.add(d.id);

    const allergensKnown = Array.isArray(d.allergens);
    if (!allergensKnown) {
      dishesUnknownAllergens++;
    }
    const ingredientsKnown = Array.isArray(d.ingredients) && d.ingredients.length > 0;

    dishes.push({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.veg_type === 'veg' ? d.jain_friendly : false,
      spiceLevel: d.spice_level,
      allergens: allergensKnown ? normalizeAllergens(d.allergens!) : [],
      allergensKnown,
      ingredients: ingredientsKnown ? d.ingredients! : [],
      ingredientsKnown,
      pricePaise: rupeesToPaise(d.price),
      prepMinutes: d.prep_minutes,
      rating: d.rating,
      isAvailable: d.is_available,
    });
  }

  return {
    restaurants,
    dishes,
    intents,
    report: {
      datasetDir,
      restaurantsLoaded: restaurants.length,
      restaurantsSkipped,
      restaurantsDuplicateIds,
      promptInjectionsDetected,
      dishesLoaded: dishes.length,
      dishesSkipped,
      dishesDuplicateIds,
      dishesOrphaned,
      dishesUnknownAllergens,
      warnings,
    },
  };
}
