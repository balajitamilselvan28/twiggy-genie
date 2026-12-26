'use client';

import React, { useState } from 'react';
import { Wrench, CheckCircle2, XCircle, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import type { ToolTrace } from '@/lib/api';

export function ToolTracePanel({ traces }: { traces: ToolTrace[] }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  if (traces.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/50 p-8 text-center">
        <Wrench className="mb-2 h-8 w-8 text-stone-300" />
        <p className="text-sm font-medium text-stone-600">No MCP tool calls yet</p>
        <p className="mt-1 text-xs text-stone-400">
          Every real tool call made by Genie over the MCP SDK appears here with latency and payloads.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {traces.map((t) => {
        const isOpen = !!expanded[t.id];
        return (
          <div key={t.id} className="overflow-hidden rounded-lg border border-stone-200 bg-white text-xs">
            <button
              onClick={() => setExpanded((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-stone-50"
            >
              <div className="flex min-w-0 items-center gap-2">
                {t.status === 'started' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-orange-500" />}
                {t.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                {t.status === 'error' && <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />}
                <span className="truncate font-mono font-semibold text-stone-900">{t.toolName}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-stone-500">
                {t.durationMs !== undefined && <span>{t.durationMs}ms</span>}
                {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </div>
            </button>

            {isOpen && (
              <div className="space-y-2 border-t border-stone-100 bg-stone-50 p-2.5 font-mono text-[10px]">
                <div>
                  <div className="mb-0.5 font-sans font-semibold text-stone-500">Arguments</div>
                  <pre className="max-h-28 overflow-auto rounded bg-white p-2 text-stone-700">
                    {JSON.stringify(t.args, null, 2)}
                  </pre>
                </div>
                {t.error && (
                  <div className="rounded bg-red-50 p-2 font-sans text-red-700">{t.error}</div>
                )}
                {t.result !== undefined && (
                  <div>
                    <div className="mb-0.5 font-sans font-semibold text-stone-500">Response</div>
                    <pre className="max-h-40 overflow-auto rounded bg-white p-2 text-stone-700">
                      {JSON.stringify(t.result, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
