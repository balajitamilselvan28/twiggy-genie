# Twiggy Genie — Order Food from Any AI Assistant, Over MCP

A full-stack food-ordering platform combining:

1. **Twiggy Commerce API** (`apps/api`): Express + TypeScript + PostgreSQL (Prisma ORM) REST API with JWT authentication, strict dietary/allergen guardrails, deterministic ETA & pricing in integer paise, server-recorded explicit user approval (including separate renewed approval above ₹2,000), and timestamp-based order lifecycle tracking.
2. **Twiggy MCP Server** (`apps/mcp-server` & mounted at `/mcp` on `apps/api`): Genuine remote **Streamable HTTP** MCP server built with the official `@modelcontextprotocol/sdk`, authenticated via `Authorization: Bearer <token>`, exposing all 8 typed tools.
3. **Genie AI Web Application** (`apps/web`): Next.js 15 + React + Tailwind CSS frontend with SSE-streamed Genie chat, real MCP tool-call traces, live cart, explicit order confirmation preview (including renewed approval above ₹2,000), profile preferences, and order tracking.

**GitHub:** [balajitamilselvan28/twiggy-genie](https://github.com/balajitamilselvan28/twiggy-genie)

## Monorepo Layout

```
apps/web            Next.js Genie frontend
apps/api            Express Commerce API, Auth, Genie Agent (SSE), mounted /mcp
apps/mcp-server     Standalone Streamable HTTP MCP server (/mcp)
packages/shared     Zod schemas, integer-paise money, Haversine ETA, guardrails, prompt sanitizer
packages/database   PostgreSQL Prisma schema, dataset loader, repeatable seed script
datasets/           Original unmodified dataset (120 restaurants, 3,000 dishes, 40 intents)
dataset/            Pointer README referencing ../datasets
evals/              40-intent end-to-end evaluation runner + MCP Inspector config
scripts/            E2E verification smoke script
docs/               Deployment guide
```

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env.local` at the repository root and fill in your values. `.env.local` is ignored by Git; never commit database URLs, passwords, API keys, or Neon credentials.

- `DATABASE_URL`: PostgreSQL connection string (Neon / local Postgres / Render Postgres).
- `JWT_SECRET`: Strong random secret (min 32 characters).
- `EVAL_TOKEN_EXPIRES_IN`: Bounded lifetime for ephemeral evaluation tokens issued by `POST /api/eval/token` (defaults to `2h`).
- `GEMINI_API_KEY`: Required by the default `GENIE_PROVIDER=gemini` provider. The key is read from the environment and must never be committed or logged.
- `GEMINI_MODEL`: Defaults to `gemini-3.6-flash`, verified as available and supporting function calling. Override only with a model available to your Google AI Studio key.
- `MCP_SERVER_URL`: Authenticated Streamable HTTP MCP endpoint used by Gemini; defaults to the API's mounted `/mcp`.
- `CORS_ORIGINS`: Comma-separated exact browser origins. Production requires explicit HTTPS origins; wildcards and origin paths are rejected.
- `AUTH_RATE_LIMIT_WINDOW_MS`, `AUTH_RATE_LIMIT_MAX`, `EVAL_TOKEN_RATE_LIMIT_MAX`: Configure public authentication and evaluation-token limits.
- `MCP_SESSION_TTL_MS`: Idle lifetime for stateful MCP sessions; defaults to 30 minutes.
- Gemini retries only transient 503, rate-limit, and network failures (at most two retries with bounded exponential backoff and jitter). Quota exhaustion, invalid requests, and malformed function-call responses are not retried; sanitized diagnostics include the request stage and provider status/code.
- `GENIE_PROVIDER=local-planner`: Explicitly selects the deterministic local planner for offline/test fallback. Gemini errors never switch providers.
- `ENABLE_IN_MEMORY_FALLBACK=false`: Required for PostgreSQL-backed API verification and production.

### 3. Database Setup & Seed (PostgreSQL)

```bash
npm run db:generate
npm run db:seed
```

For a **new** database only, review the Prisma schema and run `npm run db:push` before seeding. Do not push the schema to an existing database unless a schema change is intended and reviewed.

The repeatable seed script inserts all **120 restaurants** (`R001`–`R120`) and **3,000 dishes** (`D0001`–`D3000`) in bounded batches. It uses `createMany(skipDuplicates: true)`, so reruns safely skip IDs already committed instead of replacing existing records; each committed batch is logged, and final table counts are checked. It preserves source fields, converts rupee prices to integer paise, normalizes allergens, and flags/sanitizes prompt-injection text in restaurant descriptions.

The configured Neon PostgreSQL database was directly verified with **120 restaurants and 3,000 dishes**, exact source ID sets and fields, **0 duplicate IDs**, **0 orphaned dishes**, and all 120 restaurants represented in the source menu data. The API health check reported `mode: postgresql`.

> **Local demo without PostgreSQL:** Set `ENABLE_IN_MEMORY_FALLBACK="true"` in your environment to boot using the real `datasets/*.json` records in memory. Production deployments must keep this `false` and use PostgreSQL.

### 4. Run Applications

```bash
# Terminal 1: Commerce API (+ mounted /mcp) on :4000
npm run dev:api

# Terminal 2: Standalone Streamable HTTP MCP server on :4100/mcp
npm run dev:mcp

# Terminal 3: Next.js Genie web app on :3000
npm run dev:web
```

### 5. Evaluation Token Endpoint

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Chennai","budget":500}'
```

Returns `{ "token": "<jwt>" }` usable against **both** the Commerce API and the `/mcp` server.

### 6. Connect MCP Inspector

1. Generate a token via `POST /api/eval/token`.
2. Replace `REPLACE_WITH_TOKEN_FROM_POST_API_EVAL_TOKEN` in [`evals/mcp-inspector.json`](evals/mcp-inspector.json).
3. Launch MCP Inspector:

```bash
npx @modelcontextprotocol/inspector --config evals/mcp-inspector.json --server twiggy-genie-remote
```

Or connect directly to `http://localhost:4100/mcp` (or `http://localhost:4000/mcp`) with transport **Streamable HTTP** and header `Authorization: Bearer <token>`.

### 7. Run Tests & Evaluations

```bash
# Automated Vitest + Supertest suite
npm test

# End-to-end smoke check against running API/MCP
npm run verify:e2e

# 40-intent evaluation runner; defaults to requiring real Gemini responses
npm run evals
```

To run the Gemini evaluation without writing users, carts, or orders to Neon, start the API in a separate PowerShell terminal with the explicit in-memory store, then run the evaluation:

```powershell
# Terminal 1; GEMINI_API_KEY is read from the ignored .env.local file.
$env:NODE_ENV = 'development'
$env:DATABASE_URL = ''
$env:ENABLE_IN_MEMORY_FALLBACK = 'true'
$env:GENIE_PROVIDER = 'gemini'
$env:MCP_SERVER_URL = 'http://127.0.0.1:4000/mcp'
npm.cmd run dev:api

# Terminal 2
$env:EVAL_EXPECTED_MODE = 'gemini'
$env:EVAL_MAX_INTENTS = '3' # Start with three intents; set to 40 after verifying provider availability.
npm.cmd run evals
```

The runner checks `/health` before creating eval users and refuses PostgreSQL-backed or production APIs. It also verifies the provider on each turn, preserves partial reports when a request fails, records quota/rate-limit details without credentials, and writes each run to a unique `run-*` report without overwriting historical reports. The command exits nonzero for partial runs or failed intent checks. `EVAL_EXPECTED_MODE` defaults to Gemini; set it to `local-planner` only when intentionally evaluating that explicitly selected provider. After the three-intent run is valid, set `EVAL_MAX_INTENTS` to `40`.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, data model, ETA & pricing formulas, state machines
- [SECURITY.md](SECURITY.md) — Threat model, confirmation replay/concurrency defenses, guardrails, prompt-injection sanitization
- [MCP_TOOLS.md](MCP_TOOLS.md) — Complete specification of all 8 MCP tools and Streamable HTTP auth
- [PROJECT_STATUS.md](PROJECT_STATUS.md) — Verified status, test results, known limitations
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Neon + Render + Vercel deployment steps
