import { createLogger } from '@twiggy/shared';

const logger = createLogger('mcp-session');

export interface ClosableTransport {
  close(): Promise<void>;
}

export interface McpSessionEntry<TTransport extends ClosableTransport> {
  transport: TTransport;
  userId: string;
  createdAt: number;
  lastActivityAt: number;
}

export class McpSessionRegistry<TTransport extends ClosableTransport> {
  private readonly entries = new Map<string, McpSessionEntry<TTransport>>();

  constructor(private readonly ttlMs: number) {}

  get(sessionId: string, now = Date.now()): McpSessionEntry<TTransport> | undefined {
    const entry = this.entries.get(sessionId);
    if (!entry) return undefined;
    if (now - entry.lastActivityAt >= this.ttlMs) {
      this.entries.delete(sessionId);
      void this.closeTransport(sessionId, entry.transport);
      return undefined;
    }
    return entry;
  }

  touch(sessionId: string, now = Date.now()): void {
    const entry = this.entries.get(sessionId);
    if (entry) entry.lastActivityAt = now;
  }

  set(sessionId: string, entry: McpSessionEntry<TTransport>): void {
    this.entries.set(sessionId, entry);
  }

  delete(sessionId: string): void {
    this.entries.delete(sessionId);
  }

  async cleanupExpired(now = Date.now()): Promise<number> {
    const expired = [...this.entries.entries()].filter(
      ([, entry]) => now - entry.lastActivityAt >= this.ttlMs,
    );
    for (const [sessionId] of expired) this.entries.delete(sessionId);
    await Promise.all(expired.map(([sessionId, entry]) => this.closeTransport(sessionId, entry.transport)));
    return expired.length;
  }

  async removeAndClose(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    this.entries.delete(sessionId);
    await this.closeTransport(sessionId, entry.transport);
  }

  get size(): number {
    return this.entries.size;
  }

  private async closeTransport(sessionId: string, transport: TTransport): Promise<void> {
    try {
      await transport.close();
    } catch (error) {
      logger.error('Failed to close MCP session transport', {
        sessionId,
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
    }
  }
}
