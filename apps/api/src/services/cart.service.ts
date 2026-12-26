import {
  calculateEta,
  calculateOrderTotals,
  evaluateDishSafety,
  paiseToRupees,
  resolveUserCoords,
  type CartSummaryDTO,
} from '@twiggy/shared';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';
import type { DataStore, StoredCart, StoredUser } from '../store/types.js';

export function buildCartSummary(
  cart: StoredCart,
  user: StoredUser,
  highValueThresholdPaise: number,
): CartSummaryDTO {
  const items = cart.items.map((item) => {
    const lineTotalPaise = item.dish.pricePaise * item.quantity;
    return {
      dishId: item.dish.id,
      restaurantId: item.restaurant.id,
      restaurantName: item.restaurant.name,
      restaurantIsOpen: item.restaurant.isOpen,
      dishName: item.dish.name,
      vegType: item.dish.vegType,
      jainFriendly: item.dish.jainFriendly,
      spiceLevel: item.dish.spiceLevel,
      allergens: item.dish.allergens,
      quantity: item.quantity,
      unitPricePaise: item.dish.pricePaise,
      unitPriceRupees: paiseToRupees(item.dish.pricePaise),
      lineTotalPaise,
      lineTotalRupees: paiseToRupees(lineTotalPaise),
      prepMinutes: item.dish.prepMinutes,
    };
  });

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);

  let distanceKm: number | null = null;
  let etaMinutes: number | null = null;
  let restaurantName: string | null = null;

  if (cart.items.length > 0) {
    const rest = cart.items[0].restaurant;
    restaurantName = rest.name;
    const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
    const userCoords = resolveUserCoords(user.profile.city, user.profile.lat, user.profile.lng);
    const eta = calculateEta(maxPrep, { lat: rest.lat, lng: rest.lng }, userCoords);
    distanceKm = eta.distanceKm;
    etaMinutes = eta.etaMinutes;
  }

  const totals = calculateOrderTotals(subtotalPaise, distanceKm ?? 0, itemCount);

  return {
    cartId: cart.id,
    userId: user.id,
    restaurantId: cart.restaurantId,
    restaurantName,
    items,
    itemCount,
    subtotalPaise: totals.subtotalPaise,
    subtotalRupees: paiseToRupees(totals.subtotalPaise),
    deliveryFeePaise: totals.deliveryFeePaise,
    deliveryFeeRupees: paiseToRupees(totals.deliveryFeePaise),
    taxPaise: totals.taxPaise,
    taxRupees: paiseToRupees(totals.taxPaise),
    totalPaise: totals.totalPaise,
    totalRupees: paiseToRupees(totals.totalPaise),
    etaMinutes,
    distanceKm,
    highValueApprovalRequired: totals.totalPaise > highValueThresholdPaise,
    currency: 'INR',
  };
}

export class CartService {
  constructor(
    private store: DataStore,
    private config: AppConfig,
  ) {}

  async viewCart(user: StoredUser): Promise<CartSummaryDTO> {
    const cart = await this.store.getOrCreateCart(user.id);
    return buildCartSummary(cart, user, this.config.highValueThresholdPaise);
  }

  async addToCart(
    user: StoredUser,
    dishId: string,
    quantity: number,
    replaceCart = false,
  ): Promise<CartSummaryDTO> {
    const found = await this.store.getDishWithRestaurant(dishId);
    if (!found) {
      throw new AppError(404, 'DISH_NOT_FOUND', `Dish "${dishId}" was not found.`);
    }

    const { dish, restaurant } = found;

    // 1. Closed restaurant guardrail
    if (!restaurant.isOpen) {
      throw new AppError(
        409,
        'RESTAURANT_CLOSED',
        `"${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
      );
    }

    // 2. Dish availability guardrail
    if (!dish.isAvailable) {
      throw new AppError(
        409,
        'DISH_UNAVAILABLE',
        `"${dish.name}" (${dish.id}) is currently unavailable.`,
      );
    }

    // 3. Centralized backend dietary & allergen guardrail (cannot be bypassed by LLM or client)
    const safety = evaluateDishSafety(dish, {
      diet: user.profile.diet,
      allergens: user.profile.allergens,
    });
    if (!safety.allowed) {
      const primary = safety.violations[0];
      throw new AppError(422, primary.code, primary.message, {
        violations: safety.violations,
        dishId: dish.id,
        dishName: dish.name,
        userDiet: user.profile.diet,
        userAllergens: user.profile.allergens,
      });
    }

    // 4. Single-restaurant cart enforcement (clear or reject if conflict)
    const existingCart = await this.store.getOrCreateCart(user.id);
    if (
      existingCart.items.length > 0 &&
      existingCart.restaurantId &&
      existingCart.restaurantId !== restaurant.id &&
      !replaceCart
    ) {
      // Automatically replace cart only when explicitly requested
      throw new AppError(
        409,
        'DIFFERENT_RESTAURANT',
        `Your cart contains items from "${existingCart.items[0].restaurant.name}". Clear your cart or pass replaceCart: true to order from "${restaurant.name}".`,
        {
          currentRestaurantId: existingCart.restaurantId,
          newRestaurantId: restaurant.id,
        },
      );
    }

    const updated = await this.store.upsertCartItem(
      user.id,
      dish.id,
      restaurant.id,
      quantity,
      replaceCart,
    );
    return buildCartSummary(updated, user, this.config.highValueThresholdPaise);
  }

  async updateItemQuantity(
    user: StoredUser,
    dishId: string,
    quantity: number,
  ): Promise<CartSummaryDTO> {
    if (quantity > 0) {
      const found = await this.store.getDishWithRestaurant(dishId);
      if (!found) {
        throw new AppError(404, 'DISH_NOT_FOUND', `Dish "${dishId}" was not found.`);
      }
      if (!found.restaurant.isOpen) {
        throw new AppError(
          409,
          'RESTAURANT_CLOSED',
          `"${found.restaurant.name}" is currently closed.`,
        );
      }
      const safety = evaluateDishSafety(found.dish, {
        diet: user.profile.diet,
        allergens: user.profile.allergens,
      });
      if (!safety.allowed) {
        throw new AppError(422, safety.violations[0].code, safety.violations[0].message, {
          violations: safety.violations,
        });
      }
    }

    const updated = await this.store.setCartItemQuantity(user.id, dishId, quantity);
    return buildCartSummary(updated, user, this.config.highValueThresholdPaise);
  }

  async removeItem(user: StoredUser, dishId: string): Promise<CartSummaryDTO> {
    const updated = await this.store.setCartItemQuantity(user.id, dishId, 0);
    return buildCartSummary(updated, user, this.config.highValueThresholdPaise);
  }

  async clearCart(user: StoredUser): Promise<CartSummaryDTO> {
    const updated = await this.store.clearCart(user.id);
    return buildCartSummary(updated, user, this.config.highValueThresholdPaise);
  }
}
