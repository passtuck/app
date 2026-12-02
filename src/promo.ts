import { useSyncExternalStore } from 'react';
import { api, ApiError, errorMessage, type Promo } from './api';
import type { Session } from './session';

const PENDING_KEY = 'passtuck.pendingPromo';
const PENDING_TTL = 7 * 24 * 3600_000;
const COOKIE = 'passtuck_me';

interface Pending {
  story: string;
  score: number;
  at: number;
}

export interface PromoState {
  promo: Promo | null;
  eligible: boolean;
  claimed: boolean;
  dialog: null | { kind: 'won' | 'existing' | 'activated'; promo: Promo } | { kind: 'claiming' } | { kind: 'error'; message: string };
}

let state: PromoState = { promo: null, eligible: true, claimed: false, dialog: null };
const listeners = new Set<() => void>();
const set = (next: Partial<PromoState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

export function usePromo(): PromoState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

export const closePromoDialog = () => set({ dialog: null });

function readPending(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as Pending | null;
    if (!p || typeof p.story !== 'string' || typeof p.score !== 'number' || Date.now() - p.at > PENDING_TTL) return null;
    return p;
  } catch {
    return null;
  }
}

function clearPending() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {}
}

export const startsWithSignup = /^\/signup\/?$/.test(location.pathname);

(function capture() {
  const url = new URL(location.href);
  const raw = url.searchParams.get('promo');
  const m = raw ? /^([a-z0-9-]{3,80})~(\d{1,3})$/.exec(raw) : null;
  if (m && Number(m[2]) <= 100) {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ story: m[1]!, score: Number(m[2]), at: Date.now() } satisfies Pending));
    } catch {}
  }
  if (raw || /^\/(signup|login)\/?$/.test(url.pathname)) {
    url.searchParams.delete('promo');
    const path = /^\/(signup|login)\/?$/.test(url.pathname) ? '/' : url.pathname;
    history.replaceState(history.state, '', path + (url.search === '?' ? '' : url.search) + url.hash);
  }
})();

export const hasPendingPromo = () => readPending() !== null;

function cookieDomain(): string {
  const override = import.meta.env.VITE_COOKIE_DOMAIN as string | undefined;
  if (override) return override;
  const host = location.hostname;
  if (host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return '';
  return host.split('.').slice(-2).join('.');
}

export function writeMeCookie(email: string | null, promo: Promo | null = state.promo) {
  if (window.desktop || location.protocol === 'app:') return;
  const domain = cookieDomain();
  const attrs = `; path=/${domain ? `; domain=${domain}` : ''}; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  if (!email) {
    document.cookie = `${COOKIE}=; max-age=0${attrs}`;
    return;
  }
  const data: Record<string, string | number> = { e: email };
  if (promo && !promo.usedAt) {
    data.c = promo.code;
    data.d = promo.percent;
  } else if (promo || state.claimed) {
    data.u = 1;
  } else if (!state.eligible) {
    data.n = 1;
  }
  document.cookie = `${COOKIE}=${encodeURIComponent(JSON.stringify(data))}; max-age=${30 * 24 * 3600}${attrs}`;
}

const CODE_COOKIE = 'passtuck_code';

function takeCodeCookie(): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${CODE_COOKIE}=([^;]+)`));
  if (!m) return null;
  const domain = cookieDomain();
  document.cookie = `${CODE_COOKIE}=; max-age=0; path=/${domain ? `; domain=${domain}` : ''}; SameSite=Lax`;
  const code = decodeURIComponent(m[1]!).trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{2,30}[A-Z0-9]$/.test(code) ? code : null;
}

export const hasPendingCode = () => new RegExp(`(?:^|;\\s*)${CODE_COOKIE}=[^;]+`).test(document.cookie);

export async function syncPromo(session: Session) {
  const code = takeCodeCookie();
  if (code && code !== state.promo?.code) {
    try {
      const r = await api.activatePromo(session.token, code);
      set({ promo: r.promo, dialog: { kind: 'activated', promo: r.promo } });
    } catch (err) {
      set({ dialog: { kind: 'error', message: errorMessage(err) } });
    }
  }
  const pending = readPending();
  if (pending) {
    clearPending();
    set({ dialog: { kind: 'claiming' } });
    try {
      const r = await api.claimPromo(session.token, pending.story, pending.score);
      set({ promo: r.promo, dialog: { kind: r.existing ? 'existing' : 'won', promo: r.promo } });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'promo_not_first') set({ eligible: false });
      if (err instanceof ApiError && err.code === 'promo_already_claimed') set({ eligible: false, claimed: true });
      set({ dialog: { kind: 'error', message: errorMessage(err) } });
    }
  }
  if (!pending || !state.promo) {
    try {
      const r = await api.promo(session.token);
      set({ promo: r.promo, eligible: r.eligible, claimed: r.claimed });
    } catch {}
  }
  writeMeCookie(session.email, state.promo);
}

export async function declinePromo(session: Session) {
  await api.declinePromo(session.token);
  set({ promo: null, dialog: null });
  try {
    const r = await api.promo(session.token);
    set({ promo: r.promo, eligible: r.eligible, claimed: r.claimed });
  } catch {}
  writeMeCookie(session.email, state.promo);
}

export function forgetMeCookie(email: string) {
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return;
  try {
    const d = JSON.parse(decodeURIComponent(m[1]!)) as { e?: string };
    if (d.e === email) writeMeCookie(null);
  } catch {}
}

export function resetPromo() {
  set({ promo: null, eligible: true, claimed: false, dialog: null });
}
