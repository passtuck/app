import { useSyncExternalStore } from 'react';
import type { Section } from './components/SettingsPage';

export type Route =
  | { kind: 'login' }
  | { kind: 'signup' }
  | { kind: 'recover' }
  | { kind: 'home' }
  | { kind: 'project'; id: string; itemId?: string | null }
  | { kind: 'group'; id: string }
  | { kind: 'team' }
  | { kind: 'log' }
  | { kind: 'settings'; section?: Section }
  | { kind: 'trash' }
  | { kind: 'favorites' }
  | { kind: 'search' }
  | { kind: 'report' }
  | { kind: 'approvals' }
  | { kind: 'billing' }
  | { kind: 'blocked' }
  | { kind: 'notFound' };

const SECTIONS: Section[] = ['profile', 'security', 'appearance', 'desktop', 'team', 'import'];
const SIMPLE = ['login', 'signup', 'recover', 'blocked', 'team', 'log', 'trash', 'favorites', 'search', 'report', 'approvals', 'billing'] as const;
const ID = '([A-Za-z0-9_-]{1,64})';

export function parseRoute(path: string): Route {
  const p = path.replace(/\/+$/, '') || '/';
  if (p === '/' || p === '/index.html') return { kind: 'home' };
  const simple = SIMPLE.find((k) => p === '/' + k);
  if (simple) return { kind: simple };
  if (p === '/settings') return { kind: 'settings' };
  let m = new RegExp(`^/settings/([a-z]+)$`).exec(p);
  if (m && SECTIONS.includes(m[1] as Section)) return { kind: 'settings', section: m[1] as Section };
  m = new RegExp(`^/folder/${ID}(?:/item/${ID})?$`).exec(p);
  if (m) return { kind: 'project', id: m[1]!, itemId: m[2] ?? null };
  m = new RegExp(`^/group/${ID}$`).exec(p);
  if (m) return { kind: 'group', id: m[1]! };
  return { kind: 'notFound' };
}

export function routePath(r: Route): string {
  switch (r.kind) {
    case 'home':
    case 'notFound':
      return '/';
    case 'project':
      return `/folder/${r.id}${r.itemId ? `/item/${r.itemId}` : ''}`;
    case 'group':
      return `/group/${r.id}`;
    case 'settings':
      return r.section ? `/settings/${r.section}` : '/settings';
    default:
      return '/' + r.kind;
  }
}

export const isAuthRoute = (r: Route) => r.kind === 'login' || r.kind === 'signup' || r.kind === 'recover';

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') window.addEventListener('popstate', emit);

export function usePath(): string {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => location.pathname,
  );
}

export function navigate(path: string, replace = false) {
  if (location.pathname === path) return;
  if (replace) history.replaceState(null, '', path + location.search);
  else history.pushState(null, '', path);
  emit();
}

let returnTo: string | null = null;

export function goToAuth(path: string) {
  const cur = parseRoute(location.pathname);
  if (isAuthRoute(cur)) return navigate(path);
  if (cur.kind !== 'home' && cur.kind !== 'notFound' && cur.kind !== 'blocked') returnTo = location.pathname + location.search;
  navigate(path, true);
}

export function leaveAuth() {
  if (!isAuthRoute(parseRoute(location.pathname))) return;
  const to = returnTo ?? '/';
  returnTo = null;
  navigate(to, true);
}
