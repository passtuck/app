import { useSyncExternalStore } from 'react';
import { AUTO_LOCK_MS } from './config';

const KEY = 'passtuck.autolock';
export const AUTO_LOCK_CHOICES = [1, 5, 15, 30, 60, 240, 0] as const;
const listeners = new Set<() => void>();

function load(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    if (localStorage.getItem(KEY) !== null && (AUTO_LOCK_CHOICES as readonly number[]).includes(v)) return v;
  } catch {}
  return AUTO_LOCK_MS / 60_000;
}

let minutes = load();

export function setAutoLockMinutes(next: number) {
  minutes = next;
  try {
    localStorage.setItem(KEY, String(next));
  } catch {}
  listeners.forEach((l) => l());
}

export function useAutoLockMinutes(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => minutes,
  );
}
