# Deployment Guide (Neon + Render + Vercel)

Source repository: [https://github.com/balajitamilselvan28/twiggy-genie](https://github.com/balajitamilselvan28/twiggy-genie)

## 1. Database — Neon PostgreSQL

1. Select the existing `twiggy-genie` project in [Neon](https://neon.tech) (AWS Asia Pacific 1 / Singapore).
2. Put its PostgreSQL connection string in the ignored repository-root `.env.local` as `DATABASE_URL`; do not put credentials in source files, command history, or commits. Keep `ENABLE_IN_MEMORY_FALLBACK=false`.
3. Generate Prisma Client and seed from the repository root:
   ```bash
   npm run db:generate
   npm run db:seed
   ```
   Seeding uses bounded `createMany(skipDuplicates: true)` batches. Existing IDs are skipped, committed batches can be retried, and the script verifies final counts. The current Neon database was verified at **120 restaurants / 3,000 dishes**, with exact dataset IDs and fields, **0 duplicate IDs**, **0 orphaned dishes**, and all source restaurants represented in the menus.
4. Do not run `npm run db:push` for this already-configured database unless the Prisma schema has intentionally changed and the resulting schema diff has been reviewed. For a new database, push the reviewed schema before seeding.

The existing Neon schema is tracked by the Prisma baseline migration `0_init`, which was recorded as applied without executing its generated DDL. The reviewed human-order-approval migration was then applied with `prisma migrate deploy`; Prisma reports the schema up to date. Review future migrations before deployment, and do not execute the baseline SQL against this existing database.

The API `/health` endpoint reports the active store mode and catalog counts; production verification must report `mode: postgresql`, not `in-memory`.

## 2. Backend & MCP Server — Render

A ready-to-use Blueprint is provided in [`../render.yaml`](../render.yaml).

- **`twiggy-genie-api`** (the single service for `/api/*` and mounted `/mcp`):
  - Build: `npm install --include=dev && npm run db:generate && npm run build:backend`
  - Start: `npm run start:api`
  - Health check: `/health`
  - Required env vars: `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` (`https://<your-vercel-domain>`), `ENABLE_IN_MEMORY_FALLBACK=false`
  - Optional rate-limit env vars: `AUTH_RATE_LIMIT_WINDOW_MS`, `AUTH_RATE_LIMIT_MAX`, `EVAL_TOKEN_RATE_LIMIT_MAX`; production trusts exactly one proxy hop for client IPs behind Render. Rate-limit counters and MCP sessions are process-local, so keep one instance/replica until shared storage or routing is implemented. MCP sessions expire after `MCP_SESSION_TTL_MS` (default 30 minutes).
  - Required env vars: `GENIE_PROVIDER=gemini`, `GEMINI_API_KEY`
  - Optional env vars: `GEMINI_MODEL=gemini-3.6-flash`, `MCP_SERVER_URL` (defaults to the API's mounted `/mcp`)
  - The Gemini provider uses the official `@google/genai` SDK and Gemini function calling. Do not configure `OPENAI_API_KEY`; it is not required.
  - To select the deterministic planner for an intentional offline/test deployment only, explicitly set `GENIE_PROVIDER=local-planner`.
## 3. Frontend — Vercel

1. Import the Git repository in [Vercel](https://vercel.com).
2. Root directory: repo root (uses [`../vercel.json`](../vercel.json)).
3. Set environment variables:
   - `NEXT_PUBLIC_API_URL=https://<your-api>.onrender.com`
   - `NEXT_PUBLIC_MCP_URL=https://<your-api>.onrender.com/mcp`
4. Deploy. Update `CORS_ORIGINS` on Render to include the live Vercel URL.

## 4. Post-Deploy Verification

```bash
VERIFY_API_URL=https://<your-api>.onrender.com npm run verify:e2e
```

Run evaluations only against a local, non-production API explicitly started with the in-memory store. If `.env.local` contains a database URL, explicitly override it to an empty value in the API process and set `ENABLE_IN_MEMORY_FALLBACK=true`; then run `EVAL_EXPECTED_MODE=gemini EVAL_MAX_INTENTS=3 npm run evals`. Proceed to `EVAL_MAX_INTENTS=40` only after the smaller run succeeds. The runner independently checks `/health` and refuses unless the API reports `in-memory` and a non-production environment, so it will not create evaluation users in Neon. It distinguishes quota/provider failures, preserves partial results, and writes unique timestamped run reports rather than replacing historical reports. Set `EVAL_EXPECTED_MODE=local-planner` only to intentionally evaluate the local planner; see the PowerShell example in [`../README.md`](../README.md).
