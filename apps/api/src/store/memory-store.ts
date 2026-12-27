import crypto from 'node:crypto';
import { loadDataset } from '@twiggy/database';
import { ACTIVE_ORDER_SEQUENCE, createLogger, isCancellable, type DishVegType, type OrderStatus } from '@twiggy/shared';
import { AppError } from '../errors.js';
import type {
  CreateConfirmationInput,
  ApproveConfirmationInput,
  CreateUserInput,
  DataStore,
  RestaurantFilter,
  StoredCart,
  StoredConfirmation,
  StoredDish,
  StoredOrder,
  StoredRestaurant,
  StoredUser,
  UpdateProfileInput,
} from './types.js';

const logger = createLogger('memory-store');

function id(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Local in-memory DataStore loaded from the REAL datasets/*.json files.
 * Strictly opt-in (ENABLE_IN_MEMORY_FALLBACK=true or explicit unit tests when PostgreSQL is unavailable).
 * Preserves atomic single-use confirmation semantics and full rollback on validation error.
 */
export class InMemoryDataStore implements DataStore {
  readonly mode = 'in-memory' as const;

  private users = new Map<string, StoredUser>();
  private userIdByEmail = new Map<string, string>();
  private restaurants = new Map<string, StoredRestaurant>();
  private dishes = new Map<string, StoredDish>();
  private dishesByRestaurant = new Map<string, StoredDish[]>();
  private cartsByUser = new Map<string, { id: string; userId: string; restaurantId: string | null; items: Map<string, { id: string; dishId: string; quantity: number }>; updatedAt: Date }>();
  private confirmations = new Map<string, StoredConfirmation>();
  private orders = new Map<string, StoredOrder>();

  constructor(datasetDir?: string) {
    const loaded = loadDataset(datasetDir);
    for (const r of loaded.restaurants) {
      this.restaurants.set(r.id, { ...r });
      this.dishesByRestaurant.set(r.id, []);
    }
    for (const d of loaded.dishes) {
      const copy: StoredDish = { ...d };
      this.dishes.set(d.id, copy);
      this.dishesByRestaurant.get(d.restaurantId)?.push(copy);
    }
    logger.warn(
      'InMemoryDataStore active (explicit test/local fallback). Production deployments must use PostgreSQL via DATABASE_URL.',
      { restaurants: this.restaurants.size, dishes: this.dishes.size },
    );
  }

  /** Test helper to mutate a dish price or restaurant availability to verify revalidation guardrails. */
  __setDishPriceForTest(dishId: string, pricePaise: number) {
    const d = this.dishes.get(dishId);
    if (d) d.pricePaise = pricePaise;
  }

  __setDishAvailabilityForTest(dishId: string, isAvailable: boolean) {
    const d = this.dishes.get(dishId);
    if (d) d.isAvailable = isAvailable;
  }

  __setDishAllergensKnownForTest(dishId: string, allergensKnown: boolean) {
    const d = this.dishes.get(dishId);
    if (d) d.allergensKnown = allergensKnown;
  }

  __setRestaurantOpenForTest(restaurantId: string, isOpen: boolean) {
    const r = this.restaurants.get(restaurantId);
    if (r) r.isOpen = isOpen;
  }

  async healthCheck() {
    return {
      ok: true,
      mode: this.mode,
      restaurants: this.restaurants.size,
      dishes: this.dishes.size,
    };
  }

  async createUser(input: CreateUserInput): Promise<StoredUser> {
    const email = input.email.toLowerCase();
    if (this.userIdByEmail.has(email)) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    const now = new Date();
    const userId = id('usr');
    const user: StoredUser = {
      id: userId,
      email,
      passwordHash: input.passwordHash,
      name: input.name,
      isEvalUser: input.isEvalUser ?? false,
      createdAt: now,
      updatedAt: now,
      profile: {
        id: id('prf'),
        userId,
        address: input.profile.address,
        city: input.profile.city,
        lat: input.profile.lat,
        lng: input.profile.lng,
        diet: input.profile.diet,
        allergens: [...input.profile.allergens],
        defaultBudgetPaise: input.profile.defaultBudgetPaise,
        createdAt: now,
        updatedAt: now,
      },
    };
    this.users.set(userId, user);
    this.userIdByEmail.set(email, userId);
    this.cartsByUser.set(userId, {
      id: id('crt'),
      userId,
      restaurantId: null,
      items: new Map(),
      updatedAt: now,
    });
    return structuredClone(user);
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const uid = this.userIdByEmail.get(email.toLowerCase());
    if (!uid) return null;
    const u = this.users.get(uid);
    return u ? structuredClone(u) : null;
  }

  async findUserById(userId: string): Promise<StoredUser | null> {
    const u = this.users.get(userId);
    return u ? structuredClone(u) : null;
  }

  async updateUserProfile(userId: string, input: UpdateProfileInput): Promise<StoredUser> {
    const u = this.users.get(userId);
    if (!u) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    const now = new Date();
    if (input.name !== undefined) u.name = input.name;
    if (input.address !== undefined) u.profile.address = input.address;
    if (input.city !== undefined) u.profile.city = input.city;
    if (input.lat !== undefined) u.profile.lat = input.lat;
    if (input.lng !== undefined) u.profile.lng = input.lng;
    if (input.diet !== undefined) u.profile.diet = input.diet;
    if (input.allergens !== undefined) u.profile.allergens = [...input.allergens];
    if (input.defaultBudgetPaise !== undefined) {
      u.profile.defaultBudgetPaise = input.defaultBudgetPaise;
    }
    u.updatedAt = now;
    u.profile.updatedAt = now;
    return structuredClone(u);
  }

  async listRestaurants(filter: RestaurantFilter): Promise<StoredRestaurant[]> {
    const q = filter.query?.toLowerCase();
    const city = filter.city?.toLowerCase();
    const cuisine = filter.cuisine?.toLowerCase();
    return Array.from(this.restaurants.values())
      .filter((r) => {
        if (city && r.city.toLowerCase() !== city) return false;
        if (cuisine && !r.cuisine.toLowerCase().includes(cuisine)) return false;
        if (filter.minRating !== undefined && r.rating < filter.minRating) return false;
        if (filter.openOnly && !r.isOpen) return false;
        if (
          q &&
          !r.name.toLowerCase().includes(q) &&
          !r.cuisine.toLowerCase().includes(q) &&
          !r.city.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.rating - a.rating || a.id.localeCompare(b.id))
      .map((r) => ({ ...r }));
  }

  async getRestaurantById(restaurantId: string): Promise<StoredRestaurant | null> {
    const r = this.restaurants.get(restaurantId);
    return r ? { ...r } : null;
  }

  async listDishesByRestaurant(restaurantId: string): Promise<StoredDish[]> {
    return (this.dishesByRestaurant.get(restaurantId) ?? [])
      .slice()
      .sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id))
      .map((d) => ({ ...d, allergens: [...d.allergens], ingredients: [...d.ingredients] }));
  }

  async getDishWithRestaurant(dishId: string) {
    const d = this.dishes.get(dishId);
    if (!d) return null;
    const r = this.restaurants.get(d.restaurantId);
    if (!r) return null;
    return {
      dish: { ...d, allergens: [...d.allergens], ingredients: [...d.ingredients] },
      restaurant: { ...r },
    };
  }

  async listAllDishesWithRestaurant(city?: string) {
    const targetCity = city?.toLowerCase();
    const out: Array<{ dish: StoredDish; restaurant: StoredRestaurant }> = [];
    for (const d of this.dishes.values()) {
      const r = this.restaurants.get(d.restaurantId);
      if (!r) continue;
      if (targetCity && r.city.toLowerCase() !== targetCity) continue;
      out.push({
        dish: { ...d, allergens: [...d.allergens], ingredients: [...d.ingredients] },
        restaurant: { ...r },
      });
    }
    return out.sort((a, b) => b.dish.rating - a.dish.rating || a.dish.id.localeCompare(b.dish.id));
  }

  private hydrateCart(userId: string): StoredCart {
    let raw = this.cartsByUser.get(userId);
    if (!raw) {
      raw = { id: id('crt'), userId, restaurantId: null, items: new Map(), updatedAt: new Date() };
      this.cartsByUser.set(userId, raw);
    }
    const items = [];
    for (const entry of raw.items.values()) {
      const dish = this.dishes.get(entry.dishId);
      if (!dish) continue;
      const restaurant = this.restaurants.get(dish.restaurantId);
      if (!restaurant) continue;
      items.push({
        id: entry.id,
        cartId: raw.id,
        dishId: entry.dishId,
        quantity: entry.quantity,
        dish: { ...dish, allergens: [...dish.allergens], ingredients: [...dish.ingredients] },
        restaurant: { ...restaurant },
      });
    }
    return {
      id: raw.id,
      userId: raw.userId,
      restaurantId: raw.restaurantId,
      items,
      updatedAt: raw.updatedAt,
    };
  }

  async getOrCreateCart(userId: string): Promise<StoredCart> {
    return this.hydrateCart(userId);
  }

  async upsertCartItem(
    userId: string,
    dishId: string,
    restaurantId: string,
    quantity: number,
    replaceCart = false,
  ): Promise<StoredCart> {
    this.hydrateCart(userId);
    const raw = this.cartsByUser.get(userId)!;
    if (replaceCart || (raw.restaurantId && raw.restaurantId !== restaurantId)) {
      raw.items.clear();
    }
    raw.restaurantId = restaurantId;
    const existing = raw.items.get(dishId);
    if (existing) {
      existing.quantity += quantity;
    } else {
      raw.items.set(dishId, { id: id('cit'), dishId, quantity });
    }
    raw.updatedAt = new Date();
    await this.invalidateActiveConfirmations(userId);
    return this.hydrateCart(userId);
  }

  async setCartItemQuantity(userId: string, dishId: string, quantity: number): Promise<StoredCart> {
    this.hydrateCart(userId);
    const raw = this.cartsByUser.get(userId)!;
    if (quantity <= 0) {
      raw.items.delete(dishId);
    } else {
      const existing = raw.items.get(dishId);
      if (!existing) {
        throw new AppError(404, 'CART_ITEM_NOT_FOUND', `Dish ${dishId} is not in your cart.`);
      }
      existing.quantity = quantity;
    }
    if (raw.items.size === 0) {
      raw.restaurantId = null;
    }
    raw.updatedAt = new Date();
    await this.invalidateActiveConfirmations(userId);
    return this.hydrateCart(userId);
  }

  async clearCart(userId: string): Promise<StoredCart> {
    this.hydrateCart(userId);
    const raw = this.cartsByUser.get(userId)!;
    raw.items.clear();
    raw.restaurantId = null;
    raw.updatedAt = new Date();
    await this.invalidateActiveConfirmations(userId);
    return this.hydrateCart(userId);
  }

  async createConfirmation(input: CreateConfirmationInput): Promise<StoredConfirmation> {
    await this.invalidateActiveConfirmations(input.userId);
    const conf: StoredConfirmation = {
      ...input,
      cartSnapshotJson: structuredClone(input.cartSnapshotJson),
      status: 'PENDING',
      approvedAt: null,
      approvedTotalPaise: null,
      highValueApprovedAt: null,
      highValueApprovedTotalPaise: null,
      usedAt: null,
      createdAt: new Date(),
    };
    this.confirmations.set(conf.id, conf);
    return structuredClone(conf);
  }

  async approveConfirmation(input: ApproveConfirmationInput): Promise<StoredConfirmation> {
    const confirmation = this.confirmations.get(input.confirmationId);
    if (!confirmation) {
      throw new AppError(404, 'CONFIRMATION_NOT_FOUND', 'Order confirmation ID was not found.');
    }
    if (confirmation.userId !== input.userId) {
      throw new AppError(403, 'CONFIRMATION_FORBIDDEN', 'Order confirmation does not belong to you.');
    }
    if (confirmation.status === 'INVALIDATED') {
      throw new AppError(409, 'CONFIRMATION_INVALIDATED', 'Cart changed after preview. Please preview again.');
    }
    if (confirmation.status === 'CONSUMED') {
      throw new AppError(409, 'CONFIRMATION_ALREADY_USED', 'Order confirmation has already been used.');
    }
    if (confirmation.status === 'EXPIRED' || confirmation.expiresAt <= input.now) {
      confirmation.status = 'EXPIRED';
      throw new AppError(409, 'CONFIRMATION_EXPIRED', 'Order confirmation has expired. Please preview again.');
    }

    if (input.step === 'standard') {
      if (confirmation.status !== 'PENDING') {
        throw new AppError(409, 'CONFIRMATION_ALREADY_APPROVED', 'This confirmation has already been approved.');
      }
      confirmation.status = 'APPROVED';
      confirmation.approvedAt = input.now;
      confirmation.approvedTotalPaise = confirmation.totalPaise;
    } else {
      if (!confirmation.highValueApprovalRequired) {
        throw new AppError(400, 'HIGH_VALUE_APPROVAL_NOT_REQUIRED', 'This order does not require renewed high-value approval.');
      }
      if (confirmation.status !== 'APPROVED') {
        throw new AppError(409, 'CONFIRMATION_APPROVAL_REQUIRED', 'Approve the order preview before renewed approval.');
      }
      if (confirmation.approvedTotalPaise !== confirmation.totalPaise) {
        throw new AppError(409, 'PRICE_CHANGED', 'The approved amount changed. Please preview the order again.');
      }
      confirmation.status = 'HIGH_VALUE_APPROVED';
      confirmation.highValueApprovedAt = input.now;
      confirmation.highValueApprovedTotalPaise = confirmation.totalPaise;
    }
    return structuredClone(confirmation);
  }

  async invalidateActiveConfirmations(userId: string): Promise<number> {
    let count = 0;
    for (const c of this.confirmations.values()) {
      if (
        c.userId === userId &&
        ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'].includes(c.status)
      ) {
        c.status = 'INVALIDATED';
        count++;
      }
    }
    return count;
  }

  async getConfirmationById(confirmationId: string): Promise<StoredConfirmation | null> {
    const c = this.confirmations.get(confirmationId);
    return c ? structuredClone(c) : null;
  }

  async consumeConfirmationAndPlaceOrder(params: {
    confirmationId: string;
    userId: string;
    now: Date;
    validateAndBuild: (ctx: {
      confirmation: StoredConfirmation;
      user: StoredUser;
      cart: StoredCart;
    }) => Promise<{
      restaurantId: string;
      subtotalPaise: number;
      deliveryFeePaise: number;
      taxPaise: number;
      totalPaise: number;
      deliveryAddress: string;
      city: string;
      etaMinutes: number;
      distanceKm: number;
      items: Array<{
        dishId: string;
        dishName: string;
        vegType: DishVegType;
        quantity: number;
        unitPricePaise: number;
        lineTotalPaise: number;
      }>;
    }>;
  }): Promise<StoredOrder> {
    // JS single-threaded synchronous check-and-claim provides atomic claim before any await
    const existing = this.confirmations.get(params.confirmationId);
    if (!existing) {
      throw new AppError(404, 'CONFIRMATION_NOT_FOUND', 'Order confirmation ID was not found.');
    }
    if (existing.userId !== params.userId) {
      throw new AppError(403, 'CONFIRMATION_FORBIDDEN', 'Order confirmation does not belong to you.');
    }
    if (existing.status === 'CONSUMED') {
      throw new AppError(409, 'CONFIRMATION_ALREADY_USED', 'Order confirmation has already been used.');
    }
    if (existing.status === 'INVALIDATED') {
      throw new AppError(
        409,
        'CONFIRMATION_INVALIDATED',
        'Cart changed after preview. Please run preview_order again.',
      );
    }
    if (existing.expiresAt <= params.now || existing.status === 'EXPIRED') {
      existing.status = 'EXPIRED';
      throw new AppError(
        409,
        'CONFIRMATION_EXPIRED',
        'Order confirmation has expired. Please run preview_order again.',
      );
    }
    if (existing.status === 'PENDING') {
      throw new AppError(
        409,
        'CONFIRMATION_APPROVAL_REQUIRED',
        'Explicit user approval is required before placing this order.',
      );
    }
    if (existing.status === 'APPROVED' && existing.highValueApprovalRequired) {
      throw new AppError(
        422,
        'HIGH_VALUE_APPROVAL_REQUIRED',
        'Separate renewed user approval is required for this high-value order.',
      );
    }
    if (existing.status !== 'APPROVED' && existing.status !== 'HIGH_VALUE_APPROVED') {
      throw new AppError(409, 'CONFIRMATION_UNAVAILABLE', 'Order confirmation cannot be consumed.');
    }

    // Reserve synchronously BEFORE await to eliminate concurrent double-spend races
    const previousStatus = existing.status;
    existing.status = 'CONSUMED';
    existing.usedAt = params.now;

    try {
      const user = this.users.get(params.userId);
      if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
      const cart = this.hydrateCart(params.userId);
      const built = await params.validateAndBuild({
        confirmation: structuredClone(existing),
        user: structuredClone(user),
        cart,
      });

      const rest = this.restaurants.get(built.restaurantId);
      const orderId = id('ord');
      const order: StoredOrder = {
        id: orderId,
        userId: params.userId,
        restaurantId: built.restaurantId,
        restaurantName: rest?.name ?? built.restaurantId,
        confirmationId: params.confirmationId,
        status: 'PLACED',
        subtotalPaise: built.subtotalPaise,
        deliveryFeePaise: built.deliveryFeePaise,
        taxPaise: built.taxPaise,
        totalPaise: built.totalPaise,
        deliveryAddress: built.deliveryAddress,
        city: built.city,
        etaMinutes: built.etaMinutes,
        distanceKm: built.distanceKm,
        cancelReason: null,
        placedAt: params.now,
        updatedAt: params.now,
        cancelledAt: null,
        items: built.items.map((item) => ({
          id: id('oit'),
          orderId,
          ...item,
        })),
        statusHistory: [
          {
            id: id('osh'),
            orderId,
            status: 'PLACED',
            note: 'Order placed and confirmed by customer.',
            occurredAt: params.now,
          },
        ],
      };

      this.orders.set(orderId, order);
      const rawCart = this.cartsByUser.get(params.userId);
      if (rawCart) {
        rawCart.items.clear();
        rawCart.restaurantId = null;
        rawCart.updatedAt = params.now;
      }
      return structuredClone(order);
    } catch (err) {
      // Rollback confirmation claim on validation failure
      existing.status = previousStatus;
      existing.usedAt = null;
      throw err;
    }
  }

  async getOrderById(orderId: string, userId: string): Promise<StoredOrder | null> {
    const o = this.orders.get(orderId);
    if (!o || o.userId !== userId) return null;
    return structuredClone(o);
  }

  async listOrdersByUser(userId: string): Promise<StoredOrder[]> {
    return Array.from(this.orders.values())
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime())
      .map((o) => structuredClone(o));
  }

  async appendOrderStatuses(
    orderId: string,
    events: Array<{ status: OrderStatus; occurredAt: Date; note: string }>,
  ): Promise<StoredOrder> {
    const o = this.orders.get(orderId);
    if (!o) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    if (events.length > 0) {
      const currentIndex = ACTIVE_ORDER_SEQUENCE.indexOf(o.status);
      if (currentIndex < 0) return structuredClone(o);
      const remainingEvents = events.filter(
        (event) => ACTIVE_ORDER_SEQUENCE.indexOf(event.status) > currentIndex,
      );
      for (const e of remainingEvents) {
        o.statusHistory.push({
          id: id('osh'),
          orderId,
          status: e.status,
          note: e.note,
          occurredAt: e.occurredAt,
        });
      }
      if (remainingEvents.length > 0) {
        o.status = remainingEvents[remainingEvents.length - 1].status;
        o.updatedAt = new Date();
      }
    }
    return structuredClone(o);
  }

  async cancelOrder(
    orderId: string,
    userId: string,
    reason: string | null,
    cancelledAt: Date,
  ): Promise<StoredOrder> {
    const o = this.orders.get(orderId);
    if (!o || o.userId !== userId) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    if (o.status === 'CANCELLED') {
      throw new AppError(409, 'ORDER_ALREADY_CANCELLED', 'This order has already been cancelled.');
    }
    if (!isCancellable(o.status)) {
      throw new AppError(
        409,
        'ORDER_NOT_CANCELLABLE',
        `Order cannot be cancelled while in "${o.status}" status. Only PLACED or ACCEPTED orders can be cancelled.`,
      );
    }
    o.status = 'CANCELLED';
    o.cancelReason = reason;
    o.cancelledAt = cancelledAt;
    o.updatedAt = cancelledAt;
    o.statusHistory.push({
      id: id('osh'),
      orderId,
      status: 'CANCELLED',
      note: reason ? `Order cancelled: ${reason}` : 'Order cancelled by customer.',
      occurredAt: cancelledAt,
    });
    return structuredClone(o);
  }
}
