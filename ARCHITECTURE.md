# Architecture — Twiggy Genie

## Overview

```mermaid
flowchart LR
  Web["Next.js Web App (apps/web)"] -->|"REST + SSE"| API["Twiggy Commerce API (apps/api)"]
  ExtMCP["External AI / MCP Inspector"] -->|"Streamable HTTP /mcp + Bearer JWT"| MCP["Twiggy MCP Server (apps/mcp-server)"]
  ExtMCP -->|"Streamable HTTP /mcp + Bearer JWT"| API
  MCP -->|"HTTP + Forwarded Bearer JWT"| API
  API -->|"Official MCP SDK Client (InMemoryTransport)"| GenieMCP["Twiggy McpServer (8 tools)"]
  GenieMCP --> Services["Domain Services (Auth, Catalog, Cart, Order)"]
  API --> Services
  Services --> DB[("PostgreSQL (Prisma ORM)")]
```

## Key Design Decisions

### 1. Monorepo Modularity
- **`packages/shared`**: Single source of truth for Zod validation schemas, DTO types, integer-paise money arithmetic, deterministic Haversine ETA, dietary/allergen normalization & guardrail evaluation, prompt-injection sanitization, order lifecycle state machine, and structured redacted JSON logging.
- **`packages/database`**: Real PostgreSQL Prisma schema (`users`, `user_profiles`, `restaurants`, `dishes`, `carts`, `cart_items`, `orders`, `order_items`, `order_confirmations`, `order_status_history`), robust dataset loader, and idempotent bounded-batch seed script using `createMany(skipDuplicates: true)`. Each batch commits atomically; reruns skip committed IDs, report progress, and verify final counts.
- **`apps/mcp-server`**: Standalone Streamable HTTP server using `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`). Also exports `createMcpRouter(gateway)` so `apps/api` mounts `/mcp` directly for single-service Render deployments.
- **`apps/api`**: Express API hosting auth, `/api/eval/token`, catalog, cart, order confirmation & lifecycle, SSE Genie agent, and mounted `/mcp`.
- **`apps/web`**: Next.js 15 App Router frontend with live SSE streaming, real tool-call traces, cart panel, explicit confirmation preview, profile preferences, and order tracking.

### 2. Monetary Integrity (Integer Paise)
All prices and calculated totals are stored and computed strictly as safe integers in **paise** (`pricePaise = price * 100`).
- **Delivery fee**: `min(₹25 + ₹5 × ceil(distanceKm), ₹75)` (`0` for empty cart).
- **GST (5%)**: `floor((subtotalPaise × 500 + 5000) / 10000)`.
- **Total**: `subtotalPaise + deliveryFeePaise + taxPaise`.
- Floating-point math is never used for monetary values.

### 3. Deterministic Delivery ETA
```
distanceKm    = haversineKm(restaurant.{lat,lng}, user.{lat,lng} ?? cityCenter)
travelMinutes = max(5, ceil((min(distanceKm, 25) / 22 km/h) × 60) + 3 min handoff)
etaMinutes    = dish.prepMinutes + travelMinutes
```

### 4. Dataset Handling & Edge Cases
- Preserves original `datasets/` untouched with exact IDs (`R001`–`R120`, `D0001`–`D3000`).
- Does **not** enforce uniqueness on `(restaurant_id, name)` because the supplied dataset legitimately contains 882 repeated dish names across 25-dish restaurant menus (2,118 unique pairs out of 3,000 dishes).
- Supports `spice_level` `0`–`5` (dataset contains `0` even though original README mentioned `1`–`5`).
- Maps dataset `veg_type: "egg"` cleanly to user diet `"eggetarian"`.
- Normalizes plural/alias allergen names (e.g., `"peanuts"` → `"peanut"`, `"prawns"` → `"shellfish"`).
- Tracks `allergensKnown` and `ingredientsKnown` booleans so missing allergen metadata is never treated as proof of safety.
- Neon verification matched all **120 restaurants** and **3,000 dishes** to the source IDs and dataset fields, with no duplicate IDs or orphaned dishes.

### 5. Order Lifecycle (Zero Background Worker Required)
States: `PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` (or `CANCELLED` while in `PLACED`/`ACCEPTED`).
Elapsed time since `order.placedAt` divided by `ORDER_STAGE_SECONDS` deterministically computes any missing transitions and persists them into `order_status_history` whenever an order is read or cancelled.

### 6. Genie Conversation State Machine
Explicit states: `IDLE`, `CLARIFYING`, `DISCOVERING`, `RECOMMENDING`, `CART_BUILDING`, `AWAITING_CONFIRMATION`, `AWAITING_HIGH_VALUE_APPROVAL`, `ORDER_PLACED`, `REFUSED`.
Any cart mutation immediately invalidates the active `pendingPreview` and returns state to `CART_BUILDING`, ensuring stale approvals cannot authorize modified carts.
