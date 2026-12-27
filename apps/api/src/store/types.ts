import type {
  ConfirmationStatus,
  DietType,
  DishVegType,
  OrderStatus,
} from '@twiggy/shared';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  isEvalUser: boolean;
  createdAt: Date;
  updatedAt: Date;
  profile: StoredUserProfile;
}

export interface StoredUserProfile {
  id: string;
  userId: string;
  address: string | null;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: DietType;
  allergens: string[];
  defaultBudgetPaise: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredRestaurant {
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

export interface StoredDish {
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

export interface StoredCartItem {
  id: string;
  cartId: string;
  dishId: string;
  quantity: number;
  dish: StoredDish;
  restaurant: StoredRestaurant;
}

export interface StoredCart {
  id: string;
  userId: string;
  restaurantId: string | null;
  items: StoredCartItem[];
  updatedAt: Date;
}

export interface SnapshotItem {
  dishId: string;
  restaurantId: string;
  dishName: string;
  vegType: DishVegType;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface StoredConfirmation {
  id: string;
  userId: string;
  cartSnapshotHash: string;
  cartSnapshotJson: SnapshotItem[];
  restaurantId: string;
  deliveryAddress: string;
  city: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  highValueApprovalRequired: boolean;
  status: ConfirmationStatus;
  approvedAt: Date | null;
  approvedTotalPaise: number | null;
  highValueApprovedAt: Date | null;
  highValueApprovedTotalPaise: number | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface StoredOrderItem {
  id: string;
  orderId: string;
  dishId: string;
  dishName: string;
  vegType: DishVegType;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface StoredOrderStatusEvent {
  id: string;
  orderId: string;
  status: OrderStatus;
  note: string | null;
  occurredAt: Date;
}

export interface StoredOrder {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  confirmationId: string;
  status: OrderStatus;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  deliveryAddress: string;
  city: string;
  etaMinutes: number;
  distanceKm: number;
  cancelReason: string | null;
  placedAt: Date;
  updatedAt: Date;
  cancelledAt: Date | null;
  items: StoredOrderItem[];
  statusHistory: StoredOrderStatusEvent[];
}

export interface RestaurantFilter {
  query?: string;
  city?: string;
  cuisine?: string;
  minRating?: number;
  openOnly?: boolean;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  name: string;
  isEvalUser?: boolean;
  profile: {
    address: string | null;
    city: string;
    lat: number | null;
    lng: number | null;
    diet: DietType;
    allergens: string[];
    defaultBudgetPaise: number;
  };
}

export interface UpdateProfileInput {
  name?: string;
  address?: string | null;
  city?: string;
  lat?: number | null;
  lng?: number | null;
  diet?: DietType;
  allergens?: string[];
  defaultBudgetPaise?: number;
}

export interface CreateConfirmationInput {
  id: string;
  userId: string;
  cartSnapshotHash: string;
  cartSnapshotJson: SnapshotItem[];
  restaurantId: string;
  deliveryAddress: string;
  city: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  highValueApprovalRequired: boolean;
  expiresAt: Date;
}

export interface ApproveConfirmationInput {
  confirmationId: string;
  userId: string;
  step: 'standard' | 'high_value';
  now: Date;
}

export interface DataStore {
  readonly mode: 'postgresql' | 'in-memory';
  healthCheck(): Promise<{ ok: boolean; mode: string; restaurants: number; dishes: number }>;

  // Users & Profiles
  createUser(input: CreateUserInput): Promise<StoredUser>;
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(userId: string): Promise<StoredUser | null>;
  updateUserProfile(userId: string, input: UpdateProfileInput): Promise<StoredUser>;

  // Catalog
  listRestaurants(filter: RestaurantFilter): Promise<StoredRestaurant[]>;
  getRestaurantById(restaurantId: string): Promise<StoredRestaurant | null>;
  listDishesByRestaurant(restaurantId: string): Promise<StoredDish[]>;
  getDishWithRestaurant(dishId: string): Promise<{ dish: StoredDish; restaurant: StoredRestaurant } | null>;
  listAllDishesWithRestaurant(city?: string): Promise<Array<{ dish: StoredDish; restaurant: StoredRestaurant }>>;

  // Cart (every mutation invalidates pending and approved confirmations for the user)
  getOrCreateCart(userId: string): Promise<StoredCart>;
  upsertCartItem(userId: string, dishId: string, restaurantId: string, quantity: number, replaceCart?: boolean): Promise<StoredCart>;
  setCartItemQuantity(userId: string, dishId: string, quantity: number): Promise<StoredCart>;
  clearCart(userId: string): Promise<StoredCart>;

  // Confirmations
  createConfirmation(input: CreateConfirmationInput): Promise<StoredConfirmation>;
  approveConfirmation(input: ApproveConfirmationInput): Promise<StoredConfirmation>;
  invalidateActiveConfirmations(userId: string): Promise<number>;
  getConfirmationById(confirmationId: string): Promise<StoredConfirmation | null>;

  /**
   * Atomically verifies ownership, approval state, non-expiration, consumes confirmation exactly once,
   * runs validator callback against fresh state, creates order + items + history, and clears cart.
   */
  consumeConfirmationAndPlaceOrder(params: {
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
  }): Promise<StoredOrder>;

  // Orders
  getOrderById(orderId: string, userId: string): Promise<StoredOrder | null>;
  listOrdersByUser(userId: string): Promise<StoredOrder[]>;
  appendOrderStatuses(
    orderId: string,
    events: Array<{ status: OrderStatus; occurredAt: Date; note: string }>,
  ): Promise<StoredOrder>;
  cancelOrder(orderId: string, userId: string, reason: string | null, cancelledAt: Date): Promise<StoredOrder>;
}
