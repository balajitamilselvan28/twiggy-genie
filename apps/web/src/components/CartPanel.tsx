'use client';

import React from 'react';
import { ShoppingBag, Trash2, Plus, Minus, Clock, AlertTriangle, ArrowRight } from 'lucide-react';
import { formatINR, type CartSummary } from '@/lib/api';

interface CartPanelProps {
  cart: CartSummary | null;
  busy?: boolean;
  onUpdateQuantity: (dishId: string, quantity: number) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
}

export function CartPanel({ cart, busy, onUpdateQuantity, onClearCart, onPreviewOrder }: CartPanelProps) {
  if (!cart || cart.items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/50 p-8 text-center">
        <ShoppingBag className="mb-2 h-8 w-8 text-stone-300" />
        <p className="text-sm font-medium text-stone-600">Your cart is empty</p>
        <p className="mt-1 text-xs text-stone-400">Ask Genie for dishes or click Add on any menu card.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">{cart.restaurantName}</h3>
          {cart.etaMinutes !== null && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-500">
              <Clock className="h-3 w-3" /> ~{cart.etaMinutes} min ETA
              {cart.distanceKm !== null ? ` · ${cart.distanceKm} km` : ''}
            </p>
          )}
        </div>
        <button
          onClick={onClearCart}
          disabled={busy}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-stone-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
        >
          <Trash2 className="h-3 w-3" /> Clear
        </button>
      </div>

      <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
        {cart.items.map((item) => (
          <div key={item.dishId} className="flex items-center justify-between gap-2 p-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-sm border ${
                    item.vegType === 'veg'
                      ? 'border-emerald-600 bg-emerald-500'
                      : item.vegType === 'egg'
                        ? 'border-amber-600 bg-amber-500'
                        : 'border-red-600 bg-red-500'
                  }`}
                />
                <span className="truncate text-sm font-medium text-stone-900">{item.dishName}</span>
              </div>
              <div className="mt-0.5 text-xs text-stone-500">
                {formatINR(item.unitPricePaise)} each · {item.dishId}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-stone-200 bg-stone-50">
                <button
                  onClick={() => onUpdateQuantity(item.dishId, item.quantity - 1)}
                  disabled={busy}
                  className="p-1 text-stone-600 hover:text-stone-900 disabled:opacity-50"
                  aria-label="Decrease quantity"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[20px] text-center text-xs font-semibold">{item.quantity}</span>
                <button
                  onClick={() => onUpdateQuantity(item.dishId, item.quantity + 1)}
                  disabled={busy}
                  className="p-1 text-stone-600 hover:text-stone-900 disabled:opacity-50"
                  aria-label="Increase quantity"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="w-16 text-right text-sm font-semibold text-stone-900">
                {formatINR(item.lineTotalPaise)}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-1.5 rounded-xl bg-stone-50 p-3 text-xs">
        <div className="flex justify-between text-stone-600">
          <span>Subtotal</span>
          <span>{formatINR(cart.subtotalPaise)}</span>
        </div>
        <div className="flex justify-between text-stone-600">
          <span>Delivery fee</span>
          <span>{formatINR(cart.deliveryFeePaise)}</span>
        </div>
        <div className="flex justify-between text-stone-600">
          <span>GST (5%)</span>
          <span>{formatINR(cart.taxPaise)}</span>
        </div>
        <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
          <span>Total</span>
          <span>{formatINR(cart.totalPaise)}</span>
        </div>
      </div>

      {cart.highValueApprovalRequired && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>Order exceeds ₹2,000. Explicit renewed approval will be required before placing.</span>
        </div>
      )}

      <button
        onClick={onPreviewOrder}
        disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-50"
      >
        Preview & Confirm Order
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}
