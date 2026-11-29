import { decryptBytes, deriveLogin, encryptBytes, exportUserKeyRaw, fromB64, importAesKey, unlockPrivateKey, type KdfParams } from './core/index.js';
import { api, ApiError } from './api';
import { deleteUnlock, getUnlock, putUnlock, type UnlockMethod, type UnlockRecord } from './persist';
import type { Session } from './session';

const AAD = 'device/unlock/v1';

async function deviceKey(secretB64: string, userId: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', fromB64(secretB64) as BufferSource, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('passtuck/unlock'), info: new TextEncoder().encode(userId) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function currentUnlockMethod(email: string): Promise<UnlockMethod> {
  return (await getUnlock(email))?.method ?? 'password';
}

export async function setUnlockMethod(session: Session, method: UnlockMethod, password: string | null, pin?: string): Promise<void> {
  const prev = await getUnlock(session.email);
  if (method === 'password') {
    if (prev) await api.deleteUnlockDevice(session.token, prev.deviceId).catch(() => {});
    await deleteUnlock(session.email);
    return;
  }
  if (!password) throw new Error('password_required');
  const { encKey } = await deriveLogin(password, session.salt, session.kdf);
  let raw: Uint8Array;
  try {
    raw = await exportUserKeyRaw(encKey, session.protectedKey);
  } catch {
    throw new ApiError(401, 'invalid_password');
  }
  try {
    const device = await api.createUnlockDevice(session.token, method === 'pin' ? { method, pin: pin! } : { method });
    const sealed = await encryptBytes(await deviceKey(device.secret, session.userId), raw, AAD);
    const rec: UnlockRecord = {
      email: session.email,
      userId: session.userId,
      method,
      deviceId: device.id,
      sealed,
      ...(method === 'none' ? { secret: device.secret } : {}),
    };
    await putUnlock(rec);
    if (prev) await api.deleteUnlockDevice(session.token, prev.deviceId).catch(() => {});
  } finally {
    raw.fill(0);
  }
}

export async function unlockWithDevice(rec: UnlockRecord, input: { pin?: string; code?: string }): Promise<Session> {
  let res;
  try {
    res = await api.unlockDevice(rec.deviceId, rec.method === 'none' ? { secret: rec.secret } : input);
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'unlock_revoked' || e.status === 404)) await deleteUnlock(rec.email);
    throw e;
  }
  const raw = await decryptBytes(await deviceKey(res.secret, res.userId), rec.sealed, AAD);
  try {
    const userKey = await importAesKey(raw);
    const privateKey = await unlockPrivateKey(userKey, res.protectedPrivateKey);
    return {
      userId: res.userId,
      email: res.email,
      token: res.token,
      userKey,
      privateKey,
      publicKey: res.publicKey,
      salt: res.salt,
      kdf: res.kdf as KdfParams,
      protectedKey: res.protectedKey,
      locale: res.locale,
    };
  } finally {
    raw.fill(0);
  }
}
