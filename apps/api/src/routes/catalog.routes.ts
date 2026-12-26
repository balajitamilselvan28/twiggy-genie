import { Router, type RequestHandler } from 'express';
import { MenuQuerySchema, SearchRestaurantsQuerySchema } from '@twiggy/shared';
import type { CatalogService } from '../services/catalog.service.js';

export function createCatalogRouter(
  catalogService: CatalogService,
  optionalAuth: RequestHandler,
): Router {
  const router = Router();

  router.get('/restaurants', optionalAuth, async (req, res, next) => {
    try {
      const query = SearchRestaurantsQuerySchema.parse(req.query);
      const result = await catalogService.searchRestaurants(query, req.authUser ?? null);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/restaurants/:id', optionalAuth, async (req, res, next) => {
    try {
      const restaurant = await catalogService.getRestaurantById(String(req.params.id), req.authUser ?? null);
      res.json({ restaurant });
    } catch (err) {
      next(err);
    }
  });

  router.get('/restaurants/:id/menu', optionalAuth, async (req, res, next) => {
    try {
      const query = MenuQuerySchema.parse(req.query);
      const excludeAllergens = query.excludeAllergens
        ? query.excludeAllergens
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const result = await catalogService.getMenu(
        String(req.params.id),
        {
          query: query.query,
          diet: query.diet,
          excludeAllergens,
          maxPrice: query.maxPrice,
          maxSpice: query.maxSpice,
          minSpice: query.minSpice,
          minRating: query.minRating,
          maxEtaMinutes: query.maxEtaMinutes,
          safeOnly: query.safeOnly,
        },
        req.authUser ?? null,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/dishes', optionalAuth, async (req, res, next) => {
    try {
      const q = SearchRestaurantsQuerySchema.parse(req.query);
      const dishes = await catalogService.searchDishes(
        {
          query: q.query,
          city: q.city,
          cuisine: q.cuisine,
          diet: q.diet,
          maxPrice: q.maxPrice,
          maxEtaMinutes: q.maxEtaMinutes,
          openOnly: q.openOnly ?? true,
          safeOnly: true,
          limit: q.limit,
        },
        req.authUser ?? null,
      );
      res.json({ dishes, total: dishes.length });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
