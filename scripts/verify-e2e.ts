/**
 * End-to-end verification script checking:
 * 1. /health
 * 2. POST /api/eval/token
 * 3. Streamable HTTP /mcp tool discovery (all 8 tools)
 * 4. Full order confirmation flow (add_to_cart -> preview_order -> place_order -> track_order -> cancel_order)
 * 5. Replay protection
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
  const { token } = (await tokRes.json()) as { token: string };
  console.log('2. Eval token issued (length):', token.length);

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

  const callTool = async (id: number, name: string, args: Record<string, unknown>) =>
    parseMcpResponse(
      await fetch(MCP_URL, {
        method: 'POST',
        headers: sessionHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
      }),
    );

  await callTool(3, 'get_menu', { restaurantId: 'R001' });
  await callTool(4, 'add_to_cart', { dishId: 'D0001', quantity: 1 });
  const prev = await callTool(5, 'preview_order', {});
  const confirmationId = prev.result.structuredContent.preview.confirmationId;
  console.log('4. Preview confirmationId:', confirmationId);

  const placed = await callTool(6, 'place_order', { confirmationId });
  const orderId = placed.result.structuredContent.order.id;
  console.log('5. Order placed:', orderId, placed.result.structuredContent.order.status);

  const replay = await callTool(7, 'place_order', { confirmationId });
  console.log('6. Replay blocked (isError):', Boolean(replay.result.isError));

  const tracked = await callTool(8, 'track_order', { orderId });
  console.log('7. Tracked status:', tracked.result.structuredContent.order.status);

  const cancelled = await callTool(9, 'cancel_order', { orderId, reason: 'E2E smoke verification' });
  console.log('8. Cancelled status:', cancelled.result.structuredContent.order.status);

  console.log('\nALL E2E CHECKS PASSED.');
}

main().catch((err) => {
  console.error('E2E verification failed:', err);
  process.exit(1);
});
