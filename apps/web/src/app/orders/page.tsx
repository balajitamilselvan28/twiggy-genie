'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Package, RefreshCw, XCircle, CheckCircle2 } from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { apiRequest, formatINR, type Order, type OrderStatus } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const STAGES: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export default function OrdersPage() {
  const { user, token, loading } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState('');

  const loadOrders = useCallback(async () => {
    if (!token) return;
    setFetching(true);
    setError('');
    try {
      const res = await apiRequest<{ orders: Order[] }>('/api/orders', { token });
      setOrders(res.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load orders');
    } finally {
      setFetching(false);
    }
  }, [token]);

  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 8000);
    return () => clearInterval(timer);
  }, [loadOrders]);

  const cancelOrder = async (orderId: string) => {
    if (!token) return;
    try {
      await apiRequest(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        token,
        body: { reason: 'Cancelled from Orders page' },
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel order');
    }
  };

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-stone-900">Your Orders</h1>
            <p className="text-xs text-stone-500">Live deterministic lifecycle tracking (auto-refreshes every 8s)</p>
          </div>
          {token && (
            <button
              onClick={loadOrders}
              disabled={fetching}
              className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fetching ? 'animate-spin' : ''}`} /> Refresh
            </button>
          )}
        </div>

        {error && <div className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</div>}

        {!loading && !user ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
            <p className="text-sm text-stone-600">Sign in to view your order history and tracking.</p>
            <Link href="/login" className="mt-4 inline-block rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white">
              Sign in
            </Link>
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200 bg-white p-12 text-center">
            <Package className="mx-auto mb-2 h-9 w-9 text-stone-300" />
            <p className="text-sm font-medium text-stone-600">No orders yet</p>
            <Link href="/" className="mt-3 inline-block text-xs font-semibold text-orange-600 hover:underline">
              Order something with Genie →
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const stageIdx = STAGES.indexOf(order.status);
              return (
                <div key={order.id} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-stone-900">{order.restaurantName}</h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            order.status === 'CANCELLED'
                              ? 'bg-red-100 text-red-700'
                              : order.status === 'DELIVERED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-orange-100 text-orange-700'
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-stone-500">
                        {order.id} · {new Date(order.placedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-base font-bold text-stone-900">{formatINR(order.totalPaise)}</div>
                      <div className="text-[11px] text-stone-500">ETA ~{order.etaMinutes} min</div>
                    </div>
                  </div>

                  {order.status !== 'CANCELLED' ? (
                    <div className="mt-4 grid grid-cols-5 gap-1">
                      {STAGES.map((st, idx) => {
                        const reached = idx <= stageIdx;
                        return (
                          <div key={st} className="text-center">
                            <div
                              className={`mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${
                                reached ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-stone-400'
                              }`}
                            >
                              {reached ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                            </div>
                            <div className={`text-[9px] font-semibold ${reached ? 'text-stone-800' : 'text-stone-400'}`}>
                              {st.replace(/_/g, ' ')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                      <XCircle className="h-4 w-4" /> Order cancelled
                    </div>
                  )}

                  <div className="mt-4 space-y-1 border-t border-stone-100 pt-3 text-xs text-stone-700">
                    {order.items.map((item) => (
                      <div key={item.dishId} className="flex justify-between">
                        <span>{item.quantity}× {item.dishName}</span>
                        <span className="font-medium">{formatINR(item.lineTotalPaise)}</span>
                      </div>
                    ))}
                  </div>

                  {order.cancellable && (
                    <div className="mt-3 flex justify-end">
                      <button
                        onClick={() => cancelOrder(order.id)}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        Cancel Order
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
