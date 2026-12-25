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

type MasterKeyRunner = (password: string, saltB64: string, kdf: KdfParams) => Promise<Uint8Array>;

let runner: MasterKeyRunner | null = null;

export function setMasterKeyRunner(next: MasterKeyRunner | null): void {
  runner = next;
}

function checkKdf(kdf: KdfParams): void {
  if (kdf.alg !== 'argon2id') throw new Error(`Unsupported KDF: ${kdf.alg}`);
  if (!(kdf.memoryKiB >= MIN_KDF.memoryKiB && kdf.iterations >= MIN_KDF.iterations && kdf.parallelism >= 1)) throw new Error('weak_kdf');
}

export async function deriveMasterKey(password: string, saltB64: string, kdf: KdfParams): Promise<Uint8Array> {
  checkKdf(kdf);
  return (runner ?? computeMasterKey)(password, saltB64, kdf);
}

export async function computeMasterKey(password: string, saltB64: string, kdf: KdfParams): Promise<Uint8Array> {
  checkKdf(kdf);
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

export async function deriveSubkeys(masterKey: Uint8Array, secretKey: Uint8Array | null = null): Promise<Subkeys> {
  const material = new Uint8Array(masterKey.length + (secretKey?.length ?? 0));
  material.set(masterKey);
  if (secretKey) material.set(secretKey, masterKey.length);
  const base = await crypto.subtle.importKey('raw', buf(material), 'HKDF', false, ['deriveKey', 'deriveBits']);
  material.fill(0);
  const version = secretKey ? 'v2' : 'v1';
  const salt = new ArrayBuffer(32);

  const encKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: buf(utf8Encoder.encode(`vault/enc/${version}`)) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const authBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: buf(utf8Encoder.encode(`vault/auth/${version}`)) },
    base,
    256,
  );
  return { encKey, authHash: toB64(new Uint8Array(authBits)) };
}
