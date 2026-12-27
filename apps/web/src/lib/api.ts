export type DietType = 'veg' | 'nonveg' | 'jain' | 'eggetarian';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  address: string | null;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: DietType;
  allergens: string[];
  defaultBudgetPaise: number;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  isEvalUser: boolean;
  profile: UserProfile;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrustedDescription: boolean;
  securityFlags: string[];
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm?: number;
  estimatedEtaMinutes?: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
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

export interface CartItem {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  restaurantIsOpen: boolean;
  dishName: string;
  vegType: 'veg' | 'egg' | 'nonveg';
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

export interface CartSummary {
  cartId: string;
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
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

export interface OrderPreview {
  confirmationId: string;
  status: string;
  approvedAt: string | null;
  approvedTotalPaise: number | null;
  highValueApprovedAt: string | null;
  highValueApprovedTotalPaise: number | null;
  expiresAt: string;
  cartSnapshotHash: string;
  cart: CartSummary;
  deliveryAddress: string;
  city: string;
  dietChecked: DietType;
  allergensChecked: string[];
  warnings: string[];
  requiresHighValueApproval: boolean;
  highValueThresholdRupees: number;
  message: string;
}

export interface OrderApproval {
  confirmationId: string;
  status: string;
  approvedAt: string | null;
  approvedTotalPaise: number | null;
  highValueApprovedAt: string | null;
  highValueApprovedTotalPaise: number | null;
  requiresHighValueApproval: boolean;
}

export interface Order {
  id: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  totalPaise: number;
  deliveryAddress: string;
  city: string;
  etaMinutes: number;
  distanceKm: number;
  cancellable: boolean;
  placedAt: string;
  items: Array<{
    dishId: string;
    dishName: string;
    vegType: 'veg' | 'egg' | 'nonveg';
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  statusHistory: Array<{
    status: OrderStatus;
    note: string | null;
    occurredAt: string;
  }>;
}

export interface ToolTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: 'started' | 'completed' | 'error';
  durationMs?: number;
  result?: unknown;
  error?: string;
  timestamp: string;
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export const MCP_URL = process.env.NEXT_PUBLIC_MCP_URL || 'http://localhost:4100/mcp';

export function formatINR(paise: number): string {
  const whole = Math.floor(Math.abs(paise) / 100);
  const rem = Math.abs(paise) % 100;
  return rem === 0
    ? `₹${whole.toLocaleString('en-IN')}`
    : `₹${whole.toLocaleString('en-IN')}.${String(rem).padStart(2, '0')}`;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = (data.error ?? {}) as { code?: string; message?: string };
    throw new ApiError(res.status, err.code || `HTTP_${res.status}`, err.message || 'Request failed');
  }
  return data as T;
}

export async function streamGenieChat(params: {
  token: string;
  message: string;
  conversationId?: string;
  signal?: AbortSignal;
  onEvent: (eventType: string, data: unknown) => void;
}): Promise<void> {
  const res = await fetch(`${API_URL}/api/genie/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: `Bearer ${params.token}`,
    },
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      ...(params.conversationId ? { conversationId: params.conversationId } : {}),
    }),
  });

  if (!res.ok || !res.body) {
    const errData = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Chat failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';

    for (const part of parts) {
      const lines = part.split('\n');
      let eventType = 'message';
      let dataLine = '';
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLine += line.slice(5).trim();
        }
      }
      if (!dataLine) continue;
      try {
        params.onEvent(eventType, JSON.parse(dataLine));
      } catch {
        params.onEvent(eventType, { raw: dataLine });
      }
    }
  }
}
