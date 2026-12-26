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

The API `/health` endpoint reports the active store mode and catalog counts; production verification must report `mode: postgresql`, not `in-memory`.

## 2. Backend & MCP Server — Render

A ready-to-use Blueprint is provided in [`../render.yaml`](../render.yaml).

- **`twiggy-genie-api`** (exposes both `/api/*` and mounted `/mcp`!):
  - Build: `npm install && npm run db:generate && npm run build:backend`
  - Start: `npm run start:api`
  - Health check: `/health`
  - Required env vars: `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` (`https://<your-vercel-domain>`), `ENABLE_IN_MEMORY_FALLBACK=false`
  - Optional env vars: `OPENAI_API_KEY`, `OPENAI_MODEL=gpt-4o-mini`
- **`twiggy-genie-mcp`** *(optional standalone MCP service)*:
  - Build: `npm install && npm run build --workspace=@twiggy/shared && npm run build --workspace=@twiggy/mcp-server`
  - Start: `npm run start:mcp`
  - Health check: `/health`
  - Required env vars: `COMMERCE_API_URL=https://<your-api>.onrender.com`, `CORS_ORIGINS=*`

## 3. Frontend — Vercel

1. Import the Git repository in [Vercel](https://vercel.com).
2. Root directory: repo root (uses [`../vercel.json`](../vercel.json)).
3. Set environment variables:
   - `NEXT_PUBLIC_API_URL=https://<your-api>.onrender.com`
   - `NEXT_PUBLIC_MCP_URL=https://<your-api>.onrender.com/mcp` (or standalone MCP URL)
4. Deploy. Update `CORS_ORIGINS` on Render to include the live Vercel URL.

## 4. Post-Deploy Verification

```bash
VERIFY_API_URL=https://<your-api>.onrender.com npm run verify:e2e
EVAL_API_URL=https://<your-api>.onrender.com npm run evals
```
