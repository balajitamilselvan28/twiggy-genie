# Twiggy Genie — Order Food from Any AI Assistant, Over MCP

A full-stack food-ordering platform combining:

1. **Twiggy Commerce API** (`apps/api`): Express + TypeScript + PostgreSQL (Prisma ORM) REST API with JWT authentication, strict dietary/allergen guardrails, deterministic ETA & pricing in integer paise, cryptographic two-step order confirmation, and timestamp-based order lifecycle tracking.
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
- `OPENAI_API_KEY` *(optional)*: Enables OpenAI native tool calling for Genie. When unset, Genie runs a clearly labeled deterministic local planner that invokes the **exact same genuine MCP tools**.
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

# 40-intent evaluation runner (writes JSON & Markdown reports to evals/reports/)
npm run evals
```

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, data model, ETA & pricing formulas, state machines
- [SECURITY.md](SECURITY.md) — Threat model, confirmation replay/concurrency defenses, guardrails, prompt-injection sanitization
- [MCP_TOOLS.md](MCP_TOOLS.md) — Complete specification of all 8 MCP tools and Streamable HTTP auth
- [PROJECT_STATUS.md](PROJECT_STATUS.md) — Verified status, test results, known limitations
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Neon + Render + Vercel deployment steps
