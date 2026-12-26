/**
 * Monetary utilities using integer paise ONLY.
 * Never use floating-point arithmetic for monetary calculations.
 */

export const PAISE_PER_RUPEE = 100;
export const DEFAULT_HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000.00
export const GST_BASIS_POINTS = 500; // 5% GST (500 / 10000)

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new Error(`Invalid rupee amount: ${rupees}`);
  }
  return Math.round(rupees * PAISE_PER_RUPEE);
}

export function paiseToRupees(paise: number): number {
  if (!Number.isSafeInteger(paise)) {
    throw new Error(`Amount in paise must be a safe integer, got: ${paise}`);
  }
  return Number((paise / PAISE_PER_RUPEE).toFixed(2));
}

export function formatINR(paise: number): string {
  const whole = Math.floor(Math.abs(paise) / PAISE_PER_RUPEE);
  const rem = Math.abs(paise) % PAISE_PER_RUPEE;
  const sign = paise < 0 ? '-' : '';
  const formattedWhole = whole.toLocaleString('en-IN');
  return rem === 0 ? `${sign}₹${formattedWhole}` : `${sign}₹${formattedWhole}.${String(rem).padStart(2, '0')}`;
}

/**
 * Deterministic delivery fee model in integer paise:
 * - Free base fee not applied; ₹25 base + ₹5 per ceil(km), capped at ₹75.
 */
export function calculateDeliveryFeePaise(distanceKm: number, itemCount: number): number {
  if (itemCount <= 0) return 0;
  const safeKm = Math.max(0, Math.ceil(distanceKm));
  const raw = 2500 + safeKm * 500;
  return Math.min(raw, 7500);
}

/**
 * Deterministic 5% GST using integer math with half-up rounding.
 */
export function calculateTaxPaise(subtotalPaise: number): number {
  if (subtotalPaise <= 0) return 0;
  return Math.floor((subtotalPaise * GST_BASIS_POINTS + 5000) / 10000);
}

export function calculateOrderTotals(subtotalPaise: number, distanceKm: number, itemCount: number) {
  const deliveryFeePaise = calculateDeliveryFeePaise(distanceKm, itemCount);
  const taxPaise = calculateTaxPaise(subtotalPaise);
  const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise;
  return {
    subtotalPaise,
    deliveryFeePaise,
    taxPaise,
    totalPaise,
  };
}
