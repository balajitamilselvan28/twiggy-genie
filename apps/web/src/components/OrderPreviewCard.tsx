'use client';

import React from 'react';
import { ShieldCheck, AlertTriangle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { formatINR, type OrderPreview } from '@/lib/api';

interface OrderPreviewCardProps {
  preview: OrderPreview;
  busy?: boolean;
  onConfirm: (confirmationId: string, action: 'standard' | 'high_value' | 'place') => void;
  onCancel: () => void;
}

export function OrderPreviewCard({ preview, busy, onConfirm, onCancel }: OrderPreviewCardProps) {
  const needsHighValueApproval =
    preview.requiresHighValueApproval && preview.status === 'APPROVED';
  const needsStandardApproval = preview.status === 'PENDING';
  const action = needsStandardApproval
    ? 'standard'
    : needsHighValueApproval
      ? 'high_value'
      : 'place';
  const buttonLabel =
    action === 'standard'
      ? preview.requiresHighValueApproval
        ? 'Approve preview'
        : `Approve & place order for ${formatINR(preview.cart.totalPaise)}`
      : action === 'high_value'
        ? `Renewed approval: place for ${formatINR(preview.cart.totalPaise)}`
        : `Place approved order for ${formatINR(preview.cart.totalPaise)}`;

  return (
    <div className="rounded-xl border-2 border-orange-200 bg-orange-50/40 p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-orange-700">
          <ShieldCheck className="h-4 w-4" /> Two-Step Order Preview
        </div>
        <span className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-stone-600">
          <Clock className="h-3 w-3" /> Expires {new Date(preview.expiresAt).toLocaleTimeString()}
        </span>
      </div>

      <div className="mt-3 space-y-1 text-xs text-stone-700">
        <div>
          <span className="font-semibold">Confirmation ID:</span>{' '}
          <code className="rounded bg-white px-1.5 py-0.5 text-[11px] text-stone-800">{preview.confirmationId}</code>
        </div>
        <div>
          <span className="font-semibold">Deliver to:</span> {preview.deliveryAddress} ({preview.city})
        </div>
        <div>
          <span className="font-semibold">Safety verified:</span> {preview.dietChecked}
          {preview.allergensChecked.length > 0 ? ` · free of ${preview.allergensChecked.join(', ')}` : ''}
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-stone-200 bg-white p-2.5">
        <div className="mb-1 text-xs font-semibold text-stone-800">
          {preview.cart.restaurantName ?? 'Restaurant'} · {preview.cart.itemCount} items
        </div>
        <div className="space-y-1">
          {preview.cart.items.map((item) => (
            <div key={item.dishId} className="flex justify-between gap-3 text-xs text-stone-700">
              <span>{item.quantity}× {item.dishName}</span>
              <span className="shrink-0">{formatINR(item.lineTotalPaise)}</span>
            </div>
          ))}
        </div>
      </div>

      {preview.warnings.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {preview.warnings.map((w, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 rounded-lg border border-stone-200 bg-white p-2.5 text-xs">
        <div className="flex justify-between font-bold text-stone-900">
          <span>Authoritative Total</span>
          <span className="text-sm text-orange-700">{formatINR(preview.cart.totalPaise)}</span>
        </div>
        <div className="mt-1 text-[11px] text-stone-500">
          Subtotal {formatINR(preview.cart.subtotalPaise)} + Delivery {formatINR(preview.cart.deliveryFeePaise)} + GST {formatINR(preview.cart.taxPaise)}
        </div>
      </div>

      {preview.requiresHighValueApproval && (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-100/70 p-2.5 text-xs font-medium text-amber-950">
          {preview.status === 'PENDING'
            ? `This order is ${formatINR(preview.cart.totalPaise)}, above ₹${preview.highValueThresholdRupees.toLocaleString('en-IN')}. Approve the preview first; a separate renewed approval will then be required.`
            : preview.status === 'APPROVED'
              ? `Renewed approval is required for this exact final amount: ${formatINR(preview.cart.totalPaise)}.`
              : `This high-value amount was approved: ${formatINR(preview.cart.totalPaise)}.`}
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button
          onClick={() => onConfirm(preview.confirmationId, action)}
          disabled={busy || preview.status === 'CONSUMED' || preview.status === 'EXPIRED' || preview.status === 'INVALIDATED'}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          {buttonLabel}
        </button>
        <button
          onClick={onCancel}
          disabled={busy}
          className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-50"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
