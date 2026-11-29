import { useSyncExternalStore } from 'react';
import type { FieldDef, ItemType } from '../core/index.js';
import { en } from './en';
import { uk } from './uk';

export type Locale = 'uk' | 'en';
export type Key = keyof typeof uk;
export type Dict = Record<Key, string>;
type Params = Record<string, string | number>;

export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'uk', label: 'Українська' },
  { id: 'en', label: 'English' },
];

const DICTS: Record<Locale, Dict> = { uk, en };
const TAGS: Record<Locale, string> = { uk: 'uk-UA', en: 'en-GB' };
const STORAGE_KEY = 'passtuck.locale';

export const isLocale = (v: unknown): v is Locale => v === 'uk' || v === 'en';

function detect(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {}
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'uk';
}

let current: Locale = detect();
const listeners = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = current;

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  document.documentElement.lang = locale;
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
export const fmtDate = (v: string | number | Date) => new Date(v).toLocaleDateString(TAGS[current], { dateStyle: 'medium' });
