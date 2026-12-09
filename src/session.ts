import { aad, createAccount, deriveLogin, newSharedKey, unlockAccount, upgradeUserKeys, wrapSharedKey, type KdfParams, type PrivateKey } from './core/index.js';
import { api } from './api';
import { getLocale, t } from './i18n';

export interface Session {
  userId: string;
  email: string;
  token: string;
  userKey?: CryptoKey;
  privateKey: PrivateKey;
  publicKey: string;
  salt: string;
  kdf: KdfParams;
  protectedKey: string;
  locale: string | null;
}

export interface PreparedLogin {
  email: string;
  salt: string;
  kdf: KdfParams;
  encKey: CryptoKey;
  authHash: string;
}

export async function upgradeKeys(
  token: string,
  userKey: CryptoKey,
  publicKey: string,
  protectedPrivateKey: string,
): Promise<{ publicKey: string; privateKey: PrivateKey } | null> {
  try {
    const keys = await upgradeUserKeys(userKey, publicKey, protectedPrivateKey);
    if (!keys) return null;
    await api.upgradeKeys(token, { publicKey: keys.publicKey, protectedPrivateKey: keys.protectedPrivateKey });
    return keys;
  } catch {
    return null;
  }
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function prepareLogin(email: string, password: string): Promise<PreparedLogin> {
  email = normalizeEmail(email);
  const { salt, kdf } = await api.prelogin(email);
  const { encKey, authHash } = await deriveLogin(password, salt, kdf);
  return { email, salt, kdf, encKey, authHash };
}

export async function completeLogin(p: PreparedLogin, totp?: string): Promise<Session> {
  const res = await api.login({ email: p.email, authHash: p.authHash, totp });
  const { userKey, privateKey } = await unlockAccount(p.encKey, res.protectedKey, res.protectedPrivateKey);
  const up = await upgradeKeys(res.token, userKey, res.publicKey, res.protectedPrivateKey);
  return {
    userId: res.userId,
    email: p.email,
    token: res.token,
    userKey,
    privateKey: up?.privateKey ?? privateKey,
    publicKey: up?.publicKey ?? res.publicKey,
    salt: p.salt,
    kdf: p.kdf,
    protectedKey: res.protectedKey,
    locale: res.locale,
  };
}

export async function telegramLogin(initData: string, password: string, salt: string, kdf: KdfParams, totp?: string): Promise<Session> {
  const { encKey, authHash } = await deriveLogin(password, salt, kdf);
  const res = await api.telegramLogin({ initData, authHash, ...(totp ? { totp } : {}) });
  const { userKey, privateKey } = await unlockAccount(encKey, res.protectedKey, res.protectedPrivateKey);
  const up = await upgradeKeys(res.token, userKey, res.publicKey, res.protectedPrivateKey);
  return {
    userId: res.userId,
    email: res.email,
    token: res.token,
    userKey,
    privateKey: up?.privateKey ?? privateKey,
    publicKey: up?.publicKey ?? res.publicKey,
    salt,
    kdf,
    protectedKey: res.protectedKey,
    locale: res.locale,
  };
}

export async function signUp(email: string, password: string, orgName: string): Promise<void> {
  const acc = await createAccount(password);
  const userId = crypto.randomUUID();
  const orgId = crypto.randomUUID();
  const orgKey = await newSharedKey();
  await api.register({
    userId,
    email: normalizeEmail(email),
    locale: getLocale(),
    salt: acc.salt,
    kdf: acc.kdf,
    authHash: acc.authHash,
    protectedKey: acc.protectedKey,
    publicKey: acc.publicKey,
    protectedPrivateKey: acc.protectedPrivateKey,
    org: { id: orgId, name: orgName.trim() || t('auth.defaultOrg'), orgKey: await wrapSharedKey(orgKey, acc.publicKey, aad.orgKey(orgId, userId)) },
  });
}
