import { buf, fromB64, randomBytes, toB64, utf8Encoder } from './encoding.js';

const VERSION = 'v1';

export async function encryptBytes(key: CryptoKey, data: Uint8Array, aad: string): Promise<string> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: buf(iv), additionalData: buf(utf8Encoder.encode(aad)) },
    key,
    buf(data),
  );
  return `${VERSION}.${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
}

export async function decryptBytes(key: CryptoKey, payload: string, aad: string): Promise<Uint8Array> {
  const [version, ivB64, ctB64, extra] = payload.split('.');
  if (version !== VERSION || !ivB64 || !ctB64 || extra !== undefined) {
    throw new Error('Unsupported ciphertext format');
  }
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: buf(fromB64(ivB64)), additionalData: buf(utf8Encoder.encode(aad)) },
    key,
    buf(fromB64(ctB64)),
  );
  return new Uint8Array(pt);
}

export async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', buf(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
