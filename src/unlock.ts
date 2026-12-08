import { decryptBytes, deriveLogin, encryptBytes, exportUserKeyRaw, fromB64, importAesKey, toB64, unlockPrivateKey, type KdfParams } from './core/index.js';
import { api, ApiError } from './api';
import { APP_NAME } from './config';
import { deleteUnlock, getUnlock, putUnlock, type UnlockMethod, type UnlockRecord } from './persist';
import { upgradeKeys, type Session } from './session';
import { inTelegram } from './telegram';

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

const b64u = (b: ArrayBuffer): string => toB64(new Uint8Array(b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string): Uint8Array => fromB64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));

export const passkeySupported = (): boolean => !window.desktop && !inTelegram && typeof window.PublicKeyCredential === 'function';

async function createPasskey(session: Session) {
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: APP_NAME },
      user: { id: new TextEncoder().encode(session.userId), name: session.email, displayName: session.email },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [-8, -7, -257].map((alg) => ({ type: 'public-key' as const, alg })),
      authenticatorSelection: { userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  const res = cred?.response as AuthenticatorAttestationResponse | undefined;
  const key = res?.getPublicKey();
  if (!cred || !res || !key) throw new ApiError(400, 'invalid_passkey');
  return { credentialId: b64u(cred.rawId), publicKey: b64u(key), alg: res.getPublicKeyAlgorithm(), clientData: b64u(res.clientDataJSON) };
}

async function signPasskey(rec: UnlockRecord) {
  const { challenge } = await api.unlockChallenge(rec.deviceId);
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: fromB64u(challenge) as BufferSource,
      allowCredentials: [{ type: 'public-key', id: fromB64u(rec.credentialId!) as BufferSource }],
      userVerification: 'required',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  const res = cred?.response as AuthenticatorAssertionResponse | undefined;
  if (!res) throw new ApiError(401, 'invalid_passkey');
  return { clientData: b64u(res.clientDataJSON), authData: b64u(res.authenticatorData), signature: b64u(res.signature) };
}

export async function currentUnlockMethod(email: string): Promise<UnlockMethod> {
  return (await getUnlock(email))?.method ?? 'password';
}

export async function setUnlockMethod(session: Session, method: UnlockMethod, password: string | null, pin?: string): Promise<void> {
  const passkey = method === 'passkey' && password ? await createPasskey(session) : null;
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
    const device = await api.createUnlockDevice(
      session.token,
      method === 'pin' ? { method, pin: pin! } : method === 'passkey' ? { method, passkey: passkey! } : { method },
    );
    const sealed = await encryptBytes(await deviceKey(device.secret, session.userId), raw, AAD);
    const rec: UnlockRecord = {
      email: session.email,
      userId: session.userId,
      method,
      deviceId: device.id,
      sealed,
      ...(method === 'none' ? { secret: device.secret } : {}),
      ...(passkey ? { credentialId: passkey.credentialId } : {}),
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
    const body = rec.method === 'none' ? { secret: rec.secret } : rec.method === 'passkey' ? { passkey: await signPasskey(rec) } : input;
    res = await api.unlockDevice(rec.deviceId, body);
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'unlock_revoked' || e.status === 404)) await deleteUnlock(rec.email);
    throw e;
  }
  const raw = await decryptBytes(await deviceKey(res.secret, res.userId), rec.sealed, AAD);
  try {
    const userKey = await importAesKey(raw);
    const privateKey = await unlockPrivateKey(userKey, res.protectedPrivateKey);
    const up = await upgradeKeys(res.token, userKey, res.publicKey, res.protectedPrivateKey);
    return {
      userId: res.userId,
      email: res.email,
      token: res.token,
      userKey,
      privateKey: up?.privateKey ?? privateKey,
      publicKey: up?.publicKey ?? res.publicKey,
      salt: res.salt,
      kdf: res.kdf as KdfParams,
      protectedKey: res.protectedKey,
      locale: res.locale,
    };
  } finally {
    raw.fill(0);
  }
}
