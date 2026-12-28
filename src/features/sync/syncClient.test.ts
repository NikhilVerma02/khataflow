import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCurrentUser,
  getCachedUser,
  getSessionToken,
  saveCachedUser,
  saveSessionToken,
  type SyncUser,
} from './syncClient';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

const sampleUser: SyncUser = {
  id: 'user-1',
  email: 'nikhil@example.com',
  username: 'Nikhil',
  csrfToken: 'csrf-abc',
  isAdmin: false,
  sessionToken: 'secret-token-xyz',
};

describe('syncClient persistent session caching', () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage },
      configurable: true,
      writable: true,
    });
    saveSessionToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it('caches profile without duplicating sessionToken and clears both on token wipe', () => {
    saveSessionToken(sampleUser.sessionToken);
    saveCachedUser(sampleUser);

    const raw = window.localStorage.getItem('khataflow.auth.user.v1');
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('secret-token-xyz');

    expect(getCachedUser()).toEqual({
      id: 'user-1',
      email: 'nikhil@example.com',
      username: 'Nikhil',
      csrfToken: 'csrf-abc',
      isAdmin: false,
    });
    expect(getSessionToken()).toBe('secret-token-xyz');

    saveSessionToken(null);
    expect(getSessionToken()).toBeNull();
    expect(getCachedUser()).toBeNull();
  });

  it('preserves session token and cached user on timeout or 503 cold-start error', async () => {
    saveSessionToken(sampleUser.sessionToken);
    saveCachedUser(sampleUser);

    globalThis.fetch = vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError'));
    await expect(fetchCurrentUser('https://api.example.com', 100)).rejects.toThrow();
    expect(getSessionToken()).toBe('secret-token-xyz');
    expect(getCachedUser()?.id).toBe('user-1');

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: { message: 'Starting up' } }), { status: 503 }),
    );
    await expect(fetchCurrentUser('https://api.example.com', 100)).rejects.toThrow();
    expect(getSessionToken()).toBe('secret-token-xyz');
    expect(getCachedUser()?.id).toBe('user-1');
  });

  it('clears session token and cached user only on explicit HTTP 401', async () => {
    saveSessionToken(sampleUser.sessionToken);
    saveCachedUser(sampleUser);

    globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    const res = await fetchCurrentUser('https://api.example.com', 100);
    expect(res).toBeNull();
    expect(getSessionToken()).toBeNull();
    expect(getCachedUser()).toBeNull();
  });

  it('updates cached user when /api/auth/me returns 200 OK', async () => {
    saveSessionToken(sampleUser.sessionToken);
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'user-1',
          email: 'nikhil@example.com',
          username: 'Nikhil Verma',
          csrfToken: 'csrf-new',
          isAdmin: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await fetchCurrentUser('https://api.example.com', 1000);
    expect(res?.username).toBe('Nikhil Verma');
    expect(getCachedUser()?.username).toBe('Nikhil Verma');
    expect(getCachedUser()?.isAdmin).toBe(true);
    expect(getSessionToken()).toBe('secret-token-xyz');
  });
});
