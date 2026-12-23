
import type { PasskeyInfo, PasskeySecret } from './passkey.js';

export type ItemType = 'login' | 'hosting' | 'ssh' | 'ftp' | 'database' | 'domain' | 'cms' | 'social' | 'card' | 'note';

export type FieldKind = 'text' | 'url' | 'password' | 'totp' | 'textarea' | 'number' | 'cardNumber' | 'expiry' | 'code';

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  secret?: boolean;
  placeholder?: string;
}

export interface Template {
  icon: string;
  fields: FieldDef[];
}

const url: FieldDef = { key: 'url', label: 'url', kind: 'url', placeholder: 'https://' };
const username: FieldDef = { key: 'username', label: 'username', kind: 'text' };
const password: FieldDef = { key: 'password', label: 'password', kind: 'password', secret: true };
const totp: FieldDef = {
  key: 'totp',
  label: 'totp',
  kind: 'totp',
  secret: true,
};
const host: FieldDef = { key: 'host', label: 'host', kind: 'text', placeholder: 'server.example.com' };

export const TEMPLATES: Record<ItemType, Template> = {
  login: { icon: 'key', fields: [url, username, password, totp] },
  hosting: {
    icon: 'server',
    fields: [{ ...url, label: 'panel' }, username, password, totp],
  },
  ssh: {
    icon: 'terminal',
    fields: [
      host,
      { key: 'port', label: 'port', kind: 'number', placeholder: '22' },
      username,
      password,
      { key: 'privateKey', label: 'privateKey', kind: 'textarea', secret: true, placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----' },
    ],
  },
  ftp: {
    icon: 'folder',
    fields: [host, { key: 'port', label: 'port', kind: 'number', placeholder: '21' }, username, password],
  },
  database: {
    icon: 'database',
    fields: [
      host,
      { key: 'port', label: 'port', kind: 'number', placeholder: '5432' },
      { key: 'database', label: 'database', kind: 'text' },
      username,
      password,
    ],
  },
  domain: {
    icon: 'globe',
    fields: [{ key: 'domain', label: 'domain', kind: 'text', placeholder: 'example.com' }, { ...url, label: 'registrar' }, username, password, totp],
  },
  cms: { icon: 'layout', fields: [{ ...url, label: 'adminUrl' }, username, password, totp] },
  social: {
    icon: 'users',
    fields: [{ ...url, placeholder: 'https://instagram.com/...' }, username, password, totp],
  },
  card: {
    icon: 'card',
    fields: [
      { key: 'cardholder', label: 'cardholder', kind: 'text', placeholder: 'TARAS SHEVCHENKO' },
      { key: 'cardNumber', label: 'cardNumber', kind: 'cardNumber', secret: true, placeholder: '0000 0000 0000 0000' },
      { key: 'expiry', label: 'expiry', kind: 'expiry', placeholder: 'MM/YY' },
      { key: 'cvv', label: 'cvv', kind: 'code', secret: true, placeholder: '•••' },
      { key: 'pin', label: 'pin', kind: 'code', secret: true, placeholder: '••••' },
      { key: 'bank', label: 'bank', kind: 'text' },
    ],
  },
  note: { icon: 'note', fields: [] },
};

export const ITEM_TYPES = Object.keys(TEMPLATES) as ItemType[];

export interface ItemMeta {
  type: ItemType;
  name: string;
  fields: Record<string, string>;
  secretKeys?: string[];
  hasNotes?: boolean;
  strength?: Record<string, 'weak' | 'fair' | 'good'>;
  tags?: string[];
  card?: { brand: string; last4: string };
  passkeys?: PasskeyInfo[];
  passkeyTag?: string;
}

export interface ItemSecret {
  fields: Record<string, string>;
  notes: string;
  passkeys?: PasskeySecret[];
}

export function splitFields(type: ItemType, values: Record<string, string>): { meta: Record<string, string>; secret: Record<string, string> } {
  const meta: Record<string, string> = {};
  const secret: Record<string, string> = {};
  for (const f of TEMPLATES[type].fields) {
    const v = (values[f.key] ?? '').trim() === '' ? '' : values[f.key]!;
    if (!v) continue;
    (f.secret ? secret : meta)[f.key] = v;
  }
  return { meta, secret };
}

export function itemUrl(meta: ItemMeta): string {
  return meta.fields.url || (meta.fields.domain ? `https://${meta.fields.domain}` : '') || meta.fields.host || '';
}

export function itemSubtitle(meta: ItemMeta): string {
  if (meta.type === 'card') return meta.card ? `•••• ${meta.card.last4}` : meta.fields.bank || meta.fields.cardholder || '';
  return meta.fields.username || meta.fields.domain || meta.fields.host || meta.fields.url || '';
}
