import { useEffect, useSyncExternalStore } from 'react';
import { CLIPBOARD_CLEAR_MS } from './config';

export const MOBILE_QUERY = '(max-width: 720px)';

export function isMobile(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches;
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

export function useIdleTimer(active: boolean, ms: number, onIdle: () => void) {
  useEffect(() => {
    if (!active) return;
    let timer = window.setTimeout(onIdle, ms);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onIdle, ms);
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [active, ms, onIdle]);
}

export function useActivity(active: boolean, throttleMs: number, fn: () => void) {
  useEffect(() => {
    if (!active) return;
    let last = Date.now();
    const onActivity = () => {
      const now = Date.now();
      if (now - last < throttleMs) return;
      last = now;
      fn();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
  }, [active, throttleMs, fn]);
}

let clipboardTimer: number | undefined;

export async function copySecret(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  window.clearTimeout(clipboardTimer);
  clipboardTimer = window.setTimeout(() => {
    navigator.clipboard.writeText('').catch(() => {});
  }, CLIPBOARD_CLEAR_MS);
}

export function safeHttpUrl(url: string): string | null {
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
  try {
    const u = new URL(candidate);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
