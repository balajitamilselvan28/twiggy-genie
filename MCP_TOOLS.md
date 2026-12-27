# MCP Tools Reference — Twiggy Genie

## Transport & Authentication

- **Protocol:** Model Context Protocol (MCP) via official `@modelcontextprotocol/sdk`
- **Transport:** Streamable HTTP (`StreamableHTTPServerTransport`)
- **Endpoints:**
  - Standalone MCP server: `http://localhost:4100/mcp`
  - Mounted on Commerce API (single-service deploy): `http://localhost:4000/mcp`
- **Authentication:** Every `POST`, `GET`, and `DELETE` request MUST include:
  ```http
  Authorization: Bearer <YOUR_JWT_TOKEN>
  Accept: application/json, text/event-stream
  ```
- **Session Isolation:** Each initialized `mcp-session-id` is bound to the authenticated user ID. Presenting another user's session ID returns `403`.
- **Session Expiry:** Sessions expire after the configured idle timeout (`MCP_SESSION_TTL_MS`, default 30 minutes) and are cleaned up with their transport. Expired or unknown sessions return `404`. The registry is process-local; use one instance or shared state/sticky routing when scaling out.
- **Browser Origins:** `CORS_ORIGINS` must explicitly list allowed origins. Production requires HTTPS origins and rejects wildcard configuration; requests from disallowed browser origins return `403`.

## Registered Tools (8)

### 1. `search_restaurants`
Search restaurants matching filters. Restaurant descriptions are sanitized and marked as untrusted data.
- **Inputs:** `query?`, `city?`, `cuisine?`, `diet?` (`veg|nonveg|jain|eggetarian`), `maxPrice?`, `minRating?`, `maxEtaMinutes?`, `openOnly?`, `limit?`
- **Structured Output:** `{ restaurants: RestaurantDTO[], total: number, appliedFilters }`

### 2. `get_menu`
Fetch a restaurant's menu with prices (INR), spice level, dietary compatibility, allergens, and ETA.
- **Inputs:** `restaurantId` (required, e.g. `R001`), `query?`, `diet?`, `excludeAllergens?`, `maxPrice?`, `maxSpice?`, `minSpice?`, `safeOnly?`
- **Structured Output:** `{ restaurant, dishes, total, filteredOutCount }`

### 3. `add_to_cart`
Add a dish to the authenticated user's cart. Enforces diet, allergen, unknown-metadata, and closed-restaurant checks. Invalidates active order confirmations, including approved confirmations.
- **Inputs:** `dishId` (required, e.g. `D0001`), `quantity` (default `1`, 1–50), `replaceCart?`
- **Structured Output:** `{ cart: CartSummaryDTO }`

### 4. `view_cart`
Return the user's current cart with authoritative server-side paise/rupee totals, delivery fee, GST, and ETA.
- **Inputs:** `{}`
- **Structured Output:** `{ cart: CartSummaryDTO }`

### 5. `preview_order`
Validate the cart and persist a time-limited confirmation bound to the exact cart snapshot and final amount. This tool does not approve the order.
- **Inputs:** `deliveryAddress?`
- **Structured Output:** `{ preview: OrderPreviewDTO }` (includes `confirmationId`, `expiresAt`, `cartSnapshotHash`, `requiresHighValueApproval`, `warnings`)

### 6. `place_order`
Atomically consume an already-approved confirmation, recheck ownership/expiration/snapshot/amount/prices/availability/guardrails, and create the order. Gemini and other MCP clients cannot record approval with this tool.
- **Inputs:** `confirmationId` (required)
- **Structured Output:** `{ order: OrderDTO }`

## Explicit User Approval (Commerce API, not an MCP tool)

The authenticated frontend displays the restaurant, items, exact payable amount, and expiration, then records approval with:

```http
POST /api/orders/confirmations/{confirmationId}/approve
Authorization: Bearer <YOUR_JWT_TOKEN>
Content-Type: application/json
```

Use `{"step":"standard"}` for the initial explicit approval. For orders above ₹2,000, the frontend must obtain a separate renewed action using `{"step":"high_value"}`; the server binds both approvals to the same confirmation and final amount. Cart mutations invalidate active approvals. `place_order` arguments such as `highValueConfirmed` are not authorization.

### 7. `track_order`
Fetch live order status and deterministic timestamp-based lifecycle history (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`).
- **Inputs:** `orderId` (required)
- **Structured Output:** `{ order: OrderDTO }`

### 8. `cancel_order`
Cancel an eligible (`PLACED` or `ACCEPTED`) order owned by the authenticated user.
- **Inputs:** `orderId` (required), `reason?`
- **Structured Output:** `{ order: OrderDTO }`

## MCP Inspector Configuration

See [`evals/mcp-inspector.json`](evals/mcp-inspector.json):

```bash
# 1. Fetch a token
curl -s -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

# 2. Put the token in evals/mcp-inspector.json and run:
npx @modelcontextprotocol/inspector --config evals/mcp-inspector.json --server twiggy-genie-remote
```
