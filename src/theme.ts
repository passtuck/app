import { useSyncExternalStore } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'passtuck.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

const isPref = (v: unknown): v is ThemePref => v === 'system' || v === 'light' || v === 'dark';

function load(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return isPref(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

let pref = load();

function apply() {
  const resolved = pref === 'system' ? (media.matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = resolved;
  window.desktop?.setTheme?.(pref);
}

media.addEventListener('change', () => {
  if (pref === 'system') apply();
});

apply();

export const isThemePref = isPref;

export function getThemePref(): ThemePref {
  return pref;
}

export function setThemePref(next: ThemePref) {
  pref = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {}
  apply();
  listeners.forEach((l) => l());
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getThemePref,
  );
}
