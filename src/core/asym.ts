import { decryptBytes, encryptBytes } from './cipher.js';
import { buf, fromB64, randomBytes, toB64, utf8Encoder } from './encoding.js';

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
const AAD_PRIVATE_KEY = 'user/private-key/v1';
const SEAL_VERSION = 's1';

export interface UserKeys {
  publicKey: string;
  protectedPrivateKey: string;
  privateKey: CryptoKey;
}

export async function generateUserKeys(userKey: CryptoKey): Promise<UserKeys> {
  const pair = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  try {
    const protectedPrivateKey = await encryptBytes(userKey, pkcs8, AAD_PRIVATE_KEY);
    const privateKey = await importPrivateKey(pkcs8);
    return { publicKey: toB64(spki), protectedPrivateKey, privateKey };
  } finally {
    pkcs8.fill(0);
  }
}

export async function exportPrivateKeyPkcs8(userKey: CryptoKey, protectedPrivateKey: string): Promise<Uint8Array> {
  return decryptBytes(userKey, protectedPrivateKey, AAD_PRIVATE_KEY);
}

export async function unlockPrivateKey(userKey: CryptoKey, protectedPrivateKey: string): Promise<CryptoKey> {
  const pkcs8 = await decryptBytes(userKey, protectedPrivateKey, AAD_PRIVATE_KEY);
  try {
    return await importPrivateKey(pkcs8);
  } finally {
    pkcs8.fill(0);
  }
}

export async function generateKeyPair(): Promise<{ publicKey: string; privateKeyPkcs8: Uint8Array }> {
  const pair = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    publicKey: toB64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey))),
    privateKeyPkcs8: new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  };
}

export function importPrivateKey(pkcs8: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('pkcs8', buf(pkcs8), CURVE, false, ['deriveBits']);
}

function importPublicKey(spkiB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('spki', buf(fromB64(spkiB64)), CURVE, true, []);
}

async function sealKey(priv: CryptoKey, pub: CryptoKey, ephRaw: Uint8Array, aad: string, usage: KeyUsage) {
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const hkdf = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: buf(ephRaw), info: buf(utf8Encoder.encode(`passtuck/seal/v1|${aad}`)) },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

export async function seal(recipientPublicKey: string, data: Uint8Array, aad: string): Promise<string> {
  const recipient = await importPublicKey(recipientPublicKey);
  const eph = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  const ephRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const key = await sealKey(eph.privateKey, recipient, ephRaw, aad, 'encrypt');
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: buf(iv), additionalData: buf(utf8Encoder.encode(aad)) },
    key,
    buf(data),
  );
  return `${SEAL_VERSION}.${toB64(ephRaw)}.${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
}

export async function unseal(privateKey: CryptoKey, sealed: string, aad: string): Promise<Uint8Array> {
  const [version, ephB64, ivB64, ctB64, extra] = sealed.split('.');
  if (version !== SEAL_VERSION || !ephB64 || !ivB64 || !ctB64 || extra !== undefined) {
    throw new Error('Unsupported sealed format');
  }
  const ephRaw = fromB64(ephB64);
  const ephPub = await crypto.subtle.importKey('raw', buf(ephRaw), CURVE, false, []);
  const key = await sealKey(privateKey, ephPub, ephRaw, aad, 'decrypt');
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: buf(fromB64(ivB64)), additionalData: buf(utf8Encoder.encode(aad)) },
    key,
    buf(fromB64(ctB64)),
  );
  return new Uint8Array(pt);
}

export async function fingerprint(publicKey: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(fromB64(publicKey))));
  const hex = [...hash.subarray(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.toUpperCase().match(/.{4}/g)!.join(' ');
}
