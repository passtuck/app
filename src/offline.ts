import { useSyncExternalStore } from 'react';
import { ApiError, type OfflineEvent } from './api';

export interface OfflineStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

type OfflineView = Omit<OfflineEvent, 'at'>;

export const OFFLINE_TOKEN = 'offline';

let store: OfflineStore | null = null;
let owner = '';
let onView: ((event: OfflineView) => void) | null = null;
let offline = false;
const listeners = new Set<(offline: boolean) => void>();

export function enableOfflineCache(next: OfflineStore, userId: string, onOfflineView?: (event: OfflineView) => void) {
  store = next;
  onView = onOfflineView ?? null;
  owner = userId;
}

export function disableOfflineCache() {
  store = null;
  owner = '';
  onView = null;
  setOffline(false);
}

export const noteOffline = (event: OfflineView) => onView?.(event);

export const isOffline = () => offline;

export function onOfflineChange(fn: (offline: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useOffline(): boolean {
  return useSyncExternalStore(onOfflineChange, isOffline, () => false);
}

function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  listeners.forEach((fn) => fn(next));
}

export function reportNetwork(reachable: boolean) {
  if (store) setOffline(!reachable);
}

export function unreachable(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return err.code === 'network_error' || (err.code === 'error' && [502, 503, 504].includes(err.status));
}

export async function cached<T>(key: string, load: () => Promise<T>, onOffline?: () => void): Promise<T> {
  if (!store) return load();
  const current = store;
  const scoped = `${owner}:${key}`;
  if (offline) {
    const value = await current.get(scoped).catch(() => undefined);
    if (value !== undefined) {
      onOffline?.();
      return value as T;
    }
  }
  try {
    const value = await load();
    if (store === current) {
      setOffline(false);
      await current.set(scoped, value).catch(() => {});
    }
    return value;
  } catch (err) {
    if (!unreachable(err)) throw err;
    const value = await current.get(scoped).catch(() => undefined);
    if (value === undefined) throw err;
    if (store === current) setOffline(true);
    onOffline?.();
    return value as T;
  }
}
