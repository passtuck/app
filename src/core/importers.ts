import { parsePasskeys, type ExportedPasskey } from './passkey.js';
import type { ItemType } from './templates.js';
import { ITEM_TYPES } from './templates.js';
import { formatCardNumber, normalizeExpiry } from './card.js';
import { decryptExport, type PasstuckEncryptedExport, type PasstuckExport } from './recovery.js';

export interface ImportedItem {
  type: ItemType;
  name: string;
  fields: Record<string, string>;
  notes: string;
  folder: string | null;
  tags?: string[];
  passkeys?: ExportedPasskey[];
  favorite?: boolean;
}

export type ImportSource =
  | 'bitwarden'
  | '1password'
  | 'lastpass'
  | 'chrome'
  | 'firefox'
  | 'proton'
  | 'keepass'
  | 'dashlane'
  | 'passtuck'
  | 'csv';

export interface ImportResult {
  source: ImportSource;
  items: ImportedItem[];
  skipped: number;
}

export class ImportError extends Error {
  constructor(readonly code: 'unknown_format' | 'encrypted_export' | 'empty' | 'bad_file' | 'password_required' | 'bad_password') {
    super(code);
  }
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  let commas = 0;
  let semicolons = 0;
  for (let i = 0, inQuotes = false; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (inQuotes) continue;
    else if (ch === '\n' || ch === '\r') break;
    else if (ch === ',') commas++;
    else if (ch === ';') semicolons++;
  }
  const delimiter = semicolons > commas ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const SYNONYMS: Record<string, string[]> = {
  name: ['name', 'title', 'item name', 'account', 'entry'],
  url: ['url', 'login_uri', 'website', 'web site', 'uri', 'urls', 'login url', 'address'],
  username: ['username', 'login_username', 'login', 'user', 'user name', 'email', 'login name', 'username1'],
  password: ['password', 'login_password', 'pass'],
  totp: ['totp', 'login_totp', 'otpauth', 'otp', 'otpsecret', 'one-time password', '2fa', 'otp secret', 'totp secret'],
  notes: ['notes', 'note', 'extra', 'comments', 'comment', 'description'],
  folder: ['folder', 'grouping', 'group', 'vault', 'collection', 'collections'],
  type: ['type', 'item type', 'kind'],
  fields: ['fields', 'custom fields'],
};

function headerIndex(header: string[]) {
  const norm = header.map((h) => h.trim().toLowerCase());
  const idx: Record<string, number> = {};
  for (const [key, names] of Object.entries(SYNONYMS)) {
    const i = norm.findIndex((h) => names.includes(h));
    if (i >= 0) idx[key] = i;
  }
  return { idx, norm };
}

function detectCsvSource(norm: string[]): ImportSource {
  const has = (...cols: string[]) => cols.every((c) => norm.includes(c));
  if (has('login_uri', 'login_username', 'login_password')) return 'bitwarden';
  if (has('grouping', 'extra')) return 'lastpass';
  if (has('httprealm', 'formactionorigin')) return 'firefox';
  if (has('vault', 'createtime') || has('vault', 'modifytime')) return 'proton';
  if (has('otpsecret', 'category') || has('username2', 'title')) return 'dashlane';
  if (has('group', 'title', 'username', 'password')) return 'keepass';
  if (has('otpauth') || has('title', 'url', 'username', 'password', 'notes', 'otpauth')) return '1password';
  if (has('name', 'url', 'username', 'password') && norm.length <= 5) return 'chrome';
  return 'csv';
}

export function hostName(url: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function finalize(raw: { name?: string; url?: string; username?: string; password?: string; totp?: string; notes?: string; folder?: string | null; type?: string; extra?: string[] }): ImportedItem | null {
  const url = (raw.url ?? '').trim();
  const username = (raw.username ?? '').trim();
  const password = raw.password ?? '';
  const totp = (raw.totp ?? '').trim();
  const extra = (raw.extra ?? []).filter((x) => x.trim() !== '');
  const notes = [raw.notes ?? '', extra.length ? extra.join('\n') : ''].filter((x) => x.trim() !== '').join('\n\n');
  const kind = (raw.type ?? '').toLowerCase();
  const isNote = kind === 'note' || kind === 'securenote' || kind === 'secure note' || url === 'http://sn' || (!url && !username && !password && !totp);
  const name = (raw.name ?? '').trim() || hostName(url) || username || (isNote ? notes.split('\n')[0]!.slice(0, 60) : '');
  if (!name && !notes) return null;
  if (isNote) return { type: 'note', name: name || 'Note', fields: {}, notes, folder: raw.folder?.trim() || null };
  const fields: Record<string, string> = {};
  if (url) fields.url = url;
  if (username) fields.username = username;
  if (password) fields.password = password;
  if (totp) fields.totp = totp;
  return { type: 'login', name: name || 'Login', fields, notes, folder: raw.folder?.trim() || null };
}

export function importCsv(text: string): ImportResult {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new ImportError('empty');
  const { idx, norm } = headerIndex(rows[0]!);
  if (idx.password === undefined && idx.url === undefined && idx.notes === undefined) throw new ImportError('unknown_format');
  const source = detectCsvSource(norm);
  const items: ImportedItem[] = [];
  let skipped = 0;
  const get = (r: string[], key: string) => (idx[key] !== undefined ? (r[idx[key]!] ?? '') : '');
  const used = new Set(Object.values(idx));
  for (const r of rows.slice(1)) {
    const extra: string[] = [];
    const fieldsCol = get(r, 'fields');
    if (fieldsCol.trim()) extra.push(fieldsCol.trim());
    if (source === 'dashlane') {
      for (const col of ['username2', 'username3']) {
        const i = norm.indexOf(col);
        if (i >= 0 && r[i]?.trim()) extra.push(`${col}: ${r[i]!.trim()}`);
      }
    }
    if (source === 'csv') {
      norm.forEach((h, i) => {
        if (!used.has(i) && r[i]?.trim()) extra.push(`${rows[0]![i]!.trim()}: ${r[i]!.trim()}`);
      });
    }
    let folder: string | null = get(r, 'folder') || null;
    if (source === 'lastpass' && folder) folder = folder.split('\\').join('/');
    const item = finalize({
      name: get(r, 'name'),
      url: get(r, 'url'),
      username: get(r, 'username') || (source === 'proton' ? (r[norm.indexOf('email')] ?? '') : ''),
      password: get(r, 'password'),
      totp: get(r, 'totp'),
      notes: get(r, 'notes'),
      folder,
      type: get(r, 'type'),
      extra,
    });
    if (item) items.push(item);
    else skipped++;
  }
  return { source, items, skipped };
}

interface BwField {
  name?: string;
  value?: string | null;
}
interface BwItem {
  type: number;
  name?: string;
  notes?: string | null;
  folderId?: string | null;
  collectionIds?: string[] | null;
  login?: { username?: string | null; password?: string | null; totp?: string | null; uris?: { uri?: string | null }[] | null } | null;
  card?: Record<string, string | null> | null;
  identity?: Record<string, string | null> | null;
  sshKey?: { privateKey?: string | null; publicKey?: string | null } | null;
  fields?: BwField[] | null;
}

function describe(obj: Record<string, string | null | undefined> | null | undefined): string[] {
  if (!obj) return [];
  return Object.entries(obj)
    .filter(([, v]) => typeof v === 'string' && v.trim() !== '')
    .map(([k, v]) => `${k}: ${v}`);
}

export function importBitwardenJson(data: {
  encrypted?: boolean;
  folders?: { id: string; name: string }[];
  collections?: { id: string; name: string }[];
  items?: BwItem[];
}): ImportResult {
  if (data.encrypted) throw new ImportError('encrypted_export');
  if (!Array.isArray(data.items)) throw new ImportError('unknown_format');
  const folders = new Map((data.folders ?? []).map((f) => [f.id, f.name]));
  const collections = new Map((data.collections ?? []).map((c) => [c.id, c.name]));
  const items: ImportedItem[] = [];
  let skipped = 0;
  for (const it of data.items) {
    const folder = (it.folderId && folders.get(it.folderId)) || (it.collectionIds?.[0] && collections.get(it.collectionIds[0])) || null;
    const extra = (it.fields ?? []).filter((f) => f.value).map((f) => `${f.name ?? ''}: ${f.value}`);
    if (it.type === 5 && it.sshKey) {
      items.push({
        type: 'ssh',
        name: it.name || 'SSH',
        fields: { ...(it.sshKey.privateKey ? { privateKey: it.sshKey.privateKey } : {}) },
        notes: [it.notes ?? '', it.sshKey.publicKey ? `public key: ${it.sshKey.publicKey}` : '', ...extra].filter(Boolean).join('\n\n'),
        folder,
      });
      continue;
    }
    if (it.type === 3 && it.card) {
      const c = it.card;
      const fields: Record<string, string> = {};
      if (c.cardholderName) fields.cardholder = c.cardholderName;
      if (c.number) fields.cardNumber = formatCardNumber(c.number);
      const expiry = normalizeExpiry(c.expMonth, c.expYear);
      if (expiry) fields.expiry = expiry;
      if (c.code) fields.cvv = c.code;
      items.push({ type: 'card', name: it.name || 'Card', fields, notes: [it.notes ?? '', ...extra].filter(Boolean).join('\n'), folder });
      continue;
    }
    if (it.type === 3 || it.type === 4) {
      const details = describe(it.type === 3 ? it.card : it.identity);
      items.push({ type: 'note', name: it.name || 'Note', fields: {}, notes: [it.notes ?? '', ...details, ...extra].filter(Boolean).join('\n'), folder });
      continue;
    }
    const item = finalize({
      name: it.name,
      url: it.login?.uris?.find((u) => u.uri)?.uri ?? '',
      username: it.login?.username ?? '',
      password: it.login?.password ?? '',
      totp: it.login?.totp ?? '',
      notes: it.notes ?? '',
      folder,
      type: it.type === 2 ? 'note' : 'login',
      extra: [...(it.login?.uris ?? []).slice(1).map((u) => (u.uri ? `url: ${u.uri}` : '')), ...extra],
    });
    if (item) items.push(item);
    else skipped++;
  }
  return { source: 'bitwarden', items, skipped };
}

interface OpField {
  title?: string;
  id?: string;
  value?: Record<string, unknown>;
}
interface OpItem {
  state?: string;
  categoryUuid?: string;
  overview?: { title?: string; url?: string; urls?: { url?: string }[] };
  details?: {
    loginFields?: { designation?: string; value?: string; name?: string }[];
    notesPlain?: string;
    password?: string;
    sections?: { title?: string; fields?: OpField[] }[];
  };
}

function opValue(v: Record<string, unknown> | undefined): { kind: string; text: string } | null {
  if (!v) return null;
  const [kind, raw] = Object.entries(v)[0] ?? [];
  if (!kind || raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'string' || typeof raw === 'number') return { kind, text: String(raw) };
  return null;
}

export function import1pux(data: { accounts?: { vaults?: { attrs?: { name?: string }; items?: OpItem[] }[] }[] }): ImportResult {
  if (!Array.isArray(data.accounts)) throw new ImportError('unknown_format');
  const items: ImportedItem[] = [];
  let skipped = 0;
  for (const acc of data.accounts) {
    for (const vault of acc.vaults ?? []) {
      const folder = vault.attrs?.name ?? null;
      for (const it of vault.items ?? []) {
        if (it.state === 'archived') {
          skipped++;
          continue;
        }
        if (it.categoryUuid === '002') {
          const fields: Record<string, string> = {};
          const extra: string[] = [];
          for (const sec of it.details?.sections ?? []) {
            for (const f of sec.fields ?? []) {
              const v = opValue(f.value);
              if (!v) continue;
              const id = (f.id ?? '').toLowerCase();
              if (id === 'cardholder') fields.cardholder = v.text;
              else if (id === 'ccnum') fields.cardNumber = formatCardNumber(v.text);
              else if (id === 'cvv') fields.cvv = v.text;
              else if (id === 'pin') fields.pin = v.text;
              else if (id === 'bank') fields.bank = v.text;
              else if (id === 'expiry' && /^\d{6}$/.test(v.text)) fields.expiry = normalizeExpiry(v.text.slice(4), v.text.slice(0, 4));
              else if (id !== 'type') extra.push(`${f.title || f.id || sec.title || ''}: ${v.text}`);
            }
          }
          items.push({
            type: 'card',
            name: it.overview?.title || 'Card',
            fields,
            notes: [it.details?.notesPlain ?? '', ...extra].filter(Boolean).join('\n'),
            folder,
          });
          continue;
        }
        const login = it.details?.loginFields ?? [];
        let username = login.find((f) => f.designation === 'username')?.value ?? '';
        let password = login.find((f) => f.designation === 'password')?.value ?? it.details?.password ?? '';
        let totp = '';
        let url = it.overview?.url ?? it.overview?.urls?.[0]?.url ?? '';
        const extra: string[] = [];
        for (const sec of it.details?.sections ?? []) {
          for (const f of sec.fields ?? []) {
            const v = opValue(f.value);
            if (!v) continue;
            const title = (f.title ?? f.id ?? '').toLowerCase();
            if (v.kind === 'totp' && !totp) totp = v.text;
            else if (!username && (title === 'username' || title === 'email' || title === 'user')) username = v.text;
            else if (!password && v.kind === 'concealed' && (title === 'password' || title === '')) password = v.text;
            else if (!url && (v.kind === 'url' || title === 'url' || title === 'website' || title === 'server')) url = v.text;
            else extra.push(`${f.title || f.id || sec.title || ''}: ${v.text}`);
          }
        }
        const item = finalize({
          name: it.overview?.title,
          url,
          username,
          password,
          totp,
          notes: it.details?.notesPlain ?? '',
          folder,
          type: it.categoryUuid === '003' ? 'note' : 'login',
          extra,
        });
        if (item) items.push(item);
        else skipped++;
      }
    }
  }
  return { source: '1password', items, skipped };
}

interface ProtonItem {
  state?: number;
  data?: {
    type?: string;
    metadata?: { name?: string; note?: string };
    content?: { itemEmail?: string; itemUsername?: string; username?: string; password?: string; urls?: string[]; totpUri?: string };
    extraFields?: { fieldName?: string; data?: { content?: string } }[];
  };
}

export function importProtonJson(data: { vaults?: Record<string, { name?: string; items?: ProtonItem[] }> }): ImportResult {
  if (!data.vaults || typeof data.vaults !== 'object') throw new ImportError('unknown_format');
  const items: ImportedItem[] = [];
  let skipped = 0;
  for (const vault of Object.values(data.vaults)) {
    for (const it of vault.items ?? []) {
      const d = it.data;
      if (!d || it.state === 2) {
        skipped++;
        continue;
      }
      const c = d.content ?? {};
      const item = finalize({
        name: d.metadata?.name,
        url: c.urls?.[0] ?? '',
        username: c.itemUsername || c.username || c.itemEmail || '',
        password: c.password ?? '',
        totp: c.totpUri ?? '',
        notes: d.metadata?.note ?? '',
        folder: vault.name ?? null,
        type: d.type === 'note' ? 'note' : 'login',
        extra: [
          ...(c.itemEmail && (c.itemUsername || c.username) ? [`email: ${c.itemEmail}`] : []),
          ...(d.extraFields ?? []).map((f) => (f.data?.content ? `${f.fieldName ?? ''}: ${f.data.content}` : '')),
        ],
      });
      if (item) items.push(item);
      else skipped++;
    }
  }
  return { source: 'proton', items, skipped };
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(bytes: Uint8Array): Promise<Map<string, () => Promise<Uint8Array>>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ImportError('bad_file');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out = new Map<string, () => Promise<Uint8Array>>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new ImportError('bad_file');
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    out.set(name, async () => {
      const lNameLen = view.getUint16(local + 26, true);
      const lExtraLen = view.getUint16(local + 28, true);
      const start = local + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(start, start + size);
      if (method === 0) return raw;
      if (method === 8) return inflateRaw(raw);
      throw new ImportError('bad_file');
    });
  }
  return out;
}

function importJsonText(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ImportError('bad_file');
  }
  const d = data as Record<string, unknown>;
  if (d && typeof d === 'object') {
    if ('accounts' in d) return import1pux(d as Parameters<typeof import1pux>[0]);
    if ('vaults' in d) return importProtonJson(d as Parameters<typeof importProtonJson>[0]);
    if ('items' in d || 'encrypted' in d) return importBitwardenJson(d as Parameters<typeof importBitwardenJson>[0]);
  }
  throw new ImportError('unknown_format');
}

function importPasstuck(data: PasstuckExport): ImportResult {
  const types = new Set<string>(ITEM_TYPES);
  const items: ImportedItem[] = [];
  let skipped = 0;
  for (const it of data.items ?? []) {
    if (!it || typeof it.name !== 'string' || !types.has(it.type)) {
      skipped++;
      continue;
    }
    items.push({
      type: it.type as ItemType,
      name: it.name,
      fields: Object.fromEntries(Object.entries(it.fields ?? {}).filter(([, v]) => typeof v === 'string')),
      notes: typeof it.notes === 'string' ? it.notes : '',
      folder: typeof it.folder === 'string' && it.folder ? it.folder : null,
      tags: Array.isArray(it.tags) ? it.tags.filter((t): t is string => typeof t === 'string') : undefined,
      ...(it.passkeys ? { passkeys: parsePasskeys(it.passkeys) } : {}),
      favorite: it.favorite === true,
    });
  }
  return { source: 'passtuck', items, skipped };
}

async function maybePasstuck(text: string, password?: string): Promise<ImportResult | null> {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
  if (!d || typeof d !== 'object' || d.format !== 'passtuck') return null;
  if (d.encrypted) {
    if (!password) throw new ImportError('password_required');
    try {
      return importPasstuck(await decryptExport(d as unknown as PasstuckEncryptedExport, password));
    } catch {
      throw new ImportError('bad_password');
    }
  }
  return importPasstuck(d as unknown as PasstuckExport);
}

export async function importFile(name: string, bytes: Uint8Array, password?: string): Promise<ImportResult> {
  try {
    return await parseImport(name, bytes, password);
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError('bad_file');
  }
}

async function parseImport(name: string, bytes: Uint8Array, password?: string): Promise<ImportResult> {
  const lower = name.toLowerCase();
  const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  let result: ImportResult;
  if (isZip) {
    const files = await readZip(bytes);
    const entry = [...files.keys()].find((k) => /(^|\/)export\.data$/.test(k)) ?? [...files.keys()].find((k) => /(^|\/)data\.json$/.test(k)) ?? [...files.keys()].find((k) => k.endsWith('.json')) ?? [...files.keys()].find((k) => k.endsWith('.csv'));
    if (!entry) throw new ImportError('unknown_format');
    const text = new TextDecoder().decode(await files.get(entry)!());
    result = entry.endsWith('.csv') ? importCsv(text) : importJsonText(text);
  } else {
    const text = new TextDecoder().decode(bytes);
    const own = await maybePasstuck(text, password);
    if (own) {
      if (!own.items.length) throw new ImportError('empty');
      return own;
    }
    result = lower.endsWith('.json') || /^\s*[{[]/.test(text) ? importJsonText(text) : importCsv(text);
  }
  if (!result.items.length) throw new ImportError('empty');
  return result;
}
