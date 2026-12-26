# Deployment Guide (Neon + Render + Vercel)

## 1. Database — Neon PostgreSQL

1. Create a new project in [Neon](https://neon.tech).
2. Copy the pooled/direct connection string (`postgresql://...?sslmode=require`).
3. Run schema push and repeatable dataset seed from your local machine (or CI):
   ```bash
   DATABASE_URL="postgresql://..." npm run db:generate
   DATABASE_URL="postgresql://..." npm run db:push
   DATABASE_URL="postgresql://..." npm run db:seed
   ```
   Verify counts: `120` restaurants, `3000` dishes.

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
