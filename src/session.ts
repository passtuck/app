import { aad, createAccount, deriveLogin, newSharedKey, secretKeyId, unlockAccount, upgradeUserKeys, wrapSharedKey, type KdfParams, type PrivateKey } from './core/index.js';
import { api, ApiError } from './api';
import { getLocale, t } from './i18n';
import { signupPage } from './signupPage';
import { deleteStaleCopy } from './offlineStore';
import { storeSecretKey } from './persist';
import { resolveSecretKey, type SecretKeyInput } from './secretKey';

export interface Session {
  userId: string;
  email: string;
  token: string;
  userKey?: CryptoKey;
  privateKey: PrivateKey;
  publicKey: string;
  protectedPrivateKey?: string;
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
  secretKey: string | null;
}

export async function upgradeKeys(
  token: string,
  userKey: CryptoKey,
  publicKey: string,
  protectedPrivateKey: string,
): Promise<{ publicKey: string; privateKey: PrivateKey; protectedPrivateKey: string } | null> {
  try {
    const keys = await upgradeUserKeys(userKey, publicKey, protectedPrivateKey);
    if (!keys) return null;
    await api.upgradeKeys(token, { publicKey: keys.publicKey, protectedPrivateKey: keys.protectedPrivateKey });
    return keys;
  } catch {
    return null;
  }
}

export class BannedError extends Error {
  constructor(readonly session: Session) {
    super('banned');
  }
}

async function bannedSession(err: unknown, encKey: CryptoKey, email: string, salt: string, kdf: KdfParams): Promise<never> {
  const d = err instanceof ApiError && err.code === 'banned' ? err.data : null;
  if (!d || typeof d.token !== 'string' || typeof d.protectedKey !== 'string' || typeof d.protectedPrivateKey !== 'string') throw err;
  const { userKey, privateKey } = await unlockAccount(encKey, d.protectedKey, d.protectedPrivateKey);
  throw new BannedError({
    userId: String(d.userId),
    email,
    token: d.token,
    userKey,
    privateKey,
    publicKey: String(d.publicKey),
    salt,
    kdf,
    protectedKey: d.protectedKey,
    locale: typeof d.locale === 'string' ? d.locale : null,
  });
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const withId = async (secretKey: string | null) => (secretKey ? { secretKeyId: await secretKeyId(secretKey) } : {});

export async function prepareLogin(email: string, password: string, input?: SecretKeyInput): Promise<PreparedLogin> {
  email = normalizeEmail(email);
  const { salt, kdf, secretKeyId: id } = await api.prelogin(email);
  await deleteStaleCopy(email, salt);
  const secretKey = await resolveSecretKey(email, id, input);
  const { encKey, authHash } = await deriveLogin(password, salt, kdf, secretKey);
  return { email, salt, kdf, encKey, authHash, secretKey };
}

export async function completeLogin(p: PreparedLogin, totp?: string): Promise<Session> {
  const res = await api.login({ email: p.email, authHash: p.authHash, totp, ...(await withId(p.secretKey)) }).catch((err) => bannedSession(err, p.encKey, p.email, p.salt, p.kdf));
  const { userKey, privateKey } = await unlockAccount(p.encKey, res.protectedKey, res.protectedPrivateKey);
  storeSecretKey(p.email, p.secretKey);
  const up = await upgradeKeys(res.token, userKey, res.publicKey, res.protectedPrivateKey);
  return {
    userId: res.userId,
    email: p.email,
    token: res.token,
    userKey,
    privateKey: up?.privateKey ?? privateKey,
    publicKey: up?.publicKey ?? res.publicKey,
    protectedPrivateKey: up?.protectedPrivateKey ?? res.protectedPrivateKey,
    salt: p.salt,
    kdf: p.kdf,
    protectedKey: res.protectedKey,
    locale: res.locale,
  };
}

export async function telegramLogin(
  initData: string,
  password: string,
  account: { email: string; salt: string; kdf: KdfParams; secretKeyId?: string | null },
  totp?: string,
  input?: SecretKeyInput,
): Promise<Session> {
  const { salt, kdf } = account;
  const secretKey = await resolveSecretKey(normalizeEmail(account.email), account.secretKeyId, input);
  const { encKey, authHash } = await deriveLogin(password, salt, kdf, secretKey);
  const res = await api.telegramLogin({ initData, authHash, ...(totp ? { totp } : {}), ...(await withId(secretKey)) }).catch((err) =>
    bannedSession(err, encKey, typeof (err as ApiError).data?.email === 'string' ? ((err as ApiError).data.email as string) : '', salt, kdf),
  );
  if (normalizeEmail(res.email) !== normalizeEmail(account.email)) throw new ApiError(401, 'telegram_invalid');
  const { userKey, privateKey } = await unlockAccount(encKey, res.protectedKey, res.protectedPrivateKey);
  storeSecretKey(normalizeEmail(res.email), secretKey);
  const up = await upgradeKeys(res.token, userKey, res.publicKey, res.protectedPrivateKey);
  return {
    userId: res.userId,
    email: res.email,
    token: res.token,
    userKey,
    privateKey: up?.privateKey ?? privateKey,
    publicKey: up?.publicKey ?? res.publicKey,
    protectedPrivateKey: up?.protectedPrivateKey ?? res.protectedPrivateKey,
    salt,
    kdf,
    protectedKey: res.protectedKey,
    locale: res.locale,
  };
}

export async function signUp(email: string, password: string, orgName: string, captcha?: string): Promise<void> {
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
    ...(captcha ? { captcha } : {}),
    ...(signupPage ? { from: signupPage } : {}),
  });
}
