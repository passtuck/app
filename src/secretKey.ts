import {
  changeMasterPassword,
  deriveLogin,
  exportUserKeyRaw,
  importAesKey,
  newSecretKey,
  normalizeSecretKey,
  secretKeyId,
  unwrapSecretKey,
  wrapSecretKey,
  type KdfParams,
} from './core/index.js';
import { api, ApiError, type SecretKeyChange } from './api';
import { deleteCopy, updateCopyCredentials } from './offlineStore';
import { pendingSecretKey, storedSecretKey, storePendingSecretKey, storeSecretKey } from './persist';
import type { Session } from './session';

export class SecretKeyNeeded extends Error {
  constructor(readonly reason: 'required' | 'off') {
    super('secret_key_needed');
  }
}

export interface SecretKeyInput {
  key?: string | null;
  withoutKey?: boolean;
}

const usable = (k: string | null | undefined): k is string => !!k && normalizeSecretKey(k) !== null;

export async function resolveSecretKey(email: string, id: string | null | undefined, input: SecretKeyInput = {}): Promise<string | null> {
  const known = [input.key, storedSecretKey(email)].filter(usable);
  if (!id) {
    if (known.length && !input.withoutKey) throw new SecretKeyNeeded('off');
    return null;
  }
  for (const k of [...known, pendingSecretKey(email)].filter(usable)) if ((await secretKeyId(k)) === id) return normalizeSecretKey(k);
  throw new SecretKeyNeeded('required');
}

interface Current {
  salt: string;
  kdf: KdfParams;
  secretKey: string | null;
  protectedKey?: string;
}

export async function currentCredentials(session: Session): Promise<Current> {
  const local = storedSecretKey(session.email);
  let c;
  try {
    c = await api.credentials(session.token);
  } catch (e) {
    if (!(e instanceof ApiError) || ![0, 403, 404].includes(e.status)) throw e;
    return { salt: session.salt, kdf: session.kdf, protectedKey: session.protectedKey, secretKey: local };
  }
  const base = { salt: c.salt, kdf: c.kdf };
  if (!c.secretKeyId) {
    if (local) throw new ApiError(409, 'secret_key_changed');
    return { ...base, secretKey: null };
  }
  if (local && (await secretKeyId(local)) === c.secretKeyId) return { ...base, secretKey: local };
  const pending = pendingSecretKey(session.email);
  if (pending && (await secretKeyId(pending)) === c.secretKeyId) {
    storeSecretKey(session.email, pending);
    return { ...base, secretKey: pending };
  }
  if (!c.protectedSecretKey || !session.userKey) throw new ApiError(409, 'secret_key_missing');
  const key = await unwrapSecretKey(session.userKey, c.protectedSecretKey);
  if ((await secretKeyId(key)) !== c.secretKeyId) throw new ApiError(409, 'secret_key_missing');
  storeSecretKey(session.email, key);
  return { ...base, secretKey: key };
}

export async function verifyMaster(session: Session, password: string) {
  const current = await currentCredentials(session);
  const { encKey, authHash } = await deriveLogin(password, current.salt, current.kdf, current.secretKey);
  const protectedKey = current.protectedKey ?? (await api.checkCredentials(session.token, authHash)).protectedKey;
  try {
    return { current: { ...current, protectedKey }, encKey, authHash, raw: await exportUserKeyRaw(encKey, protectedKey) };
  } catch {
    throw new ApiError(401, 'invalid_password');
  }
}

export async function changePassword(session: Session, password: string, next: string): Promise<void> {
  const { current, raw } = await verifyMaster(session, password);
  raw.fill(0);
  const change = await changeMasterPassword({ password, ...current }, next);
  await api.changePassword(session.token, { ...change, ...(current.secretKey ? { secretKeyId: await secretKeyId(current.secretKey) } : {}) });
  await deleteCopy(session.email);
}

export interface PreparedSecretKey {
  key: string;
  change: SecretKeyChange;
}

async function buildChange(session: Session, password: string, key: string | null): Promise<SecretKeyChange> {
  const { current, raw } = await verifyMaster(session, password);
  try {
    const next = await changeMasterPassword({ password, ...current }, password, undefined, key);
    const check = await deriveLogin(password, next.salt, next.kdf, key);
    const opened = await exportUserKeyRaw(check.encKey, next.protectedKey);
    const same = opened.length === raw.length && opened.every((b, i) => b === raw[i]) && check.authHash === next.newAuthHash;
    opened.fill(0);
    if (!same) throw new Error('secret_key_self_check');
    let wrapped: string | null = null;
    if (key) {
      const userKey = await importAesKey(raw);
      wrapped = await wrapSecretKey(userKey, key);
      if ((await unwrapSecretKey(userKey, wrapped)) !== key) throw new Error('secret_key_self_check');
    }
    return { ...next, secretKeyId: key ? await secretKeyId(key) : null, protectedSecretKey: wrapped };
  } finally {
    raw.fill(0);
  }
}

export async function prepareSecretKey(session: Session, password: string): Promise<PreparedSecretKey> {
  const key = newSecretKey();
  return { key, change: await buildChange(session, password, key) };
}

async function applied(session: Session, change: SecretKeyChange): Promise<boolean | null> {
  try {
    const now = await api.credentials(session.token);
    return now.salt === change.salt && now.secretKeyId === change.secretKeyId;
  } catch {
    return null;
  }
}

const copyCredentials = ({ salt, kdf, protectedKey, secretKeyId: id }: SecretKeyChange) => ({ salt, kdf, protectedKey, secretKeyId: id });

export async function enableSecretKey(session: Session, p: PreparedSecretKey): Promise<void> {
  storePendingSecretKey(session.email, p.key);
  try {
    await api.setSecretKey(session.token, p.change);
  } catch (e) {
    const done = await applied(session, p.change);
    if (!done) {
      if (done === false) storePendingSecretKey(session.email, null);
      throw e;
    }
  }
  storeSecretKey(session.email, p.key);
  await updateCopyCredentials(session.email, copyCredentials(p.change));
}

export async function disableSecretKey(session: Session, password: string): Promise<void> {
  const change = await buildChange(session, password, null);
  try {
    await api.setSecretKey(session.token, change);
  } catch (e) {
    if (!(await applied(session, change))) throw e;
  }
  storeSecretKey(session.email, null);
  await updateCopyCredentials(session.email, copyCredentials(change));
}

export async function revealSecretKey(session: Session, password: string): Promise<string> {
  const { current, raw } = await verifyMaster(session, password);
  raw.fill(0);
  if (!current.secretKey) throw new ApiError(409, 'secret_key_changed');
  return current.secretKey;
}

export function secretKeyLink(origin: string, email: string, key: string): string {
  return `${origin}/login#sk=${encodeURIComponent(key)}&e=${encodeURIComponent(email)}`;
}

export function parseSecretKeyLink(hash: string): { key: string; email: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const key = normalizeSecretKey(p.get('sk') ?? '');
  const email = (p.get('e') ?? '').trim().toLowerCase();
  return key && /^[^\s@]{1,120}@[^\s@]{1,190}$/.test(email) ? { key, email } : null;
}

export async function keyForRecovery(
  email: string,
  raw: Uint8Array,
  started: { secretKeyId?: string | null; protectedSecretKey?: string | null },
  withoutKey: boolean,
): Promise<string | null> {
  const id = started.secretKeyId;
  if (id) {
    if (started.protectedSecretKey) {
      const key = await unwrapSecretKey(await importAesKey(raw), started.protectedSecretKey).catch(() => null);
      if (key && (await secretKeyId(key)) === id) return key;
    }
    for (const k of [storedSecretKey(email), pendingSecretKey(email)].filter(usable)) if ((await secretKeyId(k)) === id) return normalizeSecretKey(k);
  }
  if ((id || usable(storedSecretKey(email))) && !withoutKey) throw new SecretKeyNeeded('off');
  return null;
}

let scanned: { key: string; email: string } | null = null;
if (typeof location !== 'undefined' && /^\/login\/?$/.test(location.pathname) && location.hash.startsWith('#sk=')) {
  scanned = parseSecretKeyLink(location.hash);
  history.replaceState(null, '', '/login');
}

export const scannedSecretKey = () => scanned;
export const clearScannedSecretKey = () => {
  scanned = null;
};
