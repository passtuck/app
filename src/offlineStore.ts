import type { KdfParams } from './core/index.js';

const DB = 'passtuck-offline';
const COPIES = 'copies';
const LOGS = 'logs';
const PREF = 'passtuck.offline';

export const OFFLINE_MAX_AGE_MS = 30 * 24 * 3600_000;

export interface OfflineCredentials {
  salt: string;
  kdf: KdfParams;
  secretKeyId: string | null;
  protectedKey: string;
}

export interface OfflineCopy extends OfflineCredentials {
  email: string;
  userId: string;
  publicKey: string;
  protectedPrivateKey: string;
  locale: string | null;
  savedAt: number;
  data: string;
}

export const offlineSupported = () => typeof window !== 'undefined' && !!window.desktop && typeof indexedDB !== 'undefined';

export function offlineEnabled(): boolean {
  if (!offlineSupported()) return false;
  try {
    return localStorage.getItem(PREF) !== 'off';
  } catch {
    return false;
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(COPIES, { keyPath: 'email' });
      req.result.createObjectStore(LOGS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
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

export async function getCopy(email: string): Promise<OfflineCopy | null> {
  if (!offlineSupported()) return null;
  try {
    return (await tx<OfflineCopy>(COPIES, 'readonly', (s) => s.get(email) as IDBRequest<OfflineCopy>)) ?? null;
  } catch {
    return null;
  }
}

export async function putCopy(copy: OfflineCopy): Promise<void> {
  await tx(COPIES, 'readwrite', (s) => void s.put(copy));
}

export async function deleteCopy(email: string): Promise<void> {
  if (!offlineSupported()) return;
  await tx(COPIES, 'readwrite', (s) => void s.delete(email)).catch(() => {});
}

export async function hasCopy(email: string): Promise<boolean> {
  const copy = offlineEnabled() ? await getCopy(email) : null;
  return !!copy && Date.now() - copy.savedAt <= OFFLINE_MAX_AGE_MS;
}

export async function deleteStaleCopy(email: string, salt: string): Promise<void> {
  const copy = await getCopy(email);
  if (copy && copy.salt !== salt) await deleteCopy(email);
}

export async function updateCopyCredentials(email: string, next: OfflineCredentials): Promise<void> {
  const copy = await getCopy(email);
  if (copy) await putCopy({ ...copy, ...next }).catch(() => deleteCopy(email));
}

export async function getOfflineLog(userId: string): Promise<string | null> {
  try {
    return (await tx<string>(LOGS, 'readonly', (s) => s.get(userId) as IDBRequest<string>)) ?? null;
  } catch {
    return null;
  }
}

export async function putOfflineLog(userId: string, sealed: string | null): Promise<void> {
  await tx(LOGS, 'readwrite', (s) => void (sealed ? s.put(sealed, userId) : s.delete(userId))).catch(() => {});
}

export async function setOfflineEnabled(on: boolean): Promise<void> {
  localStorage.setItem(PREF, on ? 'on' : 'off');
  if (!on) await tx(COPIES, 'readwrite', (s) => void s.clear());
  window.dispatchEvent(new Event('passtuck:offline-changed'));
}
