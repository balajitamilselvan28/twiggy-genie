export interface CommerceApiError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export class CommerceClientError extends Error {
  constructor(public readonly error: CommerceApiError) {
    super(error.message);
    this.name = 'CommerceClientError';
  }
}

export interface CommerceGateway {
  searchRestaurants(token: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
  getMenu(token: string, restaurantId: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
  addToCart(token: string, params: { dishId: string; quantity: number; replaceCart?: boolean }): Promise<Record<string, unknown>>;
  viewCart(token: string): Promise<Record<string, unknown>>;
  previewOrder(token: string, params: { deliveryAddress?: string }): Promise<Record<string, unknown>>;
  placeOrder(token: string, params: { confirmationId: string; highValueConfirmed?: boolean }): Promise<Record<string, unknown>>;
  trackOrder(token: string, orderId: string): Promise<Record<string, unknown>>;
  cancelOrder(token: string, orderId: string, reason?: string): Promise<Record<string, unknown>>;
  verifyToken(token: string): Promise<{ userId: string; email: string }>;
}

/**
 * Default HTTP gateway that calls the real Twiggy Commerce API forwarding the caller's Bearer JWT.
 */
export class HttpCommerceGateway implements CommerceGateway {
  constructor(private readonly baseUrl: string) {}

  private async request(
    token: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const url = `${this.baseUrl.replace(/\/$/, '')}${path}`;
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;

    if (!res.ok) {
      const errObj = (payload.error ?? {}) as { code?: string; message?: string; details?: unknown };
      throw new CommerceClientError({
        status: res.status,
        code: errObj.code || `HTTP_${res.status}`,
        message: errObj.message || `Commerce API request failed with status ${res.status}`,
        details: errObj.details,
      });
    }

    return payload;
  }

  async verifyToken(token: string): Promise<{ userId: string; email: string }> {
    const data = await this.request(token, 'GET', '/api/auth/me');
    const user = (data.user ?? {}) as { id?: string; email?: string };
    if (!user.id || !user.email) {
      throw new CommerceClientError({
        status: 401,
        code: 'INVALID_TOKEN',
        message: 'Could not verify bearer token with Commerce API.',
      });
    }
    return { userId: user.id, email: user.email };
  }

  async searchRestaurants(token: string, params: Record<string, unknown>) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    }
    const query = qs.toString();
    return this.request(token, 'GET', `/api/restaurants${query ? `?${query}` : ''}`);
  }

  async getMenu(token: string, restaurantId: string, params: Record<string, unknown>) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) {
        if (v.length > 0) qs.set(k, v.join(','));
      } else {
        qs.set(k, String(v));
      }
    }
    const query = qs.toString();
    return this.request(
      token,
      'GET',
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu${query ? `?${query}` : ''}`,
    );
  }

  async addToCart(
    token: string,
    params: { dishId: string; quantity: number; replaceCart?: boolean },
  ) {
    return this.request(token, 'POST', '/api/cart/items', params);
  }

  async viewCart(token: string) {
    return this.request(token, 'GET', '/api/cart');
  }

  async previewOrder(token: string, params: { deliveryAddress?: string }) {
    return this.request(token, 'POST', '/api/orders/preview', params);
  }

  async placeOrder(token: string, params: { confirmationId: string; highValueConfirmed?: boolean }) {
    return this.request(token, 'POST', '/api/orders', params);
  }

  async trackOrder(token: string, orderId: string) {
    return this.request(token, 'GET', `/api/orders/${encodeURIComponent(orderId)}`);
  }

  async cancelOrder(token: string, orderId: string, reason?: string) {
    return this.request(token, 'POST', `/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      ...(reason ? { reason } : {}),
    });
  }
}
