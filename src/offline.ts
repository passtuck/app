import { ApiError } from './api';

export interface OfflineStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

let store: OfflineStore | null = null;
let owner = '';
let offline = false;
const listeners = new Set<(offline: boolean) => void>();

export function enableOfflineCache(next: OfflineStore, userId: string) {
  store = next;
  owner = userId;
}

export const isOffline = () => offline;

export function onOfflineChange(fn: (offline: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  listeners.forEach((fn) => fn(next));
}

export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (!store) return load();
  const scoped = `${owner}:${key}`;
  try {
    const value = await load();
    setOffline(false);
    await store.set(scoped, value).catch(() => {});
    return value;
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'network_error')) throw err;
    const value = await store.get(scoped).catch(() => undefined);
    if (value === undefined) throw err;
    setOffline(true);
    return value as T;
  }
}
