import { decryptBytes, encryptBytes } from './cipher.js';
import { buf, decode32, encode32, randomBytes, utf8Encoder } from './encoding.js';

const KEY_BYTES = 20;
const PREFIX = 'SK';
const ID_LENGTH = 6;
const AAD_SECRET_KEY = 'user/secret-key/v1';

const group = (raw: string) => raw.replace(/(.{4})(?=.)/g, '$1-');
const format = (bytes: Uint8Array) => `${PREFIX}-${group(encode32(bytes))}`;

export function newSecretKey(): string {
  const bytes = randomBytes(KEY_BYTES);
  try {
    return format(bytes);
  } finally {
    bytes.fill(0);
  }
}

export function secretKeyBytes(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const bytes = clean.startsWith(PREFIX) ? decode32(clean.slice(PREFIX.length), KEY_BYTES) : null;
  return bytes ?? decode32(clean, KEY_BYTES);
}

export function normalizeSecretKey(text: string): string | null {
  const bytes = secretKeyBytes(text);
  return bytes && format(bytes);
}

export async function secretKeyId(text: string): Promise<string> {
  const bytes = secretKeyBytes(text);
  if (!bytes) throw new Error('bad_secret_key');
  const base = await crypto.subtle.importKey('raw', buf(bytes), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new ArrayBuffer(32), info: buf(utf8Encoder.encode('vault/secret-key/id/v1')) },
    base,
    32,
  );
  return encode32(new Uint8Array(bits)).slice(0, ID_LENGTH);
}

export async function wrapSecretKey(userKey: CryptoKey, text: string): Promise<string> {
  const bytes = secretKeyBytes(text);
  if (!bytes) throw new Error('bad_secret_key');
  return encryptBytes(userKey, bytes, AAD_SECRET_KEY);
}

export async function unwrapSecretKey(userKey: CryptoKey, wrapped: string): Promise<string> {
  const bytes = await decryptBytes(userKey, wrapped, AAD_SECRET_KEY);
  if (bytes.length !== KEY_BYTES) throw new Error('bad_secret_key');
  return format(bytes);
}
