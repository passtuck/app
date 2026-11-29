import { createContext } from 'react';
import { apiBase } from './api';
import { safeHttpUrl } from './hooks';

export const IconContext = createContext<{ token: string | null }>({ token: null });

const pending = new Map<string, Promise<string | null>>();
export const resolvedIcons = new Map<string, string | null>();

export function iconDomain(url: string): string | null {
  const href = url ? safeHttpUrl(url) : null;
  if (!href) return null;
  const host = new URL(href).hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return null;
  return host;
}

export function loadIcon(domain: string, token: string): Promise<string | null> {
  let p = pending.get(domain);
  if (!p) {
    p = fetch(`${apiBase()}/api/icon/${encodeURIComponent(domain)}`, { headers: { authorization: `Bearer ${token}` } })
      .then(async (res) => (res.ok ? URL.createObjectURL(await res.blob()) : null))
      .then((url) => {
        resolvedIcons.set(domain, url);
        return url;
      })
      .catch(() => {
        pending.delete(domain);
        return null;
      });
    pending.set(domain, p);
  }
  return p;
}

export function clearIcons() {
  for (const url of resolvedIcons.values()) if (url) URL.revokeObjectURL(url);
  resolvedIcons.clear();
  pending.clear();
}

const KEY = 'passtuck.showSiteIcons';

export function getShowIcons(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveShowIcons(value: boolean) {
  try {
    localStorage.setItem(KEY, value ? '1' : '0');
  } catch {
  }
}
