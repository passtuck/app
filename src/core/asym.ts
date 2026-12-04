import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { decryptBytes, encryptBytes } from './cipher.js';
import { buf, fromB64, randomBytes, toB64, utf8Encoder } from './encoding.js';

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
const AAD_PRIVATE_KEY = 'user/private-key/v1';
const SEAL_V1 = 's1';
const SEAL_V2 = 's2';
const HYBRID_PREFIX = 'h1';
const BLOB_MAGIC = [0x50, 0x51, 0x01] as const;
const PQ_SEED_LEN = 64;

export interface PrivateKey {
  ec: CryptoKey;
  pq: Uint8Array | null;
}

export interface UserKeys {
  publicKey: string;
  protectedPrivateKey: string;
  privateKey: PrivateKey;
}

interface ParsedPublicKey {
  spki: Uint8Array;
  pq: Uint8Array | null;
}

export function isHybridPublicKey(publicKey: string): boolean {
  return publicKey.startsWith(`${HYBRID_PREFIX}.`);
}

function parsePublicKey(publicKey: string): ParsedPublicKey {
  if (!isHybridPublicKey(publicKey)) return { spki: fromB64(publicKey), pq: null };
  const [, spkiB64, pqB64, extra] = publicKey.split('.');
  if (!spkiB64 || !pqB64 || extra !== undefined) throw new Error('Unsupported public key format');
  const pq = fromB64(pqB64);
  if (pq.length !== ml_kem768.lengths.publicKey) throw new Error('Unsupported public key format');
  return { spki: fromB64(spkiB64), pq };
}

const hybridPublicKey = (spki: Uint8Array, pq: Uint8Array) => `${HYBRID_PREFIX}.${toB64(spki)}.${toB64(pq)}`;

function packBlob(pkcs8: Uint8Array, seed: Uint8Array): Uint8Array {
  const out = new Uint8Array(BLOB_MAGIC.length + 2 + pkcs8.length + seed.length);
  out.set(BLOB_MAGIC, 0);
  out[3] = pkcs8.length >> 8;
  out[4] = pkcs8.length & 0xff;
  out.set(pkcs8, 5);
  out.set(seed, 5 + pkcs8.length);
  return out;
}

function unpackBlob(blob: Uint8Array): { pkcs8: Uint8Array; seed: Uint8Array | null } {
  if (!BLOB_MAGIC.every((b, i) => blob[i] === b)) return { pkcs8: blob, seed: null };
  const len = (blob[3]! << 8) | blob[4]!;
  const pkcs8 = blob.subarray(5, 5 + len);
  const seed = blob.subarray(5 + len);
  if (pkcs8.length !== len || seed.length !== PQ_SEED_LEN) throw new Error('Unsupported private key format');
  return { pkcs8, seed };
}

async function newEcPair() {
  const pair = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    spki: new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)),
    pkcs8: new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  };
}

export async function generateUserKeys(userKey: CryptoKey): Promise<UserKeys> {
  const { spki, pkcs8 } = await newEcPair();
  const seed = randomBytes(PQ_SEED_LEN);
  const blob = packBlob(pkcs8, seed);
  try {
    const { publicKey: pqPub } = ml_kem768.keygen(seed);
    const protectedPrivateKey = await encryptBytes(userKey, blob, AAD_PRIVATE_KEY);
    const privateKey = await importPrivateKey(blob);
    return { publicKey: hybridPublicKey(spki, pqPub), protectedPrivateKey, privateKey };
  } finally {
    pkcs8.fill(0);
    seed.fill(0);
    blob.fill(0);
  }
}

export async function upgradeUserKeys(
  userKey: CryptoKey,
  publicKey: string,
  protectedPrivateKey: string,
): Promise<UserKeys | null> {
  if (isHybridPublicKey(publicKey)) return null;
  const old = await decryptBytes(userKey, protectedPrivateKey, AAD_PRIVATE_KEY);
  const { pkcs8, seed: existing } = unpackBlob(old);
  if (existing) {
    old.fill(0);
    return null;
  }
  const seed = randomBytes(PQ_SEED_LEN);
  const blob = packBlob(pkcs8, seed);
  try {
    const { publicKey: pqPub } = ml_kem768.keygen(seed);
    return {
      publicKey: hybridPublicKey(fromB64(publicKey), pqPub),
      protectedPrivateKey: await encryptBytes(userKey, blob, AAD_PRIVATE_KEY),
      privateKey: await importPrivateKey(blob),
    };
  } finally {
    old.fill(0);
    seed.fill(0);
    blob.fill(0);
  }
}

export async function exportPrivateKeyPkcs8(userKey: CryptoKey, protectedPrivateKey: string): Promise<Uint8Array> {
  return decryptBytes(userKey, protectedPrivateKey, AAD_PRIVATE_KEY);
}

export async function unlockPrivateKey(userKey: CryptoKey, protectedPrivateKey: string): Promise<PrivateKey> {
  const blob = await decryptBytes(userKey, protectedPrivateKey, AAD_PRIVATE_KEY);
  try {
    return await importPrivateKey(blob);
  } finally {
    blob.fill(0);
  }
}

export async function generateKeyPair(opts: { pq?: boolean } = {}): Promise<{ publicKey: string; privateKeyPkcs8: Uint8Array }> {
  const { spki, pkcs8 } = await newEcPair();
  if (!opts.pq) return { publicKey: toB64(spki), privateKeyPkcs8: pkcs8 };
  const seed = randomBytes(PQ_SEED_LEN);
  try {
    const { publicKey: pqPub } = ml_kem768.keygen(seed);
    return { publicKey: hybridPublicKey(spki, pqPub), privateKeyPkcs8: packBlob(pkcs8, seed) };
  } finally {
    pkcs8.fill(0);
    seed.fill(0);
  }
}

export async function importPrivateKey(bytes: Uint8Array): Promise<PrivateKey> {
  const { pkcs8, seed } = unpackBlob(bytes);
  const ec = await crypto.subtle.importKey('pkcs8', buf(pkcs8), CURVE, false, ['deriveBits']);
  return { ec, pq: seed ? ml_kem768.keygen(seed).secretKey : null };
}

async function sealKey(ecShared: ArrayBuffer, pqShared: Uint8Array | null, salt: Uint8Array, aad: string, usage: KeyUsage) {
  const version = pqShared ? 'v2' : 'v1';
  const ikm = pqShared ? concat(new Uint8Array(ecShared), pqShared) : new Uint8Array(ecShared);
  try {
    const hkdf = await crypto.subtle.importKey('raw', buf(ikm), 'HKDF', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(utf8Encoder.encode(`passtuck/seal/${version}|${aad}`)) },
      hkdf,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage],
    );
  } finally {
    ikm.fill(0);
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export async function seal(recipientPublicKey: string, data: Uint8Array, aad: string): Promise<string> {
  const parsed = parsePublicKey(recipientPublicKey);
  const recipient = await crypto.subtle.importKey('spki', buf(parsed.spki), CURVE, true, []);
  const eph = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  const ephRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const ecShared = await crypto.subtle.deriveBits({ name: 'ECDH', public: recipient }, eph.privateKey, 256);
  const pq = parsed.pq ? ml_kem768.encapsulate(parsed.pq) : null;
  const salt = pq ? concat(ephRaw, pq.cipherText) : ephRaw;
  try {
    const key = await sealKey(ecShared, pq?.sharedSecret ?? null, salt, aad, 'encrypt');
    const iv = randomBytes(12);
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: buf(iv), additionalData: buf(utf8Encoder.encode(aad)) },
      key,
      buf(data),
    );
    const body = `${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
    return pq ? `${SEAL_V2}.${toB64(ephRaw)}.${toB64(pq.cipherText)}.${body}` : `${SEAL_V1}.${toB64(ephRaw)}.${body}`;
  } finally {
    pq?.sharedSecret.fill(0);
  }
}

export async function unseal(privateKey: PrivateKey, sealed: string, aad: string): Promise<Uint8Array> {
  const parts = sealed.split('.');
  const version = parts[0];
  let ephB64: string | undefined, pqCtB64: string | undefined, ivB64: string | undefined, ctB64: string | undefined;
  if (version === SEAL_V1 && parts.length === 4) [, ephB64, ivB64, ctB64] = parts;
  else if (version === SEAL_V2 && parts.length === 5) [, ephB64, pqCtB64, ivB64, ctB64] = parts;
  if (!ephB64 || !ivB64 || !ctB64) throw new Error('Unsupported sealed format');
  if (pqCtB64 && !privateKey.pq) throw new Error('pq_key_missing');
  const ephRaw = fromB64(ephB64);
  const ephPub = await crypto.subtle.importKey('raw', buf(ephRaw), CURVE, false, []);
  const ecShared = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, privateKey.ec, 256);
  const pqCt = pqCtB64 ? fromB64(pqCtB64) : null;
  const pqShared = pqCt ? ml_kem768.decapsulate(pqCt, privateKey.pq!) : null;
  try {
    const key = await sealKey(ecShared, pqShared, pqCt ? concat(ephRaw, pqCt) : ephRaw, aad, 'decrypt');
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: buf(fromB64(ivB64)), additionalData: buf(utf8Encoder.encode(aad)) },
      key,
      buf(fromB64(ctB64)),
    );
    return new Uint8Array(pt);
  } finally {
    pqShared?.fill(0);
  }
}

export async function fingerprint(publicKey: string): Promise<string> {
  const { spki } = parsePublicKey(publicKey);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(spki)));
  const hex = [...hash.subarray(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.toUpperCase().match(/.{4}/g)!.join(' ');
}
