import { argon2id } from 'hash-wasm';
import { buf, fromB64, toB64, utf8Encoder } from './encoding.js';

export interface KdfParams {
  alg: 'argon2id';
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}

export const DEFAULT_KDF: KdfParams = {
  alg: 'argon2id',
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
};

export const MIN_KDF = { memoryKiB: 19 * 1024, iterations: 2 } as const;

export async function deriveMasterKey(password: string, saltB64: string, kdf: KdfParams): Promise<Uint8Array> {
  if (kdf.alg !== 'argon2id') throw new Error(`Unsupported KDF: ${kdf.alg}`);
  if (!(kdf.memoryKiB >= MIN_KDF.memoryKiB && kdf.iterations >= MIN_KDF.iterations && kdf.parallelism >= 1)) throw new Error('weak_kdf');
  return argon2id({
    password: password.normalize('NFKC'),
    salt: fromB64(saltB64),
    parallelism: kdf.parallelism,
    iterations: kdf.iterations,
    memorySize: kdf.memoryKiB,
    hashLength: 32,
    outputType: 'binary',
  });
}

export interface Subkeys {
  encKey: CryptoKey;
  authHash: string;
}

export async function deriveSubkeys(masterKey: Uint8Array): Promise<Subkeys> {
  const base = await crypto.subtle.importKey('raw', buf(masterKey), 'HKDF', false, ['deriveKey', 'deriveBits']);
  const salt = new ArrayBuffer(32);

  const encKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: buf(utf8Encoder.encode('vault/enc/v1')) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const authBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: buf(utf8Encoder.encode('vault/auth/v1')) },
    base,
    256,
  );
  return { encKey, authHash: toB64(new Uint8Array(authBits)) };
}
