import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfflineCopy } from '../src/offlineStore';

const copies = new Map<string, OfflineCopy>();
const logs = new Map<string, string>();
const prefs = { enabled: true };

vi.mock('../src/offlineStore', () => ({
  OFFLINE_MAX_AGE_MS: 30 * 24 * 3600_000,
  offlineEnabled: () => prefs.enabled,
  getCopy: async (email: string) => copies.get(email) ?? null,
  putCopy: async (copy: OfflineCopy) => void copies.set(copy.email, copy),
  deleteCopy: async (email: string) => void copies.delete(email),
  deleteStaleCopy: async (email: string, salt: string) => void (copies.get(email)?.salt !== salt && copies.delete(email)),
  updateCopyCredentials: async (email: string, next: object) => void copies.set(email, { ...copies.get(email)!, ...next }),
  getOfflineLog: async (id: string) => logs.get(id) ?? null,
  putOfflineLog: async (id: string, sealed: string | null) => void (sealed ? logs.set(id, sealed) : logs.delete(id)),
}));

vi.stubGlobal('location', new URL('https://vault.test/'));

const { api } = await import('../src/api');
const { createAccount, deriveLogin, unlockAccount } = await import('../src/core/index.js');
const { OFFLINE_TOKEN } = await import('../src/offline');
const { attachOffline, openOffline, syncOffline } = await import('../src/offlineVault');
const { enableSecretKey, prepareSecretKey } = await import('../src/secretKey');

const KDF = { alg: 'argon2id', memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 } as const;
const EMAIL = 'owner@example.com';
const PASSWORD = 'correct horse battery';
const acc = await createAccount(PASSWORD, KDF);
const { encKey } = await deriveLogin(PASSWORD, acc.salt, acc.kdf);
const session = {
  userId: 'user-1',
  email: EMAIL,
  token: 'token',
  ...(await unlockAccount(encKey, acc.protectedKey, acc.protectedPrivateKey)),
  publicKey: acc.publicKey,
  protectedPrivateKey: acc.protectedPrivateKey,
  salt: acc.salt,
  kdf: acc.kdf,
  protectedKey: acc.protectedKey,
  locale: 'en',
};

const row = (id: string, updatedAt: string, projectId = 'p1') => ({ id, projectId, meta: `meta ${id} ${updatedAt}`, secret: `secret ${id} ${updatedAt}`, rotateAfter: null, createdAt: updatedAt, updatedAt, hasTotp: false });

const server = { up: true, salt: acc.salt, secretKeyId: null as string | null, items: [row('a', '2026-01-01T00:00:00.000Z'), row('b', '2026-01-02T00:00:00.000Z')], bodies: [] as unknown[], events: [] as unknown[], eventStatus: 200 };

vi.stubGlobal('window', { desktop: { apiBase: 'https://vault.test' } });
vi.stubGlobal('fetch', async (url: string, init: { body?: string } = {}) => {
  if (!server.up) throw new TypeError('failed');
  const path = new URL(url).pathname;
  const body = init.body ? JSON.parse(init.body) : null;
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  if (path === '/api/me/credentials' && body) return reply({ protectedKey: acc.protectedKey });
  if (path === '/api/me/credentials') return reply({ salt: server.salt, kdf: acc.kdf, secretKeyId: server.secretKeyId, protectedSecretKey: null });
  if (path === '/api/me/secret-key') {
    server.salt = body.salt;
    server.secretKeyId = body.secretKeyId;
    return reply({ ok: true });
  }
  if (path === '/api/orgs') return reply([{ id: 'o1', name: 'Hidden team name', status: 'active', perms: [] }]);
  if (path === '/api/orgs/o1/tree') return reply({ clients: [], projects: [{ id: 'p1', myKey: 'k', perms: ['view'] }] });
  if (path === '/api/orgs/o1/favorites') return reply(['a']);
  if (path === '/api/orgs/o1/offline') {
    server.bodies.push(body);
    return reply({ items: server.items.map(({ meta, secret, ...r }) => (!body.since || r.updatedAt >= body.since ? { ...r, meta, secret } : r)) });
  }
  if (path === '/api/orgs/o1/offline/events') {
    if (server.eventStatus === 200) server.events.push(...body.events);
    return reply({ ok: true }, server.eventStatus);
  }
  return reply({ error: 'not_found' }, 404);
});

const secretOf = (id: string, token = OFFLINE_TOKEN) => api.revealSecret(token, id, { action: 'copy', field: 'password' }).then((r) => r.secret);

async function save() {
  const detach = await attachOffline(session);
  await syncOffline(session);
  detach();
}

beforeEach(() => {
  copies.clear();
  logs.clear();
  prefs.enabled = true;
  Object.assign(server, { up: true, salt: acc.salt, secretKeyId: null, items: [row('a', '2026-01-01T00:00:00.000Z'), row('b', '2026-01-02T00:00:00.000Z')], bodies: [], events: [], eventStatus: 200 });
});

describe('offline vault', () => {
  it('opens the saved copy with the master password only', async () => {
    await save();
    server.up = false;
    await expect(openOffline(EMAIL, 'wrong password', undefined)).rejects.toThrow('invalid_credentials');
    const s = (await openOffline(EMAIL, PASSWORD))!;
    expect(s.token).toBe(OFFLINE_TOKEN);
    const detach = await attachOffline(s);
    expect((await api.orgs(s.token))[0]!.name).toBe('Hidden team name');
    expect((await api.items(s.token, 'p1')).map((i) => i.id)).toEqual(['a', 'b']);
    expect(await secretOf('b')).toContain('secret b');
    detach();
  });

  it('keeps no readable names or entries on disk', async () => {
    await save();
    const raw = JSON.stringify(copies.get(EMAIL));
    for (const leak of ['Hidden team name', 'secret a', 'meta a', PASSWORD, acc.authHash]) expect(raw).not.toContain(leak);
  });

  it('downloads only what changed and drops what disappeared', async () => {
    const detach = await attachOffline(session);
    await syncOffline(session);
    server.items = [row('b', '2026-01-02T00:00:00.000Z'), row('c', '2026-01-03T00:00:00.000Z')];
    await syncOffline(session);
    expect(server.bodies).toEqual([{}, { since: '2026-01-02T00:00:00.000Z' }]);
    server.up = false;
    expect((await api.items('token', 'p1')).map((i) => i.id)).toEqual(['b', 'c']);
    expect(await secretOf('c', 'token')).toContain('secret c');
    await expect(secretOf('a', 'token')).rejects.toThrow('network_error');
    detach();
  });

  it('asks for everything when an older entry becomes visible', async () => {
    const detach = await attachOffline(session);
    await syncOffline(session);
    server.items = [...server.items, row('old', '2025-01-01T00:00:00.000Z')];
    await syncOffline(session);
    expect(server.bodies.at(-1)).toEqual({});
    server.up = false;
    expect(await secretOf('old', 'token')).toContain('secret old');
    detach();
  });

  it('forgets the copy when the password changed elsewhere, when it is old or switched off', async () => {
    await save();
    copies.get(EMAIL)!.savedAt -= 31 * 24 * 3600_000;
    await expect(openOffline(EMAIL, PASSWORD)).rejects.toThrow('offline_expired');
    expect(copies.size).toBe(0);
    await save();
    server.salt = 'other';
    await save();
    expect(copies.size).toBe(0);
    server.salt = acc.salt;
    prefs.enabled = false;
    await save();
    expect(copies.size).toBe(0);
  });

  it('does not replace a good copy when the connection drops halfway', async () => {
    await save();
    const before = copies.get(EMAIL)!.data;
    const detach = await attachOffline(session);
    server.up = false;
    await expect(syncOffline(session)).rejects.toThrow('network_error');
    detach();
    expect(copies.get(EMAIL)!.data).toBe(before);
  });

  it('needs the secret key once it is turned on', async () => {
    await save();
    const prepared = await prepareSecretKey(session, PASSWORD);
    await enableSecretKey(session, prepared);
    for (const synced of [false, true]) {
      if (synced) await save();
      server.up = false;
      expect((await openOffline(EMAIL, PASSWORD, { key: prepared.key }))?.userId).toBe('user-1');
      await expect(openOffline(EMAIL, PASSWORD)).rejects.toThrow('secret_key_needed');
      server.up = true;
    }
  });

  it('reports offline views to the server later, exactly once', async () => {
    await save();
    server.up = false;
    const s = (await openOffline(EMAIL, PASSWORD))!;
    let detach = await attachOffline(s);
    await secretOf('a');
    await api.itemEvent(s.token, 'a', { action: 'open', field: 'url' }).catch(() => {});
    await vi.waitFor(() => expect(logs.size).toBe(1));
    detach();
    server.up = true;
    server.eventStatus = 500;
    detach = await attachOffline(session);
    await expect(syncOffline(session)).rejects.toThrow();
    server.eventStatus = 200;
    await syncOffline(session);
    await syncOffline(session);
    expect(server.events).toMatchObject([
      { itemId: 'a', type: 'reveal', action: 'copy', field: 'password' },
      { itemId: 'a', type: 'open', field: 'url' },
    ]);
    detach();
  });
});
