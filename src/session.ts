import { aad, createAccount, deriveLogin, newSharedKey, unlockAccount, wrapSharedKey, type KdfParams } from './core/index.js';
import { api } from './api';
import { getLocale, t } from './i18n';

export interface Session {
  userId: string;
  email: string;
  token: string;
  userKey?: CryptoKey;
  privateKey: CryptoKey;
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
  return {
    userId: res.userId,
    email: p.email,
    token: res.token,
    userKey,
    privateKey,
    publicKey: res.publicKey,
    salt: p.salt,
    kdf: p.kdf,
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
