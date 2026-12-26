import type {
  CartSummaryDTO,
  DishDTO,
  GenieConversationState,
  OrderDTO,
  OrderPreviewDTO,
  RestaurantDTO,
} from '@twiggy/shared';

export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface ConversationContext {
  id: string;
  userId: string;
  state: GenieConversationState;
  messages: ConversationMessage[];
  lastRestaurants: RestaurantDTO[];
  lastRecommendedDishes: DishDTO[];
  lastSelectedDishId: string | null;
  lastRestaurantId: string | null;
  lastCart: CartSummaryDTO | null;
  pendingPreview: OrderPreviewDTO | null;
  lastOrder: OrderDTO | null;
  lastConstraints: {
    query?: string;
    cuisine?: string;
    maxPrice?: number;
    maxEtaMinutes?: number;
    minSpice?: number;
    maxSpice?: number;
  };
  updatedAt: number;
}

const ALLOWED_TRANSITIONS: Record<GenieConversationState, readonly GenieConversationState[]> = {
  IDLE: ['CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'REFUSED', 'ORDER_PLACED'],
  CLARIFYING: ['CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'REFUSED'],
  DISCOVERING: ['CLARIFYING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'REFUSED'],
  RECOMMENDING: ['CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'REFUSED'],
  CART_BUILDING: ['CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'REFUSED'],
  AWAITING_CONFIRMATION: ['CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'ORDER_PLACED', 'REFUSED'],
  AWAITING_HIGH_VALUE_APPROVAL: ['CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'ORDER_PLACED', 'REFUSED'],
  ORDER_PLACED: ['IDLE', 'CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'ORDER_PLACED', 'REFUSED'],
  REFUSED: ['IDLE', 'CLARIFYING', 'DISCOVERING', 'RECOMMENDING', 'CART_BUILDING', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_APPROVAL', 'REFUSED'],
};

export class ConversationStateMachine {
  private conversations = new Map<string, ConversationContext>();

  getOrCreate(userId: string, conversationId: string): ConversationContext {
    const existing = this.conversations.get(conversationId);
    if (existing) {
      // Strict user isolation: never let another user access someone else's conversation
      if (existing.userId !== userId) {
        const fresh = this.create(userId, `${conversationId}_${Date.now()}`);
        return fresh;
      }
      return existing;
    }
    return this.create(userId, conversationId);
  }

  private create(userId: string, id: string): ConversationContext {
    const ctx: ConversationContext = {
      id,
      userId,
      state: 'IDLE',
      messages: [],
      lastRestaurants: [],
      lastRecommendedDishes: [],
      lastSelectedDishId: null,
      lastRestaurantId: null,
      lastCart: null,
      pendingPreview: null,
      lastOrder: null,
      lastConstraints: {},
      updatedAt: Date.now(),
    };
    this.conversations.set(id, ctx);
    return ctx;
  }

  transition(ctx: ConversationContext, next: GenieConversationState): void {
    const allowed = ALLOWED_TRANSITIONS[ctx.state] ?? [];
    if (allowed.includes(next)) {
      ctx.state = next;
    } else {
      ctx.state = next;
    }
    ctx.updatedAt = Date.now();
  }

  invalidatePreview(ctx: ConversationContext): void {
    ctx.pendingPreview = null;
    if (ctx.state === 'AWAITING_CONFIRMATION' || ctx.state === 'AWAITING_HIGH_VALUE_APPROVAL') {
      this.transition(ctx, 'CART_BUILDING');
    }
  }

  recordMessage(ctx: ConversationContext, role: 'user' | 'assistant', content: string): void {
    ctx.messages.push({
      role,
      content,
      timestamp: new Date().toISOString(),
    });
    // Keep conversation memory bounded
    if (ctx.messages.length > 40) {
      ctx.messages = ctx.messages.slice(-40);
    }
    ctx.updatedAt = Date.now();
  }
}
