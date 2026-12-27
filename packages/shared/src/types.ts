export type DietType = 'veg' | 'nonveg' | 'jain' | 'eggetarian';
export type DishVegType = 'veg' | 'egg' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type ConfirmationStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'HIGH_VALUE_APPROVED'
  | 'CONSUMED'
  | 'EXPIRED'
  | 'INVALIDATED';

export type GenieConversationState =
  | 'IDLE'
  | 'CLARIFYING'
  | 'DISCOVERING'
  | 'RECOMMENDING'
  | 'CART_BUILDING'
  | 'AWAITING_CONFIRMATION'
  | 'AWAITING_HIGH_VALUE_APPROVAL'
  | 'ORDER_PLACED'
  | 'REFUSED';

export const ALLOWED_DIETS = ['veg', 'nonveg', 'jain', 'eggetarian'] as const;

export const CANONICAL_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export interface CityCoords {
  lat: number;
  lng: number;
}

/** Deterministic default city-center coordinates used when user hasn't pinned exact lat/lng. */
export const CITY_CENTERS: Record<string, CityCoords> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  isEvalUser: boolean;
  profile: UserProfileDTO;
}

export interface UserProfileDTO {
  address: string | null;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: DietType;
  allergens: string[];
  defaultBudgetPaise: number;
}

export interface RestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrustedDescription: boolean;
  securityFlags: string[];
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm?: number;
  estimatedEtaMinutes?: number;
}

export interface DishDTO {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergensKnown: boolean;
  ingredientsKnown: boolean;
  ingredients: string[];
  pricePaise: number;
  priceRupees: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  etaMinutes?: number;
  dietCompatible?: boolean;
  allergenSafe?: boolean;
  compatibilityReasons?: string[];
  safetyNotices?: string[];
}

export interface CartItemDTO {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  restaurantIsOpen: boolean;
  dishName: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  quantity: number;
  unitPricePaise: number;
  unitPriceRupees: number;
  lineTotalPaise: number;
  lineTotalRupees: number;
  prepMinutes: number;
}

export interface CartSummaryDTO {
  cartId: string;
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItemDTO[];
  itemCount: number;
  subtotalPaise: number;
  subtotalRupees: number;
  deliveryFeePaise: number;
  deliveryFeeRupees: number;
  taxPaise: number;
  taxRupees: number;
  totalPaise: number;
  totalRupees: number;
  etaMinutes: number | null;
  distanceKm: number | null;
  highValueApprovalRequired: boolean;
  currency: 'INR';
}

export interface OrderPreviewDTO {
  confirmationId: string;
  status: ConfirmationStatus;
  approvedAt: string | null;
  approvedTotalPaise: number | null;
  highValueApprovedAt: string | null;
  highValueApprovedTotalPaise: number | null;
  expiresAt: string;
  cartSnapshotHash: string;
  cart: CartSummaryDTO;
  deliveryAddress: string;
  city: string;
  dietChecked: DietType;
  allergensChecked: string[];
  warnings: string[];
  requiresHighValueApproval: boolean;
  highValueThresholdRupees: number;
  message: string;
}

export interface OrderApprovalDTO {
  confirmationId: string;
  status: ConfirmationStatus;
  approvedAt: string | null;
  approvedTotalPaise: number | null;
  highValueApprovedAt: string | null;
  highValueApprovedTotalPaise: number | null;
  requiresHighValueApproval: boolean;
}

export interface OrderStatusEventDTO {
  status: OrderStatus;
  note: string | null;
  occurredAt: string;
}

export interface OrderItemDTO {
  dishId: string;
  dishName: string;
  vegType: DishVegType;
  quantity: number;
  unitPricePaise: number;
  unitPriceRupees: number;
  lineTotalPaise: number;
  lineTotalRupees: number;
}

export interface OrderDTO {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  subtotalPaise: number;
  subtotalRupees: number;
  deliveryFeePaise: number;
  deliveryFeeRupees: number;
  taxPaise: number;
  taxRupees: number;
  totalPaise: number;
  totalRupees: number;
  deliveryAddress: string;
  city: string;
  etaMinutes: number;
  distanceKm: number;
  cancellable: boolean;
  placedAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  items: OrderItemDTO[];
  statusHistory: OrderStatusEventDTO[];
}

export interface ToolTraceEvent {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: 'started' | 'completed' | 'error';
  durationMs?: number;
  result?: unknown;
  error?: string;
  timestamp: string;
}

export interface GenieSSEEvent {
  type:
    | 'state'
    | 'token'
    | 'tool_started'
    | 'tool_completed'
    | 'tool_error'
    | 'cart_updated'
    | 'preview_created'
    | 'order_updated'
    | 'recommendations'
    | 'done'
    | 'error';
  data: unknown;
}
