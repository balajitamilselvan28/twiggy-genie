# Project Status — Twiggy Genie

**Last Updated:** 2026-12-26

## Implemented Features

- **Monorepo Structure:** `apps/api`, `apps/mcp-server`, `apps/web`, `packages/shared`, `packages/database`, `datasets/` (original preserved untouched), `dataset/`, `evals/`, `scripts/`, `docs/`.
- **Dataset Loader & Repeatable Seed Script (`packages/database`):**
  - Imports all **120 restaurants** (`R001`–`R120`), **3,000 dishes** (`D0001`–`D3000`), and **40 intents**.
  - Handles duplicate `(restaurant_id, name)` dish names (882 repeats across 25-dish menus), `spice_level` 0–5, plural allergen aliases (`peanuts` → `peanut`), unknown allergen/ingredient flags, and integer paise conversion.
  - Detects and sanitizes all **8 prompt-injection descriptions** (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- **Database Schema (`packages/database/prisma/schema.prisma`):**
  - PostgreSQL Prisma schema with all 10 tables: `users`, `user_profiles`, `restaurants`, `dishes`, `carts`, `cart_items`, `orders`, `order_items`, `order_confirmations`, `order_status_history`.
  - Proper foreign keys, indexes, unique constraints, timestamps, and integer-paise monetary columns.
  - Prisma Client generated (`v6.19.3`).
- **Authentication & Evaluation Token (`apps/api`):**
  - Signup, login (`bcryptjs`), JWT verification, user profile CRUD (`address`, `city`, `lat`, `lng`, `diet`, `allergens`, `defaultBudgetPaise`).
  - Exact required `POST /api/eval/token` creating a fresh isolated user/profile per call and returning `{ "token": "..." }`.
  - Never trusts client-provided `userId`.
- **Twiggy Commerce API (`apps/api`):**
  - Restaurant search, details, menu retrieval with diet, cuisine, price, rating, city, ETA, and open-only filters.
  - Deterministic Haversine ETA model (`ETA = prep_minutes + travel_time`) and integer-paise pricing (`subtotal + deliveryFee + 5% GST`).
  - User-specific cart (add, update quantity, remove, clear) with closed-restaurant, availability, diet, allergen, and unknown-metadata enforcement.
  - Cryptographic two-step order confirmation (`preview_order` → `place_order`): SHA-256 snapshot hash, `timingSafeEqual`, atomic single-use claim, replay/cross-user/expiry/price-change/concurrency protection, cart-change invalidation, renewed explicit approval above ₹2,000.
  - Deterministic timestamp-based order lifecycle (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) + eligible cancellation (`PLACED` / `ACCEPTED`).
- **Genuine Streamable HTTP MCP Server (`apps/mcp-server` & mounted at `/mcp` on `apps/api`):**
  - Built with official `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`).
  - Bearer JWT required on every request; `mcp-session-id` strictly bound to authenticated `userId`.
  - All 8 required tools implemented with Zod input schemas and structured output:
    `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
  - MCP Inspector config provided at [`evals/mcp-inspector.json`](evals/mcp-inspector.json).
- **Genie AI Agent & SSE Streaming (`apps/api/src/services/genie`):**
  - Explicit conversation state machine (`IDLE`, `CLARIFYING`, `DISCOVERING`, `RECOMMENDING`, `CART_BUILDING`, `AWAITING_CONFIRMATION`, `AWAITING_HIGH_VALUE_APPROVAL`, `ORDER_PLACED`, `REFUSED`).
  - Native OpenAI tool calling (`openai` SDK, configurable `OPENAI_MODEL`) wrapped with `<untrusted_data>` delimiters.
  - Clearly labeled deterministic local planner fallback when `OPENAI_API_KEY` is absent — invokes the **exact same genuine MCP SDK tools**.
  - True SSE streaming events: `state`, `token`, `tool_started`, `tool_completed`, `tool_error`, `cart_updated`, `preview_created`, `order_updated`, `recommendations`, `done`, `error`.
- **Next.js Genie Frontend (`apps/web`):**
  - Responsive desktop/mobile UI with streaming chat, quick prompts, live state pill, restaurant & menu browser, live cart panel, two-step confirmation preview card (with high-value > ₹2,000 checkbox), real MCP tool-call trace inspector, auth pages (with instant demo profile button), profile editor, and auto-refreshing order tracking/history.
- **Deployment & Docs:**
  - `render.yaml`, `vercel.json`, `.env.example`, `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `MCP_TOOLS.md`, `docs/DEPLOYMENT.md`.

## Verified Features (Actually Executed & Passed)

| Check | Result |
|---|---|
| `prisma generate` | **Passed** (`@prisma/client` v6.19.3 generated cleanly) |
| TypeScript build (`@twiggy/shared`, `@twiggy/database`, `@twiggy/mcp-server`, `@twiggy/api`) | **Passed** (0 errors) |
| Next.js 15 production build (`@twiggy/web`) | **Passed** (all 6 routes built & statically optimized) |
| Vitest + Supertest suite (`npx vitest run`) | **19/19 passed** (`3.84s`): dataset integrity, prompt-injection stripping, integer paise, diet/allergen/unknown-metadata guardrails, ETA, auth, `/api/eval/token`, user isolation, closed restaurants, confirmation invalidation/replay/cross-user/expiry/price-change/concurrency, > ₹2,000 approval, MCP 401/discovery/full 8-tool flow, multi-turn Genie agent |
| Live E2E smoke script (`scripts/verify-e2e.ts`) against standalone `apps/mcp-server` (`:4100/mcp`) + `apps/api` (`:4000`) | **Passed** (all 8 MCP tools discovered & exercised, replay blocked) |
| 40-intent evaluation runner (`evals/run-evals.ts`, `local-planner` mode) | **39/40 passed (97.5%)**, avg tools: `1.65`, avg latency: `32 ms` — reports saved to [`evals/reports/latest-report.json`](evals/reports/latest-report.json) and [`evals/reports/latest-report.md`](evals/reports/latest-report.md) |

## Unverified Features (Environment Limitations)

- **Live PostgreSQL (`DATABASE_URL`) migration, seed, and Serializable transaction test:** No PostgreSQL server or Docker daemon is running in this environment. `PrismaDataStore` and `seed.ts` compiled cleanly and Prisma Client generated, and the full test suite ran against the explicit opt-in `InMemoryDataStore` fallback (loaded from real `datasets/*.json`). Run `npm run db:push && npm run db:seed` against Neon or local PostgreSQL before production deployment.
- **Live OpenAI API tool-calling run:** `OPENAI_API_KEY` is not set in this environment, so live evals ran using the deterministic `local-planner` fallback executing the exact same genuine MCP SDK tools.
- **External Cloud Deployments (Neon / Render / Vercel):** Configs are prepared (`render.yaml`, `vercel.json`), not yet deployed.

## Known Issues / Observations

- **Eval Intent #5 (`"order 10 paneer biryanis for the office"`, Pune, veg):** The supplied dataset contains **zero** restaurants in Pune serving any veg biryani (Paneer Biryani only exists at `Biryani` cuisine restaurants in other cities such as Hyderabad). Rather than silently ordering from another city or substituting an unrequested item, Genie truthfully refuses/reports no Paneer Biryani in Pune.
- **Source dataset lacks ingredient lists:** All 3,000 dataset dishes have explicit `allergens` arrays (`allergensKnown: true`) and boolean `jain_friendly`, but no granular ingredient arrays (`ingredientsKnown: false`). Jain orders therefore pass only when `jain_friendly: true` with no prohibited keywords in the dish name, and emit a transparency notice.
- **Single-restaurant cart policy:** Carts hold items from one restaurant at a time (adding from another requires `replaceCart: true` or clearing the cart).

## Exact Commands to Run

```bash
# 1. Install dependencies (already installed)
npm install

# 2. Generate Prisma Client & push/seed PostgreSQL (requires DATABASE_URL)
npm run db:generate
npm run db:push
npm run db:seed

# 3. Build everything
npm run build

# 4. Run Commerce API (+ mounted /mcp) — add ENABLE_IN_MEMORY_FALLBACK=true only if no Postgres
npm run start:api

# 5. Run standalone Streamable HTTP MCP server on :4100/mcp
npm run start:mcp

# 6. Run Next.js frontend on :3000
npm run start:web

# 7. Run tests, E2E smoke check, and 40-intent evals
npm test
npm run verify:e2e
npm run evals
```
