import { useSyncExternalStore } from 'react';
import type { FieldDef, ItemType } from '../core/index.js';
import { en } from './en';
import { ru } from './ru';
import { uk } from './uk';

export type Locale = 'uk' | 'en' | 'ru';
export type Key = keyof typeof uk;
export type Dict = Record<Key, string>;
type Params = Record<string, string | number>;

export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'uk', label: 'Українська' },
  { id: 'en', label: 'English' },
  { id: 'ru', label: 'Русский' },
];

const DICTS: Record<Locale, Dict> = { uk, en, ru };
const TAGS: Record<Locale, string> = { uk: 'uk-UA', en: 'en-GB', ru: 'ru-RU' };
const STORAGE_KEY = 'passtuck.locale';
const SITE_SEEN_KEY = 'passtuck.siteLang';

export const isLocale = (v: unknown): v is Locale => v === 'uk' || v === 'en' || v === 'ru';

function linkLang(): Locale | null {
  const url = new URL(location.href);
  const v = url.searchParams.get('lang');
  if (!isLocale(v)) return null;
  url.searchParams.delete('lang');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  return v;
}

function siteLang(): Locale | null {
  if (typeof document === 'undefined') return null;
  const link = linkLang();
  if (link) return link;
  const v = document.cookie.match(/(?:^|;\s*)passtuck_site_lang=([^;]+)/)?.[1];
  if (!isLocale(v)) return null;
  try {
    if (localStorage.getItem(SITE_SEEN_KEY) === v) return null;
    localStorage.setItem(SITE_SEEN_KEY, v);
  } catch {}
  return v;
}

const fromSite = siteLang();

export const localeFromSite = (): boolean => fromSite !== null;

function detect(): Locale {
  if (fromSite) return fromSite;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {}
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang.toLowerCase().split('-')[0];
    if (base === 'uk' || base === 'en') return base;
  }
  return 'uk';
}

let current: Locale = detect();
if (fromSite) {
  try {
    localStorage.setItem(STORAGE_KEY, fromSite);
  } catch {}
}
const listeners = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = current;
if (typeof window !== 'undefined') window.desktop?.setLocale?.(current);

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  document.documentElement.lang = locale;
  window.desktop?.setLocale?.(locale);
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale);
}

function format(s: string, params?: Params): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function t(key: Key, params?: Params): string {
  return format(DICTS[current][key] ?? uk[key], params);
}

type PluralBase = Key extends infer K ? (K extends `${infer B}_other` ? B : never) : never;

export function tp(base: PluralBase, count: number, params?: Params): string {
  const rule = new Intl.PluralRules(TAGS[current]).select(count);
  const dict = DICTS[current] as Record<string, string>;
  const s = dict[`${base}_${rule}`] ?? dict[`${base}_other`]!;
  return format(s, { count, ...params });
}

export const typeLabel = (type: ItemType) => t(`type.${type}` as Key);
export const fieldLabel = (f: FieldDef) => t(`field.${f.label}` as Key);
export const fieldPlaceholder = (f: FieldDef) => (DICTS[current] as Record<string, string>)[`ph.${f.label}`] ?? f.placeholder;
export const namePlaceholder = (type: ItemType) => t(`ph.name.${type}` as Key);

export const fmtDateTime = (v: string | number | Date) =>
  new Date(v).toLocaleString(TAGS[current], { dateStyle: 'medium', timeStyle: 'short' });
export const fmtTime = (v: string | number | Date) => new Date(v).toLocaleTimeString(TAGS[current], { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (v: string | number | Date) => new Date(v).toLocaleDateString(TAGS[current], { dateStyle: 'medium' });
