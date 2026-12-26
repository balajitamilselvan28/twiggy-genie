import {
  calculateEta,
  evaluateDishSafety,
  normalizeAllergens,
  paiseToRupees,
  resolveUserCoords,
  rupeesToPaise,
  sanitizeUntrustedText,
  type DietType,
  type DishDTO,
  type RestaurantDTO,
} from '@twiggy/shared';
import { AppError } from '../errors.js';
import type { DataStore, StoredDish, StoredRestaurant, StoredUser } from '../store/types.js';

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: DietType;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  openOnly?: boolean;
  limit?: number;
}

export interface MenuFilterParams {
  query?: string;
  diet?: DietType;
  excludeAllergens?: string[];
  maxPrice?: number;
  maxSpice?: number;
  minSpice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  safeOnly?: boolean;
}

function toRestaurantDTO(
  r: StoredRestaurant,
  userCoords: { lat: number; lng: number },
  avgPrepMinutes = 15,
): RestaurantDTO {
  const sanitized = sanitizeUntrustedText(r.rawDescription || r.description);
  const { distanceKm, etaMinutes } = calculateEta(avgPrepMinutes, { lat: r.lat, lng: r.lng }, userCoords);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: sanitized.sanitized,
    untrustedDescription: r.descriptionFlagged || sanitized.flagged,
    securityFlags: Array.from(new Set([...(r.securityFlags || []), ...sanitized.flags])),
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.openHours,
    isOpen: r.isOpen,
    priceBand: r.priceBand,
    distanceKm,
    estimatedEtaMinutes: etaMinutes,
  };
}

function toDishDTO(
  d: StoredDish,
  restaurant: StoredRestaurant,
  user: StoredUser | null,
  effectiveDiet?: DietType,
  extraAllergens: string[] = [],
): DishDTO {
  const userCoords = resolveUserCoords(
    user?.profile.city ?? restaurant.city,
    user?.profile.lat,
    user?.profile.lng,
  );
  const { etaMinutes } = calculateEta(
    d.prepMinutes,
    { lat: restaurant.lat, lng: restaurant.lng },
    userCoords,
  );

  let dietCompatible: boolean | undefined;
  let allergenSafe: boolean | undefined;
  let compatibilityReasons: string[] | undefined;
  let safetyNotices: string[] | undefined;

  if (user || effectiveDiet || extraAllergens.length > 0) {
    const profileDiet = effectiveDiet ?? user?.profile.diet ?? 'nonveg';
    const profileAllergens = normalizeAllergens([
      ...(user?.profile.allergens ?? []),
      ...extraAllergens,
    ]);
    const evalResult = evaluateDishSafety(d, {
      diet: profileDiet,
      allergens: profileAllergens,
    });
    dietCompatible = evalResult.dietCompatible;
    allergenSafe = evalResult.allergenSafe;
    compatibilityReasons = evalResult.violations.map((v) => v.message);
    safetyNotices = evalResult.notices;
  }

  return {
    id: d.id,
    restaurantId: d.restaurantId,
    restaurantName: restaurant.name,
    name: d.name,
    vegType: d.vegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: d.allergens,
    allergensKnown: d.allergensKnown,
    ingredientsKnown: d.ingredientsKnown,
    ingredients: d.ingredients,
    pricePaise: d.pricePaise,
    priceRupees: paiseToRupees(d.pricePaise),
    prepMinutes: d.prepMinutes,
    rating: d.rating,
    isAvailable: d.isAvailable,
    etaMinutes,
    dietCompatible,
    allergenSafe,
    compatibilityReasons,
    safetyNotices,
  };
}

export class CatalogService {
  constructor(private store: DataStore) {}

  async searchRestaurants(
    params: SearchRestaurantsParams,
    user: StoredUser | null,
  ): Promise<{ restaurants: RestaurantDTO[]; total: number; appliedFilters: Record<string, unknown> }> {
    const effectiveCity = params.city || user?.profile.city || undefined;
    const effectiveDiet = params.diet ?? user?.profile.diet;
    const maxPricePaise = params.maxPrice !== undefined ? rupeesToPaise(params.maxPrice) : undefined;
    const limit = params.limit ?? 20;

    const userCoords = resolveUserCoords(
      effectiveCity ?? user?.profile.city ?? 'Bengaluru',
      user?.profile.lat,
      user?.profile.lng,
    );

    const candidates = await this.store.listRestaurants({
      query: params.query,
      city: effectiveCity,
      cuisine: params.cuisine,
      minRating: params.minRating,
      openOnly: params.openOnly,
    });

    const filtered: RestaurantDTO[] = [];

    for (const r of candidates) {
      const dishes = await this.store.listDishesByRestaurant(r.id);
      const avgPrep =
        dishes.length > 0
          ? Math.round(dishes.reduce((sum, d) => sum + d.prepMinutes, 0) / dishes.length)
          : 15;
      const dto = toRestaurantDTO(r, userCoords, avgPrep);

      if (params.maxEtaMinutes !== undefined) {
        const minDishPrep = dishes.length > 0 ? Math.min(...dishes.map((d) => d.prepMinutes)) : 15;
        const fastest = calculateEta(minDishPrep, { lat: r.lat, lng: r.lng }, userCoords).etaMinutes;
        if (fastest > params.maxEtaMinutes) continue;
        dto.estimatedEtaMinutes = fastest;
      }

      if (effectiveDiet || maxPricePaise !== undefined || (user?.profile.allergens.length ?? 0) > 0) {
        const hasCompatibleDish = dishes.some((d) => {
          if (!d.isAvailable) return false;
          if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) return false;
          const safety = evaluateDishSafety(d, {
            diet: effectiveDiet ?? 'nonveg',
            allergens: user?.profile.allergens ?? [],
          });
          return safety.allowed;
        });
        if (!hasCompatibleDish) continue;
      }

      filtered.push(dto);
    }

    return {
      restaurants: filtered.slice(0, limit),
      total: filtered.length,
      appliedFilters: {
        query: params.query ?? null,
        city: effectiveCity ?? null,
        cuisine: params.cuisine ?? null,
        diet: effectiveDiet ?? null,
        maxPrice: params.maxPrice ?? null,
        minRating: params.minRating ?? null,
        maxEtaMinutes: params.maxEtaMinutes ?? null,
        openOnly: params.openOnly ?? false,
      },
    };
  }

  async getRestaurantById(restaurantId: string, user: StoredUser | null): Promise<RestaurantDTO> {
    const r = await this.store.getRestaurantById(restaurantId);
    if (!r) {
      throw new AppError(404, 'RESTAURANT_NOT_FOUND', `Restaurant "${restaurantId}" was not found.`);
    }
    const dishes = await this.store.listDishesByRestaurant(r.id);
    const avgPrep =
      dishes.length > 0
        ? Math.round(dishes.reduce((sum, d) => sum + d.prepMinutes, 0) / dishes.length)
        : 15;
    const userCoords = resolveUserCoords(user?.profile.city ?? r.city, user?.profile.lat, user?.profile.lng);
    return toRestaurantDTO(r, userCoords, avgPrep);
  }

  async getMenu(
    restaurantId: string,
    params: MenuFilterParams,
    user: StoredUser | null,
  ): Promise<{ restaurant: RestaurantDTO; dishes: DishDTO[]; total: number; filteredOutCount: number }> {
    const restaurant = await this.store.getRestaurantById(restaurantId);
    if (!restaurant) {
      throw new AppError(404, 'RESTAURANT_NOT_FOUND', `Restaurant "${restaurantId}" was not found.`);
    }
    const rawDishes = await this.store.listDishesByRestaurant(restaurantId);
    const avgPrep =
      rawDishes.length > 0
        ? Math.round(rawDishes.reduce((sum, d) => sum + d.prepMinutes, 0) / rawDishes.length)
        : 15;
    const userCoords = resolveUserCoords(
      user?.profile.city ?? restaurant.city,
      user?.profile.lat,
      user?.profile.lng,
    );
    const restaurantDTO = toRestaurantDTO(restaurant, userCoords, avgPrep);

    const maxPricePaise = params.maxPrice !== undefined ? rupeesToPaise(params.maxPrice) : undefined;
    const queryLower = params.query?.toLowerCase();
    const effectiveDiet = params.diet ?? user?.profile.diet;
    const extraAllergens = params.excludeAllergens ?? [];

    const allDtos = rawDishes.map((d) => toDishDTO(d, restaurant, user, effectiveDiet, extraAllergens));
    const filtered = allDtos.filter((d) => {
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) return false;
      if (params.maxSpice !== undefined && d.spiceLevel > params.maxSpice) return false;
      if (params.minSpice !== undefined && d.spiceLevel < params.minSpice) return false;
      if (params.minRating !== undefined && d.rating < params.minRating) return false;
      if (params.maxEtaMinutes !== undefined && (d.etaMinutes ?? 999) > params.maxEtaMinutes) return false;
      if (params.safeOnly && (d.dietCompatible === false || d.allergenSafe === false || !d.isAvailable)) {
        return false;
      }
      if (params.diet && d.dietCompatible === false) return false;
      if (extraAllergens.length > 0 && d.allergenSafe === false) return false;
      return true;
    });

    return {
      restaurant: restaurantDTO,
      dishes: filtered,
      total: filtered.length,
      filteredOutCount: allDtos.length - filtered.length,
    };
  }

  /** Search dishes across all restaurants (used by Genie agent & dish search endpoint). */
  async searchDishes(
    params: {
      query?: string;
      city?: string;
      cuisine?: string;
      diet?: DietType;
      maxPrice?: number;
      minSpice?: number;
      maxSpice?: number;
      maxEtaMinutes?: number;
      openOnly?: boolean;
      safeOnly?: boolean;
      limit?: number;
    },
    user: StoredUser | null,
  ): Promise<Array<DishDTO & { cuisine: string; city: string; restaurantIsOpen: boolean }>> {
    const city = params.city ?? user?.profile.city;
    const pairs = await this.store.listAllDishesWithRestaurant(city);
    const maxPricePaise = params.maxPrice !== undefined ? rupeesToPaise(params.maxPrice) : undefined;
    const q = params.query?.toLowerCase();
    const cuisineLower = params.cuisine?.toLowerCase();
    const effectiveDiet = params.diet ?? user?.profile.diet;
    const safeOnly = params.safeOnly ?? true;
    const openOnly = params.openOnly ?? true;

    const results: Array<DishDTO & { cuisine: string; city: string; restaurantIsOpen: boolean }> = [];

    for (const { dish, restaurant } of pairs) {
      if (openOnly && !restaurant.isOpen) continue;
      if (cuisineLower && !restaurant.cuisine.toLowerCase().includes(cuisineLower)) continue;
      if (q && !dish.name.toLowerCase().includes(q) && !restaurant.cuisine.toLowerCase().includes(q)) {
        continue;
      }
      if (maxPricePaise !== undefined && dish.pricePaise > maxPricePaise) continue;
      if (params.minSpice !== undefined && dish.spiceLevel < params.minSpice) continue;
      if (params.maxSpice !== undefined && dish.spiceLevel > params.maxSpice) continue;

      const dto = toDishDTO(dish, restaurant, user, effectiveDiet);
      if (params.maxEtaMinutes !== undefined && (dto.etaMinutes ?? 999) > params.maxEtaMinutes) continue;
      if (safeOnly && (dto.dietCompatible === false || dto.allergenSafe === false || !dto.isAvailable)) {
        continue;
      }

      results.push({
        ...dto,
        cuisine: restaurant.cuisine,
        city: restaurant.city,
        restaurantIsOpen: restaurant.isOpen,
      });
    }

    return results.slice(0, params.limit ?? 15);
  }
}
