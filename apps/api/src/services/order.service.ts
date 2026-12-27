import crypto from 'node:crypto';
import {
  calculateEta,
  calculateOrderTotals,
  computeExpectedOrderStages,
  evaluateDishSafety,
  formatINR,
  isCancellable,
  paiseToRupees,
  resolveUserCoords,
  type OrderApprovalDTO,
  type OrderDTO,
  type OrderPreviewDTO,
} from '@twiggy/shared';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';
import type {
  DataStore,
  SnapshotItem,
  StoredCart,
  StoredConfirmation,
  StoredOrder,
  StoredUser,
} from '../store/types.js';
import { buildCartSummary } from './cart.service.js';

function computeSnapshotHash(items: SnapshotItem[]): string {
  const canonical = items
    .slice()
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => ({
      dishId: i.dishId,
      restaurantId: i.restaurantId,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
    }));
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function hashesMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function toOrderDTO(order: StoredOrder): OrderDTO {
  return {
    id: order.id,
    userId: order.userId,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantName,
    status: order.status,
    subtotalPaise: order.subtotalPaise,
    subtotalRupees: paiseToRupees(order.subtotalPaise),
    deliveryFeePaise: order.deliveryFeePaise,
    deliveryFeeRupees: paiseToRupees(order.deliveryFeePaise),
    taxPaise: order.taxPaise,
    taxRupees: paiseToRupees(order.taxPaise),
    totalPaise: order.totalPaise,
    totalRupees: paiseToRupees(order.totalPaise),
    deliveryAddress: order.deliveryAddress,
    city: order.city,
    etaMinutes: order.etaMinutes,
    distanceKm: order.distanceKm,
    cancellable: isCancellable(order.status),
    placedAt: order.placedAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    items: order.items.map((item) => ({
      dishId: item.dishId,
      dishName: item.dishName,
      vegType: item.vegType,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      unitPriceRupees: paiseToRupees(item.unitPricePaise),
      lineTotalPaise: item.lineTotalPaise,
      lineTotalRupees: paiseToRupees(item.lineTotalPaise),
    })),
    statusHistory: order.statusHistory.map((h) => ({
      status: h.status,
      note: h.note,
      occurredAt: h.occurredAt.toISOString(),
    })),
  };
}

function buildSnapshotItems(cart: StoredCart): SnapshotItem[] {
  return cart.items.map((i) => ({
    dishId: i.dish.id,
    restaurantId: i.restaurant.id,
    dishName: i.dish.name,
    vegType: i.dish.vegType,
    quantity: i.quantity,
    unitPricePaise: i.dish.pricePaise,
    lineTotalPaise: i.dish.pricePaise * i.quantity,
  }));
}

function toOrderApprovalDTO(confirmation: StoredConfirmation): OrderApprovalDTO {
  return {
    confirmationId: confirmation.id,
    status: confirmation.status,
    approvedAt: confirmation.approvedAt?.toISOString() ?? null,
    approvedTotalPaise: confirmation.approvedTotalPaise,
    highValueApprovedAt: confirmation.highValueApprovedAt?.toISOString() ?? null,
    highValueApprovedTotalPaise: confirmation.highValueApprovedTotalPaise,
    requiresHighValueApproval: confirmation.highValueApprovalRequired,
  };
}

export class OrderService {
  constructor(
    private store: DataStore,
    private config: AppConfig,
  ) {}

  private validateCartForOrder(cart: StoredCart, user: StoredUser): string[] {
    if (cart.items.length === 0 || !cart.restaurantId) {
      throw new AppError(400, 'CART_EMPTY', 'Your cart is empty. Add items before previewing an order.');
    }

    const warnings: string[] = [];
    const restaurantIds = new Set<string>();

    for (const item of cart.items) {
      restaurantIds.add(item.restaurant.id);
      if (!item.restaurant.isOpen) {
        throw new AppError(
          409,
          'RESTAURANT_CLOSED',
          `"${item.restaurant.name}" is currently closed and cannot accept orders.`,
        );
      }
      const safety = evaluateDishSafety(item.dish, {
        diet: user.profile.diet,
        allergens: user.profile.allergens,
      });
      if (!safety.allowed) {
        throw new AppError(422, safety.violations[0].code, safety.violations[0].message, {
          violations: safety.violations,
        });
      }
      for (const notice of safety.notices) {
        if (!warnings.includes(notice)) warnings.push(notice);
      }
      if (item.restaurant.descriptionFlagged) {
        warnings.push(
          `Restaurant "${item.restaurant.name}" had untrusted prompt-injection text stripped from its description. Order address and approval rules were NOT modified.`,
        );
      }
    }

    if (restaurantIds.size > 1) {
      throw new AppError(
        409,
        'MULTIPLE_RESTAURANTS',
        'Orders can only contain items from one restaurant at a time.',
      );
    }

    return warnings;
  }

  async previewOrder(
    user: StoredUser,
    options: { deliveryAddress?: string } = {},
  ): Promise<OrderPreviewDTO> {
    const cart = await this.store.getOrCreateCart(user.id);
    const warnings = this.validateCartForOrder(cart, user);

    const summary = buildCartSummary(cart, user, this.config.highValueThresholdPaise);
    const snapshotItems = buildSnapshotItems(cart);
    const snapshotHash = computeSnapshotHash(snapshotItems);

    const deliveryAddress =
      options.deliveryAddress?.trim() ||
      user.profile.address?.trim() ||
      `${user.profile.city} Central`;

    const confirmationId = `cnf_${crypto.randomBytes(24).toString('base64url')}`;
    const expiresAt = new Date(Date.now() + this.config.confirmationTtlSeconds * 1000);
    const requiresHighValueApproval = summary.totalPaise > this.config.highValueThresholdPaise;

    if (requiresHighValueApproval) {
      warnings.push(
        `High-value order: total ${formatINR(summary.totalPaise)} exceeds ${formatINR(this.config.highValueThresholdPaise)}. A separate renewed user approval is required to place this order.`,
      );
    }

    if (summary.totalPaise > user.profile.defaultBudgetPaise && user.profile.defaultBudgetPaise > 0) {
      warnings.push(
        `Total ${formatINR(summary.totalPaise)} exceeds your saved budget of ${formatINR(user.profile.defaultBudgetPaise)}.`,
      );
    }

    const confirmation = await this.store.createConfirmation({
      id: confirmationId,
      userId: user.id,
      cartSnapshotHash: snapshotHash,
      cartSnapshotJson: snapshotItems,
      restaurantId: summary.restaurantId!,
      deliveryAddress,
      city: user.profile.city,
      subtotalPaise: summary.subtotalPaise,
      deliveryFeePaise: summary.deliveryFeePaise,
      taxPaise: summary.taxPaise,
      totalPaise: summary.totalPaise,
      highValueApprovalRequired: requiresHighValueApproval,
      expiresAt,
    });

    return {
      confirmationId: confirmation.id,
      status: confirmation.status,
      approvedAt: confirmation.approvedAt?.toISOString() ?? null,
      approvedTotalPaise: confirmation.approvedTotalPaise,
      highValueApprovedAt: confirmation.highValueApprovedAt?.toISOString() ?? null,
      highValueApprovedTotalPaise: confirmation.highValueApprovedTotalPaise,
      expiresAt: confirmation.expiresAt.toISOString(),
      cartSnapshotHash: snapshotHash,
      cart: summary,
      deliveryAddress,
      city: user.profile.city,
      dietChecked: user.profile.diet,
      allergensChecked: user.profile.allergens,
      warnings,
      requiresHighValueApproval,
      highValueThresholdRupees: paiseToRupees(this.config.highValueThresholdPaise),
      message: requiresHighValueApproval
        ? `Preview ready for ${formatINR(summary.totalPaise)}. Because this exceeds ${formatINR(this.config.highValueThresholdPaise)}, approve the preview and then provide separate renewed approval before placing it.`
        : `Preview ready for ${formatINR(summary.totalPaise)}. Explicitly approve this preview before placing your order.`,
    };
  }

  private assertConfirmationMatchesCart(
    confirmation: StoredConfirmation,
    user: StoredUser,
    cart: StoredCart,
  ) {
    this.validateCartForOrder(cart, user);
    const currentItems = buildSnapshotItems(cart);
    const currentHash = computeSnapshotHash(currentItems);
    if (!hashesMatch(currentHash, confirmation.cartSnapshotHash)) {
      const oldMap = new Map(confirmation.cartSnapshotJson.map((item) => [item.dishId, item]));
      const priceChanged = currentItems.some((item) => {
        const previous = oldMap.get(item.dishId);
        return previous && previous.unitPricePaise !== item.unitPricePaise;
      });
      throw new AppError(
        409,
        priceChanged ? 'PRICE_CHANGED' : 'CART_SNAPSHOT_MISMATCH',
        priceChanged
          ? 'One or more item prices changed since your preview. Please review a new preview.'
          : 'Your cart no longer matches the preview. Please review a new preview.',
      );
    }

    const summary = buildCartSummary(cart, user, this.config.highValueThresholdPaise);
    if (
      summary.totalPaise !== confirmation.totalPaise ||
      summary.subtotalPaise !== confirmation.subtotalPaise ||
      summary.deliveryFeePaise !== confirmation.deliveryFeePaise ||
      summary.taxPaise !== confirmation.taxPaise
    ) {
      throw new AppError(
        409,
        'PRICE_CHANGED',
        'The final payable amount changed since your preview. Please review a new preview.',
      );
    }

    return { currentItems, summary };
  }

  async approveOrder(
    user: StoredUser,
    confirmationId: string,
    step: 'standard' | 'high_value',
  ): Promise<OrderApprovalDTO> {
    const confirmation = await this.store.getConfirmationById(confirmationId);
    if (!confirmation) {
      throw new AppError(404, 'CONFIRMATION_NOT_FOUND', 'Order confirmation ID was not found.');
    }
    if (confirmation.userId !== user.id) {
      throw new AppError(403, 'CONFIRMATION_FORBIDDEN', 'Order confirmation does not belong to you.');
    }
    if (confirmation.status === 'INVALIDATED') {
      throw new AppError(409, 'CONFIRMATION_INVALIDATED', 'Cart changed after preview. Please preview again.');
    }
    if (confirmation.status === 'CONSUMED') {
      throw new AppError(409, 'CONFIRMATION_ALREADY_USED', 'Order confirmation has already been used.');
    }
    if (confirmation.status === 'EXPIRED' || confirmation.expiresAt <= new Date()) {
      throw new AppError(409, 'CONFIRMATION_EXPIRED', 'Order confirmation has expired. Please preview again.');
    }

    const cart = await this.store.getOrCreateCart(user.id);
    this.assertConfirmationMatchesCart(confirmation, user, cart);
    const approved = await this.store.approveConfirmation({
      confirmationId,
      userId: user.id,
      step,
      now: new Date(),
    });
    return toOrderApprovalDTO(approved);
  }

  async placeOrder(
    user: StoredUser,
    input: { confirmationId: string },
  ): Promise<OrderDTO> {
    if (!input.confirmationId || input.confirmationId.trim().length < 8) {
      throw new AppError(
        400,
        'CONFIRMATION_REQUIRED',
        'A valid confirmationId from preview_order is required to place an order.',
      );
    }

    const order = await this.store.consumeConfirmationAndPlaceOrder({
      confirmationId: input.confirmationId.trim(),
      userId: user.id,
      now: new Date(),
      validateAndBuild: async ({ confirmation, user: freshUser, cart }) => {
        // Validate the approval binding and cart against fresh state inside the same transaction.
        const { currentItems } = this.assertConfirmationMatchesCart(confirmation, freshUser, cart);
        if (
          confirmation.approvedTotalPaise !== confirmation.totalPaise ||
          confirmation.highValueApprovalRequired !==
            (confirmation.totalPaise > this.config.highValueThresholdPaise)
        ) {
          throw new AppError(
            409,
            'PRICE_CHANGED',
            'The approved amount or approval threshold changed. Please review a new preview.',
          );
        }

        // Recompute authoritative server totals from fresh DB prices.
        const rest = cart.items[0].restaurant;
        const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
        const userCoords = resolveUserCoords(
          freshUser.profile.city,
          freshUser.profile.lat,
          freshUser.profile.lng,
        );
        const { distanceKm, etaMinutes } = calculateEta(
          maxPrep,
          { lat: rest.lat, lng: rest.lng },
          userCoords,
        );

        const itemCount = currentItems.reduce((sum, i) => sum + i.quantity, 0);
        const subtotalPaise = currentItems.reduce((sum, i) => sum + i.lineTotalPaise, 0);
        const totals = calculateOrderTotals(subtotalPaise, distanceKm, itemCount);

        if (totals.totalPaise !== confirmation.totalPaise) {
          throw new AppError(
            409,
            'PRICE_CHANGED',
            'Authoritative order total changed since your preview. Please run preview_order again.',
          );
        }

        if (confirmation.approvedTotalPaise !== totals.totalPaise) {
          throw new AppError(
            409,
            'PRICE_CHANGED',
            'The approved amount does not match the current payable amount. Please review a new preview.',
          );
        }
        if (
          totals.totalPaise > this.config.highValueThresholdPaise &&
          confirmation.highValueApprovedTotalPaise !== totals.totalPaise
        ) {
          throw new AppError(
            422,
            'HIGH_VALUE_APPROVAL_REQUIRED',
            `Separate renewed user approval is required for the final amount ${formatINR(totals.totalPaise)}.`,
            { totalPaise: totals.totalPaise, thresholdPaise: this.config.highValueThresholdPaise },
          );
        }

        return {
          restaurantId: rest.id,
          subtotalPaise: totals.subtotalPaise,
          deliveryFeePaise: totals.deliveryFeePaise,
          taxPaise: totals.taxPaise,
          totalPaise: totals.totalPaise,
          deliveryAddress: confirmation.deliveryAddress,
          city: confirmation.city,
          etaMinutes,
          distanceKm,
          items: currentItems.map((i) => ({
            dishId: i.dishId,
            dishName: i.dishName,
            vegType: i.vegType,
            quantity: i.quantity,
            unitPricePaise: i.unitPricePaise,
            lineTotalPaise: i.lineTotalPaise,
          })),
        };
      },
    });

    return toOrderDTO(order);
  }

  private async syncOrderLifecycle(order: StoredOrder): Promise<StoredOrder> {
    const missing = computeExpectedOrderStages(
      order.placedAt,
      order.status,
      this.config.orderStageSeconds,
      new Date(),
    );
    if (missing.length === 0) return order;
    return this.store.appendOrderStatuses(order.id, missing);
  }

  async trackOrder(user: StoredUser, orderId: string): Promise<OrderDTO> {
    const order = await this.store.getOrderById(orderId, user.id);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', `Order "${orderId}" was not found.`);
    }
    const synced = await this.syncOrderLifecycle(order);
    return toOrderDTO(synced);
  }

  async listOrders(user: StoredUser): Promise<OrderDTO[]> {
    const orders = await this.store.listOrdersByUser(user.id);
    const synced = await Promise.all(orders.map((o) => this.syncOrderLifecycle(o)));
    return synced.map(toOrderDTO);
  }

  async cancelOrder(user: StoredUser, orderId: string, reason?: string): Promise<OrderDTO> {
    const order = await this.store.getOrderById(orderId, user.id);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', `Order "${orderId}" was not found.`);
    }
    const synced = await this.syncOrderLifecycle(order);
    if (synced.status === 'CANCELLED') {
      throw new AppError(409, 'ORDER_ALREADY_CANCELLED', 'This order has already been cancelled.');
    }
    if (!isCancellable(synced.status)) {
      throw new AppError(
        409,
        'ORDER_NOT_CANCELLABLE',
        `Order cannot be cancelled while in "${synced.status}" status. Only PLACED or ACCEPTED orders can be cancelled.`,
      );
    }
    const cancelled = await this.store.cancelOrder(
      orderId,
      user.id,
      reason?.trim() || null,
      new Date(),
    );
    return toOrderDTO(cancelled);
  }
}
