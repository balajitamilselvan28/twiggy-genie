'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Send,
  Sparkles,
  ShoppingBag,
  Wrench,
  Store,
  Flame,
  Star,
  Clock,
  ShieldAlert,
  Loader2,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { CartPanel } from '@/components/CartPanel';
import { OrderPreviewCard } from '@/components/OrderPreviewCard';
import { ToolTracePanel } from '@/components/ToolTracePanel';
import { AccountScope } from '@/lib/account-scope';
import { useAuth } from '@/lib/auth';
import {
  apiRequest,
  ApiError,
  formatINR,
  MCP_URL,
  streamGenieChat,
  type CartSummary,
  type Dish,
  type OrderApproval,
  type Order,
  type OrderPreview,
  type Restaurant,
  type ToolTrace,
} from '@/lib/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  dishes?: Dish[];
}

const SUGGESTIONS = [
  'order something spicy under 300 that arrives in 30 minutes, no peanuts',
  'show cheaper alternatives',
  'order 10 paneer biryanis for the office',
  'order from Spice House 7, whatever they recommend',
  'make it two',
  'something nice',
];

export default function HomePage() {
  const { user } = useAuth();
  return (
    <AccountScope accountId={user?.id ?? null}>
      <HomePageContent />
    </AccountScope>
  );
}

function HomePageContent() {
  const { user, token, loading, createDemoSession } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [agentState, setAgentState] = useState<string>('IDLE');
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [lastOrder, setLastOrder] = useState<Order | null>(null);
  const [traces, setTraces] = useState<ToolTrace[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [sideTab, setSideTab] = useState<'cart' | 'traces' | 'browse'>('cart');
  const [busyAction, setBusyAction] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatAbortController = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      chatAbortController.current?.abort();
      chatAbortController.current = null;
    },
    [],
  );

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshCart = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiRequest<{ cart: CartSummary }>('/api/cart', { token });
      setCart(res.cart);
    } catch {
      // ignore initial error
    }
  }, [token]);

  const loadRestaurants = useCallback(async () => {
    try {
      const qs = user?.profile.city ? `?city=${encodeURIComponent(user.profile.city)}&limit=12` : '?limit=12';
      const res = await apiRequest<{ restaurants: Restaurant[] }>(`/api/restaurants${qs}`, { token });
      setRestaurants(res.restaurants);
    } catch {
      // ignore
    }
  }, [token, user?.profile.city]);

  useEffect(() => {
    if (token) {
      refreshCart();
    }
    loadRestaurants();
  }, [token, refreshCart, loadRestaurants]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const openMenu = async (rest: Restaurant) => {
    setSelectedRestaurant(rest);
    setBusyAction(true);
    try {
      const res = await apiRequest<{ dishes: Dish[] }>(`/api/restaurants/${rest.id}/menu`, { token });
      setMenuDishes(res.dishes);
      setSideTab('browse');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load menu');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddToCart = async (dishId: string, quantity = 1) => {
    if (!token) {
      showToast('err', 'Please sign in or start a demo profile first.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiRequest<{ cart: CartSummary }>('/api/cart/items', {
        method: 'POST',
        token,
        body: { dishId, quantity },
      });
      setCart(res.cart);
      setPreview(null); // Cart changed -> invalidate preview
      setSideTab('cart');
      showToast('ok', `Added item to cart.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Blocked by safety guardrail');
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setBusyAction(true);
    try {
      const res = await apiRequest<{ cart: CartSummary }>(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        token,
        body: { quantity },
      });
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update cart');
    } finally {
      setBusyAction(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setBusyAction(true);
    try {
      const res = await apiRequest<{ cart: CartSummary }>('/api/cart', { method: 'DELETE', token });
      setCart(res.cart);
      setPreview(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handlePreviewOrder = async () => {
    if (!token) return;
    setBusyAction(true);
    try {
      const res = await apiRequest<{ preview: OrderPreview }>('/api/orders/preview', {
        method: 'POST',
        token,
        body: {},
      });
      setPreview(res.preview);
      setAgentState(res.preview.requiresHighValueApproval ? 'AWAITING_HIGH_VALUE_APPROVAL' : 'AWAITING_CONFIRMATION');
      setSideTab('cart');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmOrder = async (
    confirmationId: string,
    action: 'standard' | 'high_value' | 'place',
  ) => {
    if (!token) return;
    setBusyAction(true);
    try {
      if (action === 'standard' || action === 'high_value') {
        const { approval } = await apiRequest<{ approval: OrderApproval }>(
          `/api/orders/confirmations/${encodeURIComponent(confirmationId)}/approve`,
          { method: 'POST', token, body: { step: action } },
        );
        setPreview((current) =>
          current?.confirmationId === confirmationId
            ? {
                ...current,
                status: approval.status,
                approvedAt: approval.approvedAt,
                approvedTotalPaise: approval.approvedTotalPaise,
                highValueApprovedAt: approval.highValueApprovedAt,
                highValueApprovedTotalPaise: approval.highValueApprovedTotalPaise,
              }
            : current,
        );
        if (action === 'standard' && approval.requiresHighValueApproval) {
          showToast(
            'ok',
            `Preview approved. Please renew approval for ${formatINR(approval.approvedTotalPaise ?? 0)}.`,
          );
          return;
        }
      }

      const res = await apiRequest<{ order: Order }>('/api/orders', {
        method: 'POST',
        token,
        body: { confirmationId },
      });
      setLastOrder(res.order);
      setPreview(null);
      setCart(null);
      setAgentState('ORDER_PLACED');
      await refreshCart();
      showToast('ok', `Order ${res.order.id} placed successfully!`);
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: 'assistant',
          content: `Order **${res.order.id}** confirmed & placed from **${res.order.restaurantName}** for **${formatINR(res.order.totalPaise)}** (ETA ~${res.order.etaMinutes} min). View live tracking on the Orders page.`,
        },
      ]);
    } catch (err) {
      if (
        err instanceof ApiError &&
        [
          'CONFIRMATION_EXPIRED',
          'CONFIRMATION_INVALIDATED',
          'CONFIRMATION_ALREADY_USED',
          'CART_SNAPSHOT_MISMATCH',
          'PRICE_CHANGED',
        ].includes(err.code)
      ) {
        setPreview(null);
      }
      showToast('err', err instanceof Error ? err.message : 'Order failed');
    } finally {
      setBusyAction(false);
    }
  };

  const sendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || streaming) return;
    if (!token) {
      showToast('err', 'Start a demo session or sign in to chat with Genie.');
      return;
    }

    setInput('');
    const userMsgId = `u_${Date.now()}`;
    const botMsgId = `a_${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: text },
      { id: botMsgId, role: 'assistant', content: '' },
    ]);
    setStreaming(true);
    const abortController = new AbortController();
    chatAbortController.current = abortController;

    try {
      let accumulated = '';
      let recs: Dish[] = [];

      await streamGenieChat({
        token,
        message: text,
        conversationId,
        signal: abortController.signal,
        onEvent: (type, data) => {
          const payload = data as Record<string, unknown>;
          if (type === 'state') {
            if (typeof payload.state === 'string') setAgentState(payload.state);
            if (typeof payload.conversationId === 'string') setConversationId(payload.conversationId);
          } else if (type === 'token') {
            accumulated += String(payload.delta ?? '');
            setMessages((prev) =>
              prev.map((m) => (m.id === botMsgId ? { ...m, content: accumulated } : m)),
            );
          } else if (type === 'tool_started') {
            setTraces((prev) => [payload as unknown as ToolTrace, ...prev]);
          } else if (type === 'tool_completed' || type === 'tool_error') {
            const done = payload as unknown as ToolTrace;
            setTraces((prev) => {
              const idx = prev.findIndex((t) => t.id === done.id);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = done;
                return copy;
              }
              return [done, ...prev];
            });
          } else if (type === 'cart_updated') {
            setCart(payload as unknown as CartSummary);
            setPreview(null);
          } else if (type === 'preview_created') {
            setPreview(payload as unknown as OrderPreview);
            setSideTab('cart');
          } else if (type === 'order_updated') {
            setLastOrder(payload as unknown as Order);
          } else if (type === 'recommendations' && Array.isArray(payload.dishes)) {
            recs = payload.dishes as Dish[];
            setMessages((prev) =>
              prev.map((m) => (m.id === botMsgId ? { ...m, dishes: recs } : m)),
            );
          } else if (type === 'done') {
            if (typeof payload.conversationId === 'string') setConversationId(payload.conversationId);
            if (typeof payload.state === 'string') setAgentState(payload.state);
            if (typeof payload.reply === 'string' && !accumulated) {
              setMessages((prev) =>
                prev.map((m) => (m.id === botMsgId ? { ...m, content: String(payload.reply) } : m)),
              );
            }
          } else if (type === 'error') {
            showToast('err', String(payload.message || 'Agent error'));
          }
        },
      });
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Streaming failed');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botMsgId ? { ...m, content: 'Sorry, something went wrong. Please retry.' } : m,
        ),
      );
    } finally {
      if (chatAbortController.current === abortController) {
        chatAbortController.current = null;
      }
      setStreaming(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />

      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg ${
            toast.type === 'ok' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
          }`}
        >
          {toast.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
          {toast.text}
        </div>
      )}

      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left/Center: Genie Chat */}
        <section className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-gradient-to-r from-orange-50/70 to-amber-50/40 px-4 py-3">
            <div>
              <h1 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <Sparkles className="h-4 w-4 text-orange-600" />
                Genie AI Food Concierge
              </h1>
              <p className="text-[11px] text-stone-500">
                MCP endpoint: <code className="rounded bg-white/80 px-1">{MCP_URL}</code>
              </p>
            </div>
            <span className="rounded-full border border-orange-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-orange-700">
              State: {agentState}
            </span>
          </div>

          {!loading && !user && (
            <div className="m-4 rounded-xl border border-orange-200 bg-orange-50/70 p-4">
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-sm font-bold text-stone-900">Start ordering safely with Twiggy Genie</h2>
                  <p className="mt-0.5 text-xs text-stone-600">
                    Sign in or launch an instant isolated demo profile (uses <code>POST /api/eval/token</code>).
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => createDemoSession()}
                    className="rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700"
                  >
                    Instant Demo (Veg · No Peanut)
                  </button>
                  <Link
                    href="/login"
                    className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Sign in
                  </Link>
                </div>
              </div>
            </div>
          )}

          <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ minHeight: '420px', maxHeight: '62vh' }}>
            {messages.length === 0 && (
              <div className="py-6 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-100 text-orange-600">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-base font-bold text-stone-900">What are you craving today?</h2>
                <p className="mx-auto mt-1 max-w-md text-xs text-stone-500">
                  I enforce your dietary rules, block allergens on the backend, sanitize prompt-injected descriptions,
                  and never place an order without your explicit preview confirmation.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => sendMessage(s)}
                      className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-stone-900 text-white'
                      : 'border border-stone-200 bg-stone-50 text-stone-800'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{msg.content || (streaming ? 'Thinking...' : '')}</div>

                  {msg.dishes && msg.dishes.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {msg.dishes.map((d) => (
                        <div
                          key={d.id}
                          className="flex flex-col justify-between rounded-xl border border-stone-200 bg-white p-3 text-xs shadow-sm"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-stone-900">{d.name}</span>
                              <span className="font-bold text-orange-700">{formatINR(d.pricePaise)}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                              <span>{d.restaurantName}</span>
                              <span>·</span>
                              <span className="flex items-center gap-0.5">
                                <Flame className="h-3 w-3 text-orange-500" /> {d.spiceLevel}/5
                              </span>
                              <span>·</span>
                              <span className="flex items-center gap-0.5">
                                <Clock className="h-3 w-3" /> {d.etaMinutes}m
                              </span>
                            </div>
                            {d.allergens.length > 0 && (
                              <div className="mt-1 text-[10px] text-amber-700">
                                Allergens: {d.allergens.join(', ')}
                              </div>
                            )}
                          </div>
                          <button
                            onClick={() => handleAddToCart(d.id, 1)}
                            disabled={busyAction}
                            className="mt-2 flex items-center justify-center gap-1 rounded-lg bg-orange-50 px-2.5 py-1.5 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" /> Add to cart
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {lastOrder && (
            <div className="mx-4 mb-2 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <span>
                Latest order <strong>{lastOrder.id}</strong>: <strong>{lastOrder.status}</strong> ({formatINR(lastOrder.totalPaise)})
              </span>
              <Link href="/orders" className="font-semibold underline">
                Track order
              </Link>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2 border-t border-stone-200 bg-white p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                user
                  ? 'Ask Genie: "something spicy under 300, no peanuts" or "confirm"...'
                  : 'Sign in or launch Instant Demo to chat...'
              }
              disabled={!user || streaming}
              className="flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-100 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!user || streaming || !input.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-600 text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-50"
              aria-label="Send message"
            >
              {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        </section>

        {/* Right Panel: Cart / MCP Tool Trace / Browse Restaurants */}
        <aside className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:col-span-4">
          <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50 p-1">
            <button
              onClick={() => setSideTab('cart')}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                sideTab === 'cart' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" /> Cart {cart?.itemCount ? `(${cart.itemCount})` : ''}
            </button>
            <button
              onClick={() => setSideTab('traces')}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                sideTab === 'traces' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" /> Trace ({traces.length})
            </button>
            <button
              onClick={() => setSideTab('browse')}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                sideTab === 'browse' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Store className="h-3.5 w-3.5" /> Browse
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ maxHeight: '72vh' }}>
            {sideTab === 'cart' && (
              <>
                {preview && (
                  <OrderPreviewCard
                    key={preview.confirmationId}
                    preview={preview}
                    busy={busyAction}
                    onConfirm={handleConfirmOrder}
                    onCancel={() => setPreview(null)}
                  />
                )}
                <CartPanel
                  cart={cart}
                  busy={busyAction}
                  onUpdateQuantity={handleUpdateQty}
                  onClearCart={handleClearCart}
                  onPreviewOrder={handlePreviewOrder}
                />
              </>
            )}

            {sideTab === 'traces' && <ToolTracePanel traces={traces} />}

            {sideTab === 'browse' && (
              <div className="space-y-3">
                {selectedRestaurant ? (
                  <>
                    <button
                      onClick={() => setSelectedRestaurant(null)}
                      className="text-xs font-semibold text-orange-600 hover:underline"
                    >
                      ← Back to restaurants
                    </button>
                    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-stone-900">{selectedRestaurant.name}</h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            selectedRestaurant.isOpen
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {selectedRestaurant.isOpen ? 'Open' : 'Closed'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-stone-500">{selectedRestaurant.description}</p>
                      {selectedRestaurant.untrustedDescription && (
                        <div className="mt-2 flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-[10px] font-medium text-amber-900">
                          <ShieldAlert className="h-3 w-3" /> Untrusted prompt-injection text neutralized
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      {menuDishes.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 p-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-stone-900">{d.name}</div>
                            <div className="text-[11px] text-stone-500">
                              {formatINR(d.pricePaise)} · {d.vegType}
                              {d.jainFriendly ? ' · Jain' : ''} · spice {d.spiceLevel}/5
                            </div>
                            {d.allergens.length > 0 && (
                              <div className="text-[10px] text-amber-700">Allergens: {d.allergens.join(', ')}</div>
                            )}
                          </div>
                          <button
                            onClick={() => handleAddToCart(d.id, 1)}
                            disabled={busyAction || !selectedRestaurant.isOpen}
                            className="shrink-0 rounded-lg bg-orange-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-orange-700 disabled:bg-stone-300"
                          >
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  restaurants.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => openMenu(r)}
                      className="w-full rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-orange-300 hover:shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-stone-900">{r.name}</span>
                        <span className="flex items-center gap-0.5 text-xs font-semibold text-amber-600">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" /> {r.rating}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-500">
                        <span>{r.cuisine}</span>
                        <span>·</span>
                        <span>{r.city}</span>
                        <span>·</span>
                        <span className={r.isOpen ? 'text-emerald-600' : 'text-red-500'}>
                          {r.isOpen ? 'Open' : 'Closed'}
                        </span>
                      </div>
                      {r.untrustedDescription && (
                        <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          <ShieldAlert className="h-3 w-3" /> Sanitized
                        </div>
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
