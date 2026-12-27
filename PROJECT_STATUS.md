# Project Status — Twiggy Genie

**Last Updated:** 2026-12-27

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
  - Exact required `POST /api/eval/token` creating a fresh isolated user/profile per call (`isEvalUser: true`) and returning `{ "token": "..." }` with a bounded `EVAL_TOKEN_EXPIRES_IN` TTL (default `2h`), control-character input rejection, per-IP rate limiting, and structured audit logging.
  - Never trusts client-provided `userId`.
- **Twiggy Commerce API (`apps/api`):**
  - Restaurant search, details, menu retrieval with diet, cuisine, price, rating, city, ETA, and open-only filters.
  - Deterministic Haversine ETA model (`ETA = prep_minutes + travel_time`) and integer-paise pricing (`subtotal + deliveryFee + 5% GST`).
  - User-specific cart (add, update quantity, remove, clear) with closed-restaurant, availability, diet, allergen, and unknown-metadata enforcement.
  - Server-enforced human order approval: `preview_order` binds the authenticated user, exact SHA-256 cart snapshot, final paise amount, and expiry; a separate authenticated API action records standard approval, with distinct renewed approval above ₹2,000. Placement atomically consumes approval and rechecks cart, amount, expiry, prices, guardrails, ownership, replay, and concurrency. Gemini/MCP tool arguments cannot approve.
  - Deterministic timestamp-based order lifecycle (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) + eligible cancellation (`PLACED` / `ACCEPTED`).
- **Genuine Streamable HTTP MCP Server (`apps/mcp-server` & mounted at `/mcp` on `apps/api`):**
  - Built with official `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`).
  - Bearer JWT required on every request; `mcp-session-id` strictly bound to authenticated `userId`.
  - All 8 required tools implemented with Zod input schemas and structured output:
    `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
  - MCP Inspector config provided at [`evals/mcp-inspector.json`](evals/mcp-inspector.json).
- **Genie AI Agent & SSE Streaming (`apps/api/src/services/genie`):**
  - Explicit conversation state machine (`IDLE`, `CLARIFYING`, `DISCOVERING`, `RECOMMENDING`, `CART_BUILDING`, `AWAITING_CONFIRMATION`, `AWAITING_HIGH_VALUE_APPROVAL`, `ORDER_PLACED`, `REFUSED`).
  - Native Gemini function calling via the official `@google/genai` SDK and stable `gemini-3.6-flash` model, with all eight calls routed through the authenticated Streamable HTTP MCP client.
  - Gemini is the default provider and requires `GEMINI_API_KEY`; provider failures are returned clearly and never trigger local-planner fallback.
  - Deterministic local planner remains available only when explicitly selected with `GENIE_PROVIDER=local-planner`; it invokes the **exact same genuine MCP SDK tools**.
  - True SSE streaming events: `state`, `token`, `tool_started`, `tool_completed`, `tool_error`, `cart_updated`, `preview_created`, `order_updated`, `recommendations`, `done`, `error`.
- **Next.js Genie Frontend (`apps/web`):**
  - Responsive desktop/mobile UI with streaming chat, quick prompts, live state pill, restaurant & menu browser, live cart panel, explicit approval preview showing restaurant/items/final total, separate renewed high-value approval action, real MCP tool-call trace inspector, auth pages (with instant demo profile button), profile editor, and auto-refreshing order tracking/history.
- **Deployment & Docs:**
  - `render.yaml`, `vercel.json`, `.env.example`, `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `MCP_TOOLS.md`, `docs/DEPLOYMENT.md`.
- **Local Production-Security Hardening:**
  - API and standalone MCP enforce exact `CORS_ORIGINS`; production requires explicit HTTPS origins and rejects wildcard configuration. Origin-less non-browser clients are allowed without CORS permission.
  - Configurable public rate limits cover signup/login and evaluation-token creation; authenticated commerce routes are not included. Production trusts one proxy hop for Render client-IP resolution.
  - Stateful MCP sessions are user-bound, idle-expiring, periodically cleaned up, and closed on disconnect/expiry. Expired IDs return `404`; cross-user access returns `403`.
  - Order cancellation uses a conditional state transition for only `PLACED`/`ACCEPTED` orders, with status-history insertion in the same PostgreSQL transaction; concurrent cancellation is single-winner.
  - The Genie workspace is keyed by account identity, resets account-dependent UI state on logout/account change, aborts active chat streams, and ignores stale auth completions.
  - Evaluation now requires an in-memory, non-production API, checks the expected provider, preserves partial outcomes and sanitized quota details, and writes unique run reports without replacing historical reports. Local planner evaluation requires explicit selection.

## Verified Features (Actually Executed & Passed)

| Check | Result |
|---|---|
| `prisma generate` | **Passed** (`@prisma/client` v6.19.3 generated cleanly) |
| `npm run build` | **Passed** for `@twiggy/shared`, `@twiggy/database`, `@twiggy/mcp-server`, `@twiggy/api`, and `@twiggy/web` (all 6 Next.js routes) |
| `npm test` (host execution) | **50/50 passed** across 9 test files (`vitest@5.1.2`, `zod@4.6.7`, `jsdom@29.1.1`); includes order approval/cancellation, all 8 MCP tools, sessions/CORS/rate limits, `/api/eval/token` hardening, account reset, Gemini mocked retry cases, and evaluation safeguards |
| Workspace TypeScript checks | **Passed** (`npm run typecheck` across all 5 workspaces) |
| `git diff --check` | **Passed**; Git emitted only existing LF-to-CRLF working-copy notices |
| Local E2E smoke test (`scripts/verify-e2e.ts`) | **Passed** against an isolated in-memory API (`:4011`) with explicitly selected `local-planner`; verified fresh-user isolation, all 8 MCP tools, authenticated approval, placement, replay rejection, tracking, and cancellation |
| Neon data & migration status (read-only) | **Connected to PostgreSQL (`neondb`)**; `prisma migrate status` reported 2 migrations (`0_init`, `20261226170000_secure_human_order_approval`) and **Database schema is up to date!**; verified **120 restaurants**, **3,000 dishes**, **0 orphan dishes**. No seed or schema writes were run. |
| Production store selection | `createDataStore` uses Prisma unless `ENABLE_IN_MEMORY_FALLBACK=true`; Render config sets it to `false`. No Render service was deployed or queried. |
| Prior `npm run db:seed` repair | **Passed previously**; inserted the missing 1,300 dishes, inserted/replaced no existing restaurants or dishes, and verified final counts; not rerun |
| Previous `scripts/verify-e2e.ts` against Neon-backed API `/mcp` | **Previously passed**; not repeated during this hardening task because Neon access was prohibited |
| Gemini live evaluation | **Not run during this hardening task**. Previous attempts were blocked by provider quota/network errors; this task made no live Gemini calls |
| Existing evaluation report | Historical local-planner run: 39/40 intents. See [`evals/reports/latest-report.json`](evals/reports/latest-report.json) and [`evals/reports/latest-report.md`](evals/reports/latest-report.md). The current runner defaults to Gemini and verifies the reported provider |

### Repair Investigation

- The earlier database held exactly the first 17 complete 100-dish batches. All existing restaurant and dish fields matched the source; dishes `D1701`–`D3000` were absent. The old seed committed each batch independently and logged only final completion, so an interrupted run could leave this partial state. Historical process logs were unavailable, so the exact external cause of the earlier stop cannot be determined.
- Neon reported no PostgreSQL statement timeout. The repaired seed uses bounded atomic `createMany(skipDuplicates: true)` batches, reports each committed batch and its ID range, identifies failed batches without logging connection credentials, and checks final counts.
- The first live order E2E exposed Prisma's default 5-second interactive transaction timeout on the Neon pooled connection (5.43 seconds elapsed). The order transaction now keeps Serializable isolation with a 10-second connection wait and 15-second transaction timeout; the subsequent live E2E passed, including replay rejection.

## Not Tested / Remaining

- **Gemini chat and evaluation:** Previous direct generation/function-call probes passed, but full API turns encountered provider quota/network errors. No live calls were made during this Prompt 2. The evaluation runner now supports a safe 3-intent-first workflow and retains partial results; the real 3-intent and 40-intent Gemini evaluations still need to be run when quota is available.
- **Database changes during approval work:** No seed or catalog-data writes were made. After explicit authorization, the existing live schema was baselined through Prisma metadata only (baseline SQL was not executed), followed by the reviewed order-approval migration. Post-migration checks confirmed the restaurant/dish counts, source fields, and relationships are unchanged.
- **Render / Vercel deployment:** **Not deployed.** `render.yaml` configures one API service (`twiggy-genie-api`) on `main` with mounted `/mcp`, one instance, and repo root. Local changes (security hardening, Gemini provider, Prisma migrations, and dependency upgrades) are currently uncommitted ahead of `origin/main` (`44bc4e6`), and no Render CLI or API token is present in this environment to query or trigger Render directly.
- **Horizontal scaling:** Rate-limit counters and MCP sessions are process-local. Shared storage or sticky routing is needed before scaling the relevant services across multiple instances.
- **Dependency audit:** Reduced from **15 findings (3 critical, 8 high, 4 moderate)** to **6 findings (0 critical, 5 high, 1 moderate)** via targeted upgrades (`vitest@^5.1.2`, `jsdom@^29.1.1`, `zod@^4.6.7`). Remaining 6 findings are in `prisma` CLI (`6.19.3` via `@prisma/config` -> `deepmerge-ts`, `effect`; build/CLI-only; upgrading requires Prisma 6 -> 8 major migration) and `next` (`15.5.31` via bundled `postcss`; build-time CSS processing; upgrading requires Next 15 -> 16 major migration). Runtime `@prisma/client` has 0 advisories.
- **Test runner environment note (Issue 3 root cause):** Running `vitest` inside the Windows terminal sandbox fails 24 loopback HTTP tests with `connect EACCES 127.0.0.1:<port>` because the sandbox blocks local socket `connect()` calls. Running in standard host mode passes all **50/50** tests cleanly.
- **Evaluation-token endpoint:** `POST /api/eval/token` remains intentionally public to preserve external evaluation compatibility, hardened with control-character validation, `isEvalUser: true` isolation, bounded `EVAL_TOKEN_EXPIRES_IN` (`2h`), per-IP rate limiting (`EVAL_TOKEN_RATE_LIMIT_MAX=60`), and structured audit logging.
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

# 7. Run tests and build
npm test
npm run build
```

For the 40-intent live Gemini evaluation, follow the in-memory PowerShell setup in [`README.md`](README.md); do not point the eval runner at Neon or production.
