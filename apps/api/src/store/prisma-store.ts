import { prisma, type Prisma } from '@twiggy/database';
import { AppError } from '../errors.js';
import type {
  ApproveConfirmationInput,
  CreateConfirmationInput,
  CreateUserInput,
  DataStore,
  RestaurantFilter,
  SnapshotItem,
  StoredCart,
  StoredConfirmation,
  StoredDish,
  StoredOrder,
  StoredRestaurant,
  StoredUser,
  UpdateProfileInput,
} from './types.js';
import { ACTIVE_ORDER_SEQUENCE, type DietType, type DishVegType, type OrderStatus } from '@twiggy/shared';

function mapUser(u: {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  isEvalUser: boolean;
  createdAt: Date;
  updatedAt: Date;
  profile: {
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
  } | null;
}): StoredUser {
  if (!u.profile) {
    throw new AppError(500, 'PROFILE_MISSING', `Profile missing for user ${u.id}`);
  }
  return {
    id: u.id,
    email: u.email,
    passwordHash: u.passwordHash,
    name: u.name,
    isEvalUser: u.isEvalUser,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    profile: { ...u.profile },
  };
}

function mapRestaurant(r: {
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
}): StoredRestaurant {
  return { ...r };
}

function mapDish(d: {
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
}): StoredDish {
  return { ...d };
}

function mapConfirmation(c: {
  id: string;
  userId: string;
  cartSnapshotHash: string;
  cartSnapshotJson: Prisma.JsonValue;
  restaurantId: string;
  deliveryAddress: string;
  city: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  highValueApprovalRequired: boolean;
  status: StoredConfirmation['status'];
  approvedAt: Date | null;
  approvedTotalPaise: number | null;
  highValueApprovedAt: Date | null;
  highValueApprovedTotalPaise: number | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}): StoredConfirmation {
  return {
    ...c,
    cartSnapshotJson: c.cartSnapshotJson as unknown as SnapshotItem[],
  };
}

const orderInclude = {
  restaurant: { select: { name: true } },
  items: true,
  statusHistory: { orderBy: { occurredAt: 'asc' as const } },
};

function mapOrder(o: Prisma.OrderGetPayload<{ include: typeof orderInclude }>): StoredOrder {
  return {
    id: o.id,
    userId: o.userId,
    restaurantId: o.restaurantId,
    restaurantName: o.restaurant.name,
    confirmationId: o.confirmationId,
    status: o.status,
    subtotalPaise: o.subtotalPaise,
    deliveryFeePaise: o.deliveryFeePaise,
    taxPaise: o.taxPaise,
    totalPaise: o.totalPaise,
    deliveryAddress: o.deliveryAddress,
    city: o.city,
    etaMinutes: o.etaMinutes,
    distanceKm: o.distanceKm,
    cancelReason: o.cancelReason,
    placedAt: o.placedAt,
    updatedAt: o.updatedAt,
    cancelledAt: o.cancelledAt,
    items: o.items.map((i) => ({
      id: i.id,
      orderId: i.orderId,
      dishId: i.dishId,
      dishName: i.dishName,
      vegType: i.vegType,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
      lineTotalPaise: i.lineTotalPaise,
    })),
    statusHistory: o.statusHistory.map((h) => ({
      id: h.id,
      orderId: h.orderId,
      status: h.status,
      note: h.note,
      occurredAt: h.occurredAt,
    })),
  };
}

const cartInclude = {
  items: {
    include: {
      dish: { include: { restaurant: true } },
    },
    orderBy: { createdAt: 'asc' as const },
  },
};

function mapCart(c: Prisma.CartGetPayload<{ include: typeof cartInclude }>): StoredCart {
  return {
    id: c.id,
    userId: c.userId,
    restaurantId: c.restaurantId,
    updatedAt: c.updatedAt,
    items: c.items.map((item) => ({
      id: item.id,
      cartId: item.cartId,
      dishId: item.dishId,
      quantity: item.quantity,
      dish: mapDish(item.dish),
      restaurant: mapRestaurant(item.dish.restaurant),
    })),
  };
}

export class PrismaDataStore implements DataStore {
  readonly mode = 'postgresql' as const;

  async healthCheck() {
    const [restaurants, dishes] = await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
    ]);
    return { ok: true, mode: this.mode, restaurants, dishes };
  }

  async createUser(input: CreateUserInput): Promise<StoredUser> {
    const user = await prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        passwordHash: input.passwordHash,
        name: input.name,
        isEvalUser: input.isEvalUser ?? false,
        profile: {
          create: {
            address: input.profile.address,
            city: input.profile.city,
            lat: input.profile.lat,
            lng: input.profile.lng,
            diet: input.profile.diet,
            allergens: input.profile.allergens,
            defaultBudgetPaise: input.profile.defaultBudgetPaise,
          },
        },
        cart: { create: {} },
      },
      include: { profile: true },
    });
    return mapUser(user);
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { profile: true },
    });
    return user ? mapUser(user) : null;
  }

  async findUserById(userId: string): Promise<StoredUser | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });
    return user ? mapUser(user) : null;
  }

  async updateUserProfile(userId: string, input: UpdateProfileInput): Promise<StoredUser> {
    const user = await prisma.$transaction(async (tx) => {
      if (input.name !== undefined) {
        await tx.user.update({ where: { id: userId }, data: { name: input.name } });
      }
      await tx.userProfile.update({
        where: { userId },
        data: {
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.lat !== undefined ? { lat: input.lat } : {}),
          ...(input.lng !== undefined ? { lng: input.lng } : {}),
          ...(input.diet !== undefined ? { diet: input.diet } : {}),
          ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
          ...(input.defaultBudgetPaise !== undefined
            ? { defaultBudgetPaise: input.defaultBudgetPaise }
            : {}),
        },
      });
      return tx.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } });
    });
    return mapUser(user);
  }

  async listRestaurants(filter: RestaurantFilter): Promise<StoredRestaurant[]> {
    const rows = await prisma.restaurant.findMany({
      where: {
        ...(filter.city ? { city: { equals: filter.city, mode: 'insensitive' } } : {}),
        ...(filter.cuisine ? { cuisine: { contains: filter.cuisine, mode: 'insensitive' } } : {}),
        ...(filter.minRating !== undefined ? { rating: { gte: filter.minRating } } : {}),
        ...(filter.openOnly ? { isOpen: true } : {}),
        ...(filter.query
          ? {
              OR: [
                { name: { contains: filter.query, mode: 'insensitive' } },
                { cuisine: { contains: filter.query, mode: 'insensitive' } },
                { city: { contains: filter.query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ isOpen: 'desc' }, { rating: 'desc' }, { id: 'asc' }],
    });
    return rows.map(mapRestaurant);
  }

  async getRestaurantById(restaurantId: string): Promise<StoredRestaurant | null> {
    const row = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
    return row ? mapRestaurant(row) : null;
  }

  async listDishesByRestaurant(restaurantId: string): Promise<StoredDish[]> {
    const rows = await prisma.dish.findMany({
      where: { restaurantId },
      orderBy: [{ rating: 'desc' }, { id: 'asc' }],
    });
    return rows.map(mapDish);
  }

  async getDishWithRestaurant(dishId: string) {
    const dish = await prisma.dish.findUnique({
      where: { id: dishId },
      include: { restaurant: true },
    });
    if (!dish) return null;
    return { dish: mapDish(dish), restaurant: mapRestaurant(dish.restaurant) };
  }

  async listAllDishesWithRestaurant(city?: string) {
    const rows = await prisma.dish.findMany({
      where: city
        ? { restaurant: { city: { equals: city, mode: 'insensitive' } } }
        : undefined,
      include: { restaurant: true },
      orderBy: [{ rating: 'desc' }, { id: 'asc' }],
    });
    return rows.map((d) => ({ dish: mapDish(d), restaurant: mapRestaurant(d.restaurant) }));
  }

  async getOrCreateCart(userId: string): Promise<StoredCart> {
    const existing = await prisma.cart.findUnique({
      where: { userId },
      include: cartInclude,
    });
    if (existing) return mapCart(existing);
    const created = await prisma.cart.create({
      data: { userId },
      include: cartInclude,
    });
    return mapCart(created);
  }

  async upsertCartItem(
    userId: string,
    dishId: string,
    restaurantId: string,
    quantity: number,
    replaceCart = false,
  ): Promise<StoredCart> {
    const cart = await prisma.$transaction(async (tx) => {
      let c = await tx.cart.findUnique({ where: { userId } });
      if (!c) {
        c = await tx.cart.create({ data: { userId, restaurantId } });
      }
      if (replaceCart || (c.restaurantId && c.restaurantId !== restaurantId)) {
        await tx.cartItem.deleteMany({ where: { cartId: c.id } });
      }
      await tx.cart.update({ where: { id: c.id }, data: { restaurantId } });

      await tx.cartItem.upsert({
        where: { cartId_dishId: { cartId: c.id, dishId } },
        update: { quantity: { increment: quantity } },
        create: { cartId: c.id, dishId, quantity },
      });

      // Invalidate every unconsumed confirmation whenever the cart changes.
      await tx.orderConfirmation.updateMany({
        where: { userId, status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] } },
        data: { status: 'INVALIDATED' },
      });

      return tx.cart.findUniqueOrThrow({ where: { id: c.id }, include: cartInclude });
    });
    return mapCart(cart);
  }

  async setCartItemQuantity(userId: string, dishId: string, quantity: number): Promise<StoredCart> {
    const cart = await prisma.$transaction(async (tx) => {
      const c = await tx.cart.findUnique({ where: { userId } });
      if (!c) {
        return tx.cart.create({ data: { userId }, include: cartInclude });
      }

      if (quantity <= 0) {
        await tx.cartItem.deleteMany({ where: { cartId: c.id, dishId } });
      } else {
        const updated = await tx.cartItem.updateMany({
          where: { cartId: c.id, dishId },
          data: { quantity },
        });
        if (updated.count === 0) {
          throw new AppError(404, 'CART_ITEM_NOT_FOUND', `Dish ${dishId} is not in your cart.`);
        }
      }

      const remaining = await tx.cartItem.count({ where: { cartId: c.id } });
      if (remaining === 0) {
        await tx.cart.update({ where: { id: c.id }, data: { restaurantId: null } });
      }

      await tx.orderConfirmation.updateMany({
        where: { userId, status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] } },
        data: { status: 'INVALIDATED' },
      });

      return tx.cart.findUniqueOrThrow({ where: { id: c.id }, include: cartInclude });
    });
    return mapCart(cart);
  }

  async clearCart(userId: string): Promise<StoredCart> {
    const cart = await prisma.$transaction(async (tx) => {
      const c = await tx.cart.findUnique({ where: { userId } });
      if (!c) {
        return tx.cart.create({ data: { userId }, include: cartInclude });
      }
      await tx.cartItem.deleteMany({ where: { cartId: c.id } });
      await tx.cart.update({ where: { id: c.id }, data: { restaurantId: null } });
      await tx.orderConfirmation.updateMany({
        where: { userId, status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] } },
        data: { status: 'INVALIDATED' },
      });
      return tx.cart.findUniqueOrThrow({ where: { id: c.id }, include: cartInclude });
    });
    return mapCart(cart);
  }

  async createConfirmation(input: CreateConfirmationInput): Promise<StoredConfirmation> {
    const created = await prisma.$transaction(async (tx) => {
      await tx.orderConfirmation.updateMany({
        where: {
          userId: input.userId,
          status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] },
        },
        data: { status: 'INVALIDATED' },
      });
      return tx.orderConfirmation.create({
        data: {
          id: input.id,
          userId: input.userId,
          cartSnapshotHash: input.cartSnapshotHash,
          cartSnapshotJson: input.cartSnapshotJson as unknown as Prisma.InputJsonValue,
          restaurantId: input.restaurantId,
          deliveryAddress: input.deliveryAddress,
          city: input.city,
          subtotalPaise: input.subtotalPaise,
          deliveryFeePaise: input.deliveryFeePaise,
          taxPaise: input.taxPaise,
          totalPaise: input.totalPaise,
          highValueApprovalRequired: input.highValueApprovalRequired,
          status: 'PENDING',
          expiresAt: input.expiresAt,
        },
      });
    });
    return mapConfirmation(created);
  }

  async approveConfirmation(input: ApproveConfirmationInput): Promise<StoredConfirmation> {
    const expired = await prisma.orderConfirmation.findUnique({
      where: { id: input.confirmationId },
      select: { userId: true, expiresAt: true, status: true },
    });
    if (
      expired?.userId === input.userId &&
      expired.expiresAt <= input.now &&
      ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'].includes(expired.status)
    ) {
      await prisma.orderConfirmation.updateMany({
        where: {
          id: input.confirmationId,
          userId: input.userId,
          status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] },
          expiresAt: { lte: input.now },
        },
        data: { status: 'EXPIRED' },
      });
      throw new AppError(409, 'CONFIRMATION_EXPIRED', 'Order confirmation has expired. Please preview again.');
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.orderConfirmation.findUnique({
        where: { id: input.confirmationId },
      });
      if (!existing) {
        throw new AppError(404, 'CONFIRMATION_NOT_FOUND', 'Order confirmation ID was not found.');
      }
      if (existing.userId !== input.userId) {
        throw new AppError(403, 'CONFIRMATION_FORBIDDEN', 'Order confirmation does not belong to you.');
      }
      if (existing.status === 'INVALIDATED') {
        throw new AppError(409, 'CONFIRMATION_INVALIDATED', 'Cart changed after preview. Please preview again.');
      }
      if (existing.status === 'CONSUMED') {
        throw new AppError(409, 'CONFIRMATION_ALREADY_USED', 'Order confirmation has already been used.');
      }
      if (existing.status === 'EXPIRED' || existing.expiresAt <= input.now) {
        throw new AppError(409, 'CONFIRMATION_EXPIRED', 'Order confirmation has expired. Please preview again.');
      }

      if (input.step === 'standard') {
        if (existing.status !== 'PENDING') {
          throw new AppError(409, 'CONFIRMATION_ALREADY_APPROVED', 'This confirmation has already been approved.');
        }
        const claim = await tx.orderConfirmation.updateMany({
          where: {
            id: existing.id,
            userId: input.userId,
            status: 'PENDING',
            expiresAt: { gt: input.now },
          },
          data: {
            status: 'APPROVED',
            approvedAt: input.now,
            approvedTotalPaise: existing.totalPaise,
          },
        });
        if (claim.count !== 1) {
          throw new AppError(409, 'CONFIRMATION_STATE_CHANGED', 'Confirmation changed. Please review it again.');
        }
      } else {
        if (!existing.highValueApprovalRequired) {
          throw new AppError(400, 'HIGH_VALUE_APPROVAL_NOT_REQUIRED', 'This order does not require renewed high-value approval.');
        }
        if (existing.status !== 'APPROVED') {
          throw new AppError(409, 'CONFIRMATION_APPROVAL_REQUIRED', 'Approve the order preview before renewed approval.');
        }
        if (existing.approvedTotalPaise !== existing.totalPaise) {
          throw new AppError(409, 'PRICE_CHANGED', 'The approved amount changed. Please preview the order again.');
        }
        const claim = await tx.orderConfirmation.updateMany({
          where: {
            id: existing.id,
            userId: input.userId,
            status: 'APPROVED',
            approvedTotalPaise: existing.totalPaise,
            highValueApprovedAt: null,
            expiresAt: { gt: input.now },
          },
          data: {
            status: 'HIGH_VALUE_APPROVED',
            highValueApprovedAt: input.now,
            highValueApprovedTotalPaise: existing.totalPaise,
          },
        });
        if (claim.count !== 1) {
          throw new AppError(409, 'CONFIRMATION_STATE_CHANGED', 'Confirmation changed. Please review it again.');
        }
      }

      const approved = await tx.orderConfirmation.findUniqueOrThrow({
        where: { id: existing.id },
      });
      return mapConfirmation(approved);
    });
  }

  async invalidateActiveConfirmations(userId: string): Promise<number> {
    const res = await prisma.orderConfirmation.updateMany({
      where: {
        userId,
        status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] },
      },
      data: { status: 'INVALIDATED' },
    });
    return res.count;
  }

  async getConfirmationById(confirmationId: string): Promise<StoredConfirmation | null> {
    const row = await prisma.orderConfirmation.findUnique({ where: { id: confirmationId } });
    return row ? mapConfirmation(row) : null;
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
    const expired = await prisma.orderConfirmation.findUnique({
      where: { id: params.confirmationId },
      select: { userId: true, expiresAt: true, status: true },
    });
    if (
      expired?.userId === params.userId &&
      expired.expiresAt <= params.now &&
      ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'].includes(expired.status)
    ) {
      await prisma.orderConfirmation.updateMany({
        where: {
          id: params.confirmationId,
          userId: params.userId,
          status: { in: ['PENDING', 'APPROVED', 'HIGH_VALUE_APPROVED'] },
          expiresAt: { lte: params.now },
        },
        data: { status: 'EXPIRED' },
      });
      throw new AppError(
        409,
        'CONFIRMATION_EXPIRED',
        'Order confirmation has expired. Please run preview_order again.',
      );
    }

    return prisma.$transaction(
      async (tx) => {
        // Atomic conditional update prevents replay, cross-user use, and concurrent double-spend
        const claim = await tx.orderConfirmation.updateMany({
          where: {
            id: params.confirmationId,
            userId: params.userId,
            OR: [
              { status: 'APPROVED', highValueApprovalRequired: false },
              { status: 'HIGH_VALUE_APPROVED', highValueApprovalRequired: true },
            ],
            expiresAt: { gt: params.now },
          },
          data: { status: 'CONSUMED', usedAt: params.now },
        });

        if (claim.count !== 1) {
          const existing = await tx.orderConfirmation.findUnique({
            where: { id: params.confirmationId },
          });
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
          if (
            existing.expiresAt <= params.now ||
            existing.status === 'EXPIRED'
          ) {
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
          throw new AppError(409, 'CONFIRMATION_UNAVAILABLE', 'Order confirmation cannot be consumed.');
        }

        const confirmationRow = await tx.orderConfirmation.findUniqueOrThrow({
          where: { id: params.confirmationId },
        });
        const userRow = await tx.user.findUniqueOrThrow({
          where: { id: params.userId },
          include: { profile: true },
        });
        const cartRow = await tx.cart.findUnique({
          where: { userId: params.userId },
          include: cartInclude,
        });
        if (!cartRow) {
          throw new AppError(400, 'CART_EMPTY', 'Your cart is empty.');
        }

        const built = await params.validateAndBuild({
          confirmation: mapConfirmation(confirmationRow),
          user: mapUser(userRow),
          cart: mapCart(cartRow),
        });

        const order = await tx.order.create({
          data: {
            userId: params.userId,
            restaurantId: built.restaurantId,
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
            placedAt: params.now,
            items: {
              create: built.items.map((item) => ({
                dishId: item.dishId,
                dishName: item.dishName,
                vegType: item.vegType,
                quantity: item.quantity,
                unitPricePaise: item.unitPricePaise,
                lineTotalPaise: item.lineTotalPaise,
              })),
            },
            statusHistory: {
              create: {
                status: 'PLACED',
                note: 'Order placed and confirmed by customer.',
                occurredAt: params.now,
              },
            },
          },
          include: orderInclude,
        });

        await tx.cartItem.deleteMany({ where: { cartId: cartRow.id } });
        await tx.cart.update({ where: { id: cartRow.id }, data: { restaurantId: null } });

        return mapOrder(order);
      },
      {
        isolationLevel: 'Serializable',
        maxWait: 10_000,
        timeout: 15_000,
      },
    );
  }

  async getOrderById(orderId: string, userId: string): Promise<StoredOrder | null> {
    const order = await prisma.order.findFirst({
      where: { id: orderId, userId },
      include: orderInclude,
    });
    return order ? mapOrder(order) : null;
  }

  async listOrdersByUser(userId: string): Promise<StoredOrder[]> {
    const orders = await prisma.order.findMany({
      where: { userId },
      include: orderInclude,
      orderBy: { placedAt: 'desc' },
    });
    return orders.map(mapOrder);
  }

  async appendOrderStatuses(
    orderId: string,
    events: Array<{ status: OrderStatus; occurredAt: Date; note: string }>,
  ): Promise<StoredOrder> {
    const updated = await prisma.$transaction(async (tx) => {
      if (events.length > 0) {
        const current = await tx.order.findUnique({ where: { id: orderId } });
        if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        const currentIndex = ACTIVE_ORDER_SEQUENCE.indexOf(current.status);
        if (currentIndex < 0) {
          return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
        }
        const remainingEvents = events.filter(
          (event) => ACTIVE_ORDER_SEQUENCE.indexOf(event.status) > currentIndex,
        );
        if (remainingEvents.length === 0) {
          return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
        }

        const latest = remainingEvents[remainingEvents.length - 1];
        const claim = await tx.order.updateMany({
          where: { id: orderId, status: current.status },
          data: { status: latest.status },
        });
        if (claim.count === 1) {
          await tx.orderStatusHistory.createMany({
            data: remainingEvents.map((event) => ({
              orderId,
              status: event.status,
              note: event.note,
              occurredAt: event.occurredAt,
            })),
          });
        }
      }
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    });
    return mapOrder(updated);
  }

  async cancelOrder(
    orderId: string,
    userId: string,
    reason: string | null,
    cancelledAt: Date,
  ): Promise<StoredOrder> {
    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: { id: orderId, userId, status: { in: ['PLACED', 'ACCEPTED'] } },
        data: {
          status: 'CANCELLED',
          cancelReason: reason,
          cancelledAt,
          updatedAt: cancelledAt,
        },
      });
      if (claim.count !== 1) {
        const existing = await tx.order.findFirst({ where: { id: orderId, userId } });
        if (!existing) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        if (existing.status === 'CANCELLED') {
          throw new AppError(409, 'ORDER_ALREADY_CANCELLED', 'This order has already been cancelled.');
        }
        throw new AppError(
          409,
          'ORDER_NOT_CANCELLABLE',
          `Order cannot be cancelled while in "${existing.status}" status. Only PLACED or ACCEPTED orders can be cancelled.`,
        );
      }
      await tx.orderStatusHistory.create({
        data: {
          orderId,
          status: 'CANCELLED',
          note: reason ? `Order cancelled: ${reason}` : 'Order cancelled by customer.',
          occurredAt: cancelledAt,
        },
      });
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    });
    return mapOrder(updated);
  }
}
