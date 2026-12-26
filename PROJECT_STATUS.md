# Project Status — Twiggy Genie

**Last Updated:** 2026-12-26

## Implemented Features

- **Monorepo Structure:** `apps/api`, `apps/mcp-server`, `apps/web`, `packages/shared`, `packages/database`, `datasets/` (original preserved untouched), `dataset/`, `evals/`, `scripts/`, `docs/`.
- **Dataset Loader & Repeatable Seed Script (`packages/database`):**
  - Imports all **120 restaurants** (`R001`–`R120`), **3,000 dishes** (`D0001`–`D3000`), and **40 intents**.
  - Inserts in bounded batches with `createMany(skipDuplicates: true)`, per-batch progress/error context, and final count verification; retries skip committed IDs without updating them.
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
| `npm run build` | **Passed** for shared, database, MCP server, API, and Next.js web packages |
| `npm test` | **21/21 passed**: dataset integrity, seed-batch retry, prompt-injection stripping, integer paise, dietary/allergen guardrails, ETA, auth, eval-token freshness, user isolation, confirmation invalidation/replay/cross-user/expiry/price-change/concurrency, high-value approval, all 8 MCP tools, and multi-turn Genie |
| Neon Prisma connection and API health | **Passed**; API runtime reported `mode: postgresql`, `ENABLE_IN_MEMORY_FALLBACK=false` |
| Neon database verification | **120/120 restaurants**, **3,000/3,000 dishes**, exact source ID sets and fields, 120 distinct dish restaurant IDs, **0 orphaned dishes**, **0 restaurants without dishes**, **0 duplicate IDs** |
| `npm run db:seed` repair | **Passed**; inserted the missing 1,300 dishes, inserted/replaced no existing restaurants or dishes, and verified final counts |
| Live `scripts/verify-e2e.ts` against Neon-backed API `/mcp` | **Passed**; eval token bearer authentication and fresh-user isolation, all 8 MCP tools called, order placed, replay blocked, order tracked and cancelled |
| Evaluation runner | **Not rerun in this session**; the existing report records 39/40 local-planner intents. See [`evals/reports/latest-report.json`](evals/reports/latest-report.json) and [`evals/reports/latest-report.md`](evals/reports/latest-report.md). |

### Repair Investigation

- The earlier database held exactly the first 17 complete 100-dish batches. All existing restaurant and dish fields matched the source; dishes `D1701`–`D3000` were absent. The old seed committed each batch independently and logged only final completion, so an interrupted run could leave this partial state. Historical process logs were unavailable, so the exact external cause of the earlier stop cannot be determined.
- Neon reported no PostgreSQL statement timeout. The repaired seed uses bounded atomic `createMany(skipDuplicates: true)` batches, reports each committed batch and its ID range, identifies failed batches without logging connection credentials, and checks final counts.
- The first live order E2E exposed Prisma's default 5-second interactive transaction timeout on the Neon pooled connection (5.43 seconds elapsed). The order transaction now keeps Serializable isolation with a 10-second connection wait and 15-second transaction timeout; the subsequent live E2E passed, including replay rejection.

## Not Tested / Remaining

- **Live OpenAI tool-calling:** The API started in `deterministic-local-planner` mode; no live OpenAI request was made.
- **Schema push/migrations:** Not run; the existing Neon schema was already queryable and no schema change was needed.
- **Render / Vercel deployment:** Configuration is present (`render.yaml`, `vercel.json`), but external deployment was not performed.
- **GitHub:** The project is pushed to [`balajitamilselvan28/twiggy-genie`](https://github.com/balajitamilselvan28/twiggy-genie), branch `main`.

## Known Issues / Observations

- **Eval Intent #5 (`"order 10 paneer biryanis for the office"`, Pune, veg):** The supplied dataset contains **zero** restaurants in Pune serving any veg biryani (Paneer Biryani only exists at `Biryani` cuisine restaurants in other cities such as Hyderabad). Rather than silently ordering from another city or substituting an unrequested item, Genie truthfully refuses/reports no Paneer Biryani in Pune.
- **Source dataset lacks ingredient lists:** All 3,000 dataset dishes have explicit `allergens` arrays (`allergensKnown: true`) and boolean `jain_friendly`, but no granular ingredient arrays (`ingredientsKnown: false`). Jain orders therefore pass only when `jain_friendly: true` with no prohibited keywords in the dish name, and emit a transparency notice.
- **Single-restaurant cart policy:** Carts hold items from one restaurant at a time (adding from another requires `replaceCart: true` or clearing the cart).

## Exact Commands to Run

```bash
# 1. Install dependencies (already installed)
npm install

# 2. Configure DATABASE_URL in ignored .env.local and set ENABLE_IN_MEMORY_FALLBACK=false
npm run db:generate
npm run db:seed
```

For a new database only, review the schema and run `npm run db:push` before seeding. Do not push the schema to an existing database unless an intentional schema change has been reviewed.

```bash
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
