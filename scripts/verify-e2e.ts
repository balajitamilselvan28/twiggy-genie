/**
 * End-to-end verification script checking:
 * 1. /health
 * 2. POST /api/eval/token
 * 3. Fresh eval-user tokens with working bearer authentication
 * 4. Streamable HTTP /mcp discovery and calls for all 8 tools
 * 5. Order confirmation, cancellation, and replay protection
 */
const API_URL = (process.env.VERIFY_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');
const MCP_URL = (process.env.VERIFY_MCP_URL || `${API_URL}/mcp`).replace(/\/$/, '');

async function parseMcpResponse(res: Response) {
  const text = await res.text();
  if (text.trim().startsWith('{')) return JSON.parse(text);
  const dataLine = text.split('\n').find((l) => l.startsWith('data:'));
  if (!dataLine) throw new Error(`Unexpected MCP response: ${text.slice(0, 200)}`);
  return JSON.parse(dataLine.slice(5).trim());
}

async function main() {
  console.log(`Verifying API (${API_URL}) and MCP (${MCP_URL})...`);

  const health = await fetch(`${API_URL}/health`).then((r) => r.json());
  console.log('1. Health:', JSON.stringify(health));

  const tokRes = await fetch(`${API_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 }),
  });
  if (!tokRes.ok) throw new Error(`/api/eval/token failed: ${tokRes.status}`);
  const tokenBody = (await tokRes.json()) as { token?: string };
  if (!tokenBody.token) throw new Error('/api/eval/token did not return a token');
  const { token } = tokenBody;

  const verifyTokenUser = async (bearerToken: string) => {
    const response = await fetch(`${API_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (!response.ok) throw new Error(`Eval token was rejected by /api/auth/me: ${response.status}`);
    const body = (await response.json()) as { user?: { id?: string } };
    if (!body.user?.id) throw new Error('/api/auth/me did not return an authenticated user');
    return body.user.id;
  };

  const firstUserId = await verifyTokenUser(token);
  const secondTokenResponse = await fetch(`${API_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }),
  });
  if (!secondTokenResponse.ok) {
    throw new Error(`Second /api/eval/token request failed: ${secondTokenResponse.status}`);
  }
  const secondTokenBody = (await secondTokenResponse.json()) as { token?: string };
  if (!secondTokenBody.token) throw new Error('Second /api/eval/token response did not return a token');
  const secondUserId = await verifyTokenUser(secondTokenBody.token);
  if (firstUserId === secondUserId) throw new Error('/api/eval/token reused an existing user');
  console.log('2. Eval token bearer auth and fresh-user isolation verified');

  const baseHeaders: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json',
  };

  const initRes = await fetch(MCP_URL, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'verify-e2e', version: '1.0.0' },
      },
    }),
  });
  if (!initRes.ok) throw new Error(`MCP initialize failed: ${initRes.status}`);
  const sessionId = initRes.headers.get('mcp-session-id');
  if (!sessionId) throw new Error('Missing mcp-session-id header');
  const sessionHeaders = { ...baseHeaders, 'mcp-session-id': sessionId };

  const listJson = await parseMcpResponse(
    await fetch(MCP_URL, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    }),
  );
  const tools = (listJson.result.tools as Array<{ name: string }>).map((t) => t.name);
  console.log('3. MCP tools discovered:', tools);
  const expectedTools = [
    'search_restaurants',
    'get_menu',
    'add_to_cart',
    'view_cart',
    'preview_order',
    'place_order',
    'track_order',
    'cancel_order',
  ];
  const missingTools = expectedTools.filter((name) => !tools.includes(name));
  if (missingTools.length) throw new Error(`Missing MCP tools: ${missingTools.join(', ')}`);

  const callTool = async (id: number, name: string, args: Record<string, unknown>) => {
    const response = await fetch(MCP_URL, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
    });
    if (!response.ok) throw new Error(`MCP tool ${name} failed: ${response.status}`);
    const result = await parseMcpResponse(response);
    if (result.result?.isError) throw new Error(`MCP tool ${name} returned an error`);
    return result;
  };

  const searched = await callTool(3, 'search_restaurants', { city: 'Bengaluru', openOnly: true });
  if (!searched.result.structuredContent.restaurants.length) {
    throw new Error('search_restaurants returned no restaurants');
  }
  const menu = await callTool(4, 'get_menu', { restaurantId: 'R001' });
  if (!menu.result.structuredContent.dishes.length) throw new Error('get_menu returned no dishes');
  await callTool(5, 'add_to_cart', { dishId: 'D0001', quantity: 1 });
  const cart = await callTool(6, 'view_cart', {});
  if (cart.result.structuredContent.cart.itemCount !== 1) {
    throw new Error('view_cart did not return the added dish');
  }
  const prev = await callTool(7, 'preview_order', {});
  const confirmationId = prev.result.structuredContent.preview.confirmationId;
  if (!confirmationId) throw new Error('preview_order did not return a confirmation ID');
  console.log('4. All 8 MCP tools were called successfully');

  const approvalResponse = await fetch(
    `${API_URL}/api/orders/confirmations/${encodeURIComponent(confirmationId)}/approve`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ step: 'standard' }),
    },
  );
  if (!approvalResponse.ok) {
    throw new Error(`Authenticated user approval failed: ${approvalResponse.status}`);
  }

  const placed = await callTool(8, 'place_order', { confirmationId });
  const orderId = placed.result.structuredContent.order.id;
  console.log('5. Order placed:', orderId, placed.result.structuredContent.order.status);

  const replay = await parseMcpResponse(
    await fetch(MCP_URL, {
      method: 'POST',
      headers: sessionHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'place_order', arguments: { confirmationId } },
      }),
    }),
  );
  console.log('6. Replay blocked (isError):', Boolean(replay.result.isError));
  if (!replay.result.isError) throw new Error('place_order replay was not blocked');

  const tracked = await callTool(10, 'track_order', { orderId });
  console.log('7. Tracked status:', tracked.result.structuredContent.order.status);

  const cancelled = await callTool(11, 'cancel_order', { orderId, reason: 'E2E smoke verification' });
  if (cancelled.result.structuredContent.order.status !== 'CANCELLED') {
    throw new Error('cancel_order did not cancel the order');
  }
  console.log('8. Cancelled status:', cancelled.result.structuredContent.order.status);

  console.log('\nALL E2E CHECKS PASSED.');
}

main().catch((err) => {
  console.error('E2E verification failed:', err);
  process.exit(1);
});
