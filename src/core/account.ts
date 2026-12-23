import { generateUserKeys, unlockPrivateKey, type PrivateKey } from './asym.js';
import { decryptBytes, encryptBytes, importAesKey } from './cipher.js';
import { randomBytes, toB64 } from './encoding.js';
import { DEFAULT_KDF, deriveMasterKey, deriveSubkeys, type KdfParams, type Subkeys } from './kdf.js';
import { secretKeyBytes } from './secret-key.js';

const AAD_USER_KEY = 'user/key/v1';

export interface NewAccount {
  salt: string;
  kdf: KdfParams;
  authHash: string;
  protectedKey: string;
  publicKey: string;
  protectedPrivateKey: string;
  userKey: CryptoKey;
  privateKey: PrivateKey;
}

export async function createAccount(password: string, kdf: KdfParams = DEFAULT_KDF): Promise<NewAccount> {
  const salt = toB64(randomBytes(16));
  const { encKey, authHash } = await deriveLogin(password, salt, kdf);

  const rawUserKey = randomBytes(32);
  const protectedKey = await encryptBytes(encKey, rawUserKey, AAD_USER_KEY);
  const userKey = await importAesKey(rawUserKey);
  rawUserKey.fill(0);

  const keys = await generateUserKeys(userKey);
  return {
    salt,
    kdf,
    authHash,
    protectedKey,
    publicKey: keys.publicKey,
    protectedPrivateKey: keys.protectedPrivateKey,
    userKey,
    privateKey: keys.privateKey,
  };
}

export async function deriveLogin(password: string, salt: string, kdf: KdfParams, secretKey: string | null = null): Promise<Subkeys> {
  const secret = secretKey === null ? null : secretKeyBytes(secretKey);
  if (secretKey !== null && !secret) throw new Error('bad_secret_key');
  const masterKey = await deriveMasterKey(password, salt, kdf);
  try {
    return await deriveSubkeys(masterKey, secret);
  } finally {
    masterKey.fill(0);
    secret?.fill(0);
  }
}

export async function unlockUserKey(encKey: CryptoKey, protectedKey: string): Promise<CryptoKey> {
  const raw = await decryptBytes(encKey, protectedKey, AAD_USER_KEY);
  try {
    return await importAesKey(raw);
  } finally {
    raw.fill(0);
  }
}

export interface PasswordChange {
  authHash: string;
  newAuthHash: string;
  salt: string;
  kdf: KdfParams;
  protectedKey: string;
}

export async function changeMasterPassword(
  current: { password: string; salt: string; kdf: KdfParams; protectedKey: string; secretKey?: string | null },
  newPassword: string,
  kdf: KdfParams = DEFAULT_KDF,
  nextSecretKey: string | null = current.secretKey ?? null,
): Promise<PasswordChange> {
  const old = await deriveLogin(current.password, current.salt, current.kdf, current.secretKey ?? null);
  const raw = await decryptBytes(old.encKey, current.protectedKey, AAD_USER_KEY);
  try {
    const salt = toB64(randomBytes(16));
    const next = await deriveLogin(newPassword, salt, kdf, nextSecretKey);
    const protectedKey = await encryptBytes(next.encKey, raw, AAD_USER_KEY);
    return { authHash: old.authHash, newAuthHash: next.authHash, salt, kdf, protectedKey };
  } finally {
    raw.fill(0);
  }
}

export async function unlockAccount(encKey: CryptoKey, protectedKey: string, protectedPrivateKey: string) {
  const userKey = await unlockUserKey(encKey, protectedKey);
  const privateKey = await unlockPrivateKey(userKey, protectedPrivateKey);
  return { userKey, privateKey };
}

export async function exportUserKeyRaw(encKey: CryptoKey, protectedKey: string): Promise<Uint8Array> {
  return decryptBytes(encKey, protectedKey, AAD_USER_KEY);
}
