import type { CommerceGateway } from '@twiggy/mcp-server';
import { CommerceClientError } from '@twiggy/mcp-server';
import { AppError } from '../errors.js';
import type { AuthService } from './auth.service.js';
import type { CartService } from './cart.service.js';
import type { CatalogService } from './catalog.service.js';
import type { OrderService } from './order.service.js';
import type { DataStore, StoredUser } from '../store/types.js';
import type { DietType } from '@twiggy/shared';

function wrapError(err: unknown): never {
  if (err instanceof AppError) {
    throw new CommerceClientError({
      status: err.statusCode,
      code: err.code,
      message: err.message,
      details: err.details,
    });
  }
  throw err;
}

/**
 * In-process CommerceGateway adapter used by both the mounted /mcp endpoint
 * and the Genie agent's official MCP SDK client. Reuses the exact same auth,
 * validation, guardrails, and transactional services as the REST API.
 */
export class DirectCommerceGateway implements CommerceGateway {
  constructor(
    private authService: AuthService,
    private store: DataStore,
    private catalogService: CatalogService,
    private cartService: CartService,
    private orderService: OrderService,
  ) {}

  private async resolveUser(token: string): Promise<StoredUser> {
    try {
      const payload = this.authService.verifyToken(token);
      const user = await this.store.findUserById(payload.sub);
      if (!user) {
        throw new AppError(401, 'USER_NOT_FOUND', 'Authenticated user no longer exists.');
      }
      return user;
    } catch (err) {
      wrapError(err);
    }
  }

  async verifyToken(token: string): Promise<{ userId: string; email: string }> {
    const user = await this.resolveUser(token);
    return { userId: user.id, email: user.email };
  }

  async searchRestaurants(token: string, params: Record<string, unknown>) {
    try {
      const user = await this.resolveUser(token);
      return await this.catalogService.searchRestaurants(
        {
          query: params.query as string | undefined,
          city: params.city as string | undefined,
          cuisine: params.cuisine as string | undefined,
          diet: params.diet as DietType | undefined,
          maxPrice: params.maxPrice as number | undefined,
          minRating: params.minRating as number | undefined,
          maxEtaMinutes: params.maxEtaMinutes as number | undefined,
          openOnly: params.openOnly as boolean | undefined,
          limit: params.limit as number | undefined,
        },
        user,
      );
    } catch (err) {
      wrapError(err);
    }
  }

  async getMenu(token: string, restaurantId: string, params: Record<string, unknown>) {
    try {
      const user = await this.resolveUser(token);
      return await this.catalogService.getMenu(
        restaurantId,
        {
          query: params.query as string | undefined,
          diet: params.diet as DietType | undefined,
          excludeAllergens: params.excludeAllergens as string[] | undefined,
          maxPrice: params.maxPrice as number | undefined,
          maxSpice: params.maxSpice as number | undefined,
          minSpice: params.minSpice as number | undefined,
          safeOnly: params.safeOnly as boolean | undefined,
        },
        user,
      );
    } catch (err) {
      wrapError(err);
    }
  }

  async addToCart(
    token: string,
    params: { dishId: string; quantity: number; replaceCart?: boolean },
  ) {
    try {
      const user = await this.resolveUser(token);
      const cart = await this.cartService.addToCart(
        user,
        params.dishId,
        params.quantity,
        params.replaceCart ?? false,
      );
      return { cart };
    } catch (err) {
      wrapError(err);
    }
  }

  async viewCart(token: string) {
    try {
      const user = await this.resolveUser(token);
      const cart = await this.cartService.viewCart(user);
      return { cart };
    } catch (err) {
      wrapError(err);
    }
  }

  async previewOrder(token: string, params: { deliveryAddress?: string }) {
    try {
      const user = await this.resolveUser(token);
      const preview = await this.orderService.previewOrder(user, params);
      return { preview };
    } catch (err) {
      wrapError(err);
    }
  }

  async placeOrder(token: string, params: { confirmationId: string; highValueConfirmed?: boolean }) {
    try {
      const user = await this.resolveUser(token);
      const order = await this.orderService.placeOrder(user, params);
      return { order };
    } catch (err) {
      wrapError(err);
    }
  }

  async trackOrder(token: string, orderId: string) {
    try {
      const user = await this.resolveUser(token);
      const order = await this.orderService.trackOrder(user, orderId);
      return { order };
    } catch (err) {
      wrapError(err);
    }
  }

  async cancelOrder(token: string, orderId: string, reason?: string) {
    try {
      const user = await this.resolveUser(token);
      const order = await this.orderService.cancelOrder(user, orderId, reason);
      return { order };
    } catch (err) {
      wrapError(err);
    }
  }
}
