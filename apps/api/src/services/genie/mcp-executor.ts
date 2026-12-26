import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createTwiggyMcpServer, type CommerceGateway } from '@twiggy/mcp-server';

export interface McpToolExecutionResult {
  ok: boolean;
  data: Record<string, unknown>;
  error?: { code?: string; message?: string; details?: unknown };
  durationMs: number;
}

/**
 * Executes tool calls through the genuine official @modelcontextprotocol/sdk Client <-> McpServer
 * protocol (InMemoryTransport for zero-hop reliable execution in single-service deployments,
 * using the exact same McpServer and typed Zod schemas as the remote Streamable HTTP /mcp server).
 */
export class McpProtocolExecutor {
  constructor(private gateway: CommerceGateway) {}

  async executeTool(
    bearerToken: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<McpToolExecutionResult> {
    const startedAt = Date.now();
    const server = createTwiggyMcpServer(this.gateway, bearerToken);
    const client = new Client({ name: 'twiggy-genie-agent', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);

      const response = await client.callTool({
        name: toolName,
        arguments: args,
      });

      const durationMs = Date.now() - startedAt;
      const structured = (response.structuredContent ?? null) as Record<string, unknown> | null;

      let parsedData: Record<string, unknown> = structured ?? {};
      if (!structured && Array.isArray(response.content) && response.content.length > 0) {
        const first = response.content[0] as { type?: string; text?: string };
        if (first?.type === 'text' && first.text) {
          const jsonStart = first.text.indexOf('{');
          if (jsonStart >= 0) {
            try {
              parsedData = JSON.parse(first.text.slice(jsonStart)) as Record<string, unknown>;
            } catch {
              parsedData = { text: first.text };
            }
          } else {
            parsedData = { text: first.text };
          }
        }
      }

      if (response.isError) {
        const errObj = (parsedData.error ?? {}) as {
          code?: string;
          message?: string;
          details?: unknown;
        };
        return {
          ok: false,
          data: parsedData,
          error: {
            code: errObj.code || 'TOOL_ERROR',
            message: errObj.message || 'MCP tool call failed.',
            details: errObj.details,
          },
          durationMs,
        };
      }

      return {
        ok: true,
        data: parsedData,
        durationMs,
      };
    } finally {
      await client.close().catch(() => {});
      await server.close().catch(() => {});
    }
  }
}
