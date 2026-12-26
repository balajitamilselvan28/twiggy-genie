import type { OrderStatus } from './types.js';

export const ACTIVE_ORDER_SEQUENCE: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set(['PLACED', 'ACCEPTED']);

export const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and confirmed by customer.',
  ACCEPTED: 'Restaurant accepted your order.',
  PREPARING: 'Kitchen is preparing your food.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled by customer.',
};

export function isCancellable(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.has(status);
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Deterministic timestamp-based order progression (no background worker required).
 * Given placedAt and stageSeconds, returns the full sequence of states that should
 * have been reached by `now`.
 */
export function computeExpectedOrderStages(
  placedAt: Date,
  currentStatus: OrderStatus,
  stageSeconds: number,
  now: Date = new Date(),
): Array<{ status: OrderStatus; occurredAt: Date; note: string }> {
  if (currentStatus === 'CANCELLED' || currentStatus === 'DELIVERED') {
    return [];
  }

  const safeStageMs = Math.max(1, stageSeconds) * 1000;
  const elapsedMs = Math.max(0, now.getTime() - placedAt.getTime());
  const targetIndex = Math.min(
    ACTIVE_ORDER_SEQUENCE.length - 1,
    Math.floor(elapsedMs / safeStageMs),
  );
  const currentIndex = ACTIVE_ORDER_SEQUENCE.indexOf(currentStatus);
  if (currentIndex < 0 || targetIndex <= currentIndex) {
    return [];
  }

  const missing: Array<{ status: OrderStatus; occurredAt: Date; note: string }> = [];
  for (let i = currentIndex + 1; i <= targetIndex; i++) {
    const status = ACTIVE_ORDER_SEQUENCE[i];
    missing.push({
      status,
      occurredAt: new Date(placedAt.getTime() + i * safeStageMs),
      note: STAGE_NOTES[status],
    });
  }
  return missing;
}

export function getStageNote(status: OrderStatus): string {
  return STAGE_NOTES[status];
}
