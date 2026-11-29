import { decryptBytes, encryptBytes } from './cipher.js';
import { buf, randomBytes, toB64, utf8Encoder } from './encoding.js';
import { DEFAULT_KDF, type KdfParams } from './kdf.js';
import { deriveLogin } from './account.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';
const AAD_RECOVERY = 'user/key/recovery/v1';
const AAD_USER_KEY = 'user/key/v1';
const KEY_BYTES = 20;

function encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function decode(text: string): Uint8Array | null {
  const clean = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V');
  if (clean.length !== Math.ceil((KEY_BYTES * 8) / 5)) return null;
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return out.length === KEY_BYTES ? new Uint8Array(out) : null;
}

export function formatRecoveryKey(raw: string): string {
  return raw.replace(/(.{4})(?=.)/g, '$1-');
}

export function isRecoveryKey(text: string): boolean {
  return decode(text) !== null;
}

async function derive(secret: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', buf(secret), 'HKDF', false, ['deriveKey', 'deriveBits']);
  const salt = new ArrayBuffer(32);
  const encKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: buf(utf8Encoder.encode('vault/recovery/enc/v1')) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const authBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: buf(utf8Encoder.encode('vault/recovery/auth/v1')) },
    base,
    256,
  );
  return { encKey, recoveryAuth: toB64(new Uint8Array(authBits)) };
}

export interface RecoveryKit {
  code: string;
  recoveryAuth: string;
  recoveryKey: string;
}

export async function createRecoveryKit(rawUserKey: Uint8Array): Promise<RecoveryKit> {
  const secret = randomBytes(KEY_BYTES);
  try {
    const { encKey, recoveryAuth } = await derive(secret);
    return {
      code: formatRecoveryKey(encode(secret)),
      recoveryAuth,
      recoveryKey: await encryptBytes(encKey, rawUserKey, AAD_RECOVERY),
    };
  } finally {
    secret.fill(0);
  }
}

export async function recoveryAuthFor(code: string): Promise<string> {
  const secret = decode(code);
  if (!secret) throw new Error('bad_recovery_key');
  return (await derive(secret)).recoveryAuth;
}

export async function openRecovery(code: string, recoveryKey: string): Promise<Uint8Array> {
  const secret = decode(code);
  if (!secret) throw new Error('bad_recovery_key');
  const { encKey } = await derive(secret);
  return decryptBytes(encKey, recoveryKey, AAD_RECOVERY);
}

export async function protectUserKey(password: string, rawUserKey: Uint8Array, kdf: KdfParams = DEFAULT_KDF) {
  const salt = toB64(randomBytes(16));
  const { encKey, authHash } = await deriveLogin(password, salt, kdf);
  return { salt, kdf, authHash, protectedKey: await encryptBytes(encKey, rawUserKey, AAD_USER_KEY) };
}

export interface PasstuckExportItem {
  type: string;
  name: string;
  folder: string | null;
  fields: Record<string, string>;
  notes: string;
  tags?: string[];
  favorite?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PasstuckExport {
  format: 'passtuck';
  version: 1;
  exportedAt: string;
  team: string;
  items: PasstuckExportItem[];
}

export interface PasstuckEncryptedExport {
  format: 'passtuck';
  version: 1;
  encrypted: true;
  kdf: KdfParams;
  salt: string;
  data: string;
}

const AAD_EXPORT = 'export/v1';

export async function encryptExport(data: PasstuckExport, password: string, kdf: KdfParams = DEFAULT_KDF): Promise<PasstuckEncryptedExport> {
  const salt = toB64(randomBytes(16));
  const { encKey } = await deriveLogin(password, salt, kdf);
  return {
    format: 'passtuck',
    version: 1,
    encrypted: true,
    kdf,
    salt,
    data: await encryptBytes(encKey, utf8Encoder.encode(JSON.stringify(data)), AAD_EXPORT),
  };
}

export async function decryptExport(file: PasstuckEncryptedExport, password: string): Promise<PasstuckExport> {
  const { encKey } = await deriveLogin(password, file.salt, file.kdf);
  const bytes = await decryptBytes(encKey, file.data, AAD_EXPORT);
  return JSON.parse(new TextDecoder().decode(bytes)) as PasstuckExport;
}
