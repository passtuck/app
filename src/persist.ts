import { AUTO_LOCK_MS } from './config';
import type { Session } from './session';

const DB = 'passtuck';
const STORE = 'sessions';
const UNLOCK = 'unlock';
const TAB_KEY = 'passtuck.tab';

interface Entry {
  id: string;
  session: Session;
  others?: Session[];
  expiresAt: number;
  banned?: boolean;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(UNLOCK)) db.createObjectStore(UNLOCK, { keyPath: 'email' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void, store = STORE): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

function tabId(create: boolean): string | null {
  try {
    let id = sessionStorage.getItem(TAB_KEY);
    if (!id && create) {
      id = crypto.randomUUID();
      sessionStorage.setItem(TAB_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

async function purgeExpired(): Promise<void> {
  const all = (await tx<Entry[]>('readonly', (s) => s.getAll() as IDBRequest<Entry[]>)) ?? [];
  const now = Date.now();
  const stale = all.filter((e) => e.expiresAt <= now);
  if (stale.length) await tx('readwrite', (s) => void stale.forEach((e) => s.delete(e.id)));
}

export async function saveSession(session: Session, others: Session[] = [], ttlMs = AUTO_LOCK_MS): Promise<void> {
  const id = tabId(true);
  if (!id) return;
  await tx('readwrite', (s) => s.put({ id, session, others, expiresAt: Date.now() + ttlMs } satisfies Entry)).catch(() => {});
}

export async function loadSession(): Promise<Session | null> {
  try {
    await purgeExpired();
    const id = tabId(false);
    if (!id) return null;
    const entry = await tx<Entry>('readonly', (s) => s.get(id) as IDBRequest<Entry>);
    return entry && !entry.banned && entry.expiresAt > Date.now() ? entry.session : null;
  } catch {
    return null;
  }
}

export const BANNED_TTL_MS = 2 * 60 * 60_000;

export async function saveBannedSession(session: Session): Promise<void> {
  const id = tabId(true);
  if (!id) return;
  await tx('readwrite', (s) => s.put({ id, session, expiresAt: Date.now() + BANNED_TTL_MS, banned: true } satisfies Entry)).catch(() => {});
}

export async function loadBannedSession(): Promise<Session | null> {
  try {
    await purgeExpired();
    const id = tabId(false);
    if (!id) return null;
    const entry = await tx<Entry>('readonly', (s) => s.get(id) as IDBRequest<Entry>);
    return entry?.banned && entry.expiresAt > Date.now() ? entry.session : null;
  } catch {
    return null;
  }
}

export async function loadOtherSessions(): Promise<Session[]> {
  try {
    const id = tabId(false);
    if (!id) return [];
    const entry = await tx<Entry>('readonly', (s) => s.get(id) as IDBRequest<Entry>);
    return entry && entry.expiresAt > Date.now() ? (entry.others ?? []) : [];
  } catch {
    return [];
  }
}

export async function clearSession(): Promise<void> {
  const id = tabId(false);
  if (!id) return;
  await tx('readwrite', (s) => s.delete(id)).catch(() => {});
}

const EMAIL_KEY = 'passtuck.lastEmail';
const ACCOUNTS_KEY = 'passtuck.accounts';
const MAX_ACCOUNTS = 8;

export function rememberedAccounts(): string[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(list)) return list.filter((x): x is string => typeof x === 'string').slice(0, MAX_ACCOUNTS);
    const last = localStorage.getItem(EMAIL_KEY);
    return last ? [last] : [];
  } catch {
    return [];
  }
}

function saveAccounts(list: string[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list.slice(0, MAX_ACCOUNTS)));
    if (list[0]) localStorage.setItem(EMAIL_KEY, list[0]);
    else localStorage.removeItem(EMAIL_KEY);
  } catch {}
}

export function rememberedEmail(): string | null {
  return rememberedAccounts()[0] ?? null;
}

export function rememberEmail(email: string | null): void {
  if (!email) return saveAccounts([]);
  saveAccounts([email, ...rememberedAccounts().filter((e) => e !== email)]);
}

export function forgetAccount(email: string): void {
  saveAccounts(rememberedAccounts().filter((e) => e !== email));
}

export type UnlockMethod = 'password' | 'none' | 'pin' | 'totp' | 'passkey';

export interface UnlockRecord {
  email: string;
  userId: string;
  method: Exclude<UnlockMethod, 'password'>;
  deviceId: string;
  sealed: string;
  secret?: string;
  credentialId?: string;
}

export async function getUnlock(email: string): Promise<UnlockRecord | null> {
  try {
    return (await tx<UnlockRecord>('readonly', (s) => s.get(email) as IDBRequest<UnlockRecord>, UNLOCK)) ?? null;
  } catch {
    return null;
  }
}

export async function putUnlock(rec: UnlockRecord): Promise<void> {
  await tx('readwrite', (s) => s.put(rec), UNLOCK);
}

export async function deleteUnlock(email: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(email), UNLOCK).catch(() => {});
}
