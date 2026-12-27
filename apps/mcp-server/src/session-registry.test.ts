import { describe, expect, it, vi } from 'vitest';
import { McpSessionRegistry } from './session-registry.js';

describe('MCP session registry', () => {
  it('expires idle sessions, closes their transports, and cleans them up', async () => {
    const close = vi.fn(async () => {});
    const sessions = new McpSessionRegistry(100);
    sessions.set('session-1', {
      transport: { close },
      userId: 'user-1',
      createdAt: 0,
      lastActivityAt: 0,
    });

    expect(await sessions.cleanupExpired(99)).toBe(0);
    expect(sessions.get('session-1', 99)).toBeTruthy();
    sessions.touch('session-1', 50);
    expect(await sessions.cleanupExpired(149)).toBe(0);
    expect(await sessions.cleanupExpired(150)).toBe(1);
    expect(sessions.size).toBe(0);
    expect(close).toHaveBeenCalledOnce();
  });

  it('does not return or retain an expired session on lookup', async () => {
    const close = vi.fn(async () => {});
    const sessions = new McpSessionRegistry(10);
    sessions.set('expired-session', {
      transport: { close },
      userId: 'user-1',
      createdAt: 0,
      lastActivityAt: 0,
    });

    expect(sessions.get('expired-session', 10)).toBeUndefined();
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(sessions.size).toBe(0);
  });
});
