import { buf, fromB64, randomBytes, toB64, utf8Encoder } from './encoding.js';

export interface PasskeyInfo {
  id: string;
  rpId: string;
  userName: string;
  displayName: string;
  createdAt: string;
}

export interface PasskeySecret {
  id: string;
  userHandle: string;
  privateKey: string;
}

export interface PasskeyRegistration {
  id: string;
  clientDataJSON: string;
  attestationObject: string;
  authenticatorData: string;
  publicKey: string;
}

export interface PasskeyAssertion {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  userHandle: string;
}

export const PASSKEY_ALG = -7;
export const MAX_PASSKEYS = 20;

const AAGUID = Uint8Array.from('9f1c6a52d7e84b0ea3c55e27b48d1f60'.match(/../g)!, (h) => parseInt(h, 16));
const FLAG = { present: 0x01, verified: 0x04, backupEligible: 0x08, backedUp: 0x10, attested: 0x40 };
const PRESENT = FLAG.present | FLAG.verified | FLAG.backupEligible | FLAG.backedUp;
const EC = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const B64URL = /^[A-Za-z0-9_-]+$/;

export const toB64Url = (bytes: Uint8Array) => toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64Url = (text: string) => fromB64(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '='));

export const newPasskeyTag = () => [...randomBytes(8)].map((b) => b.toString(16).padStart(2, '0')).join('');

function concat(...parts: (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const cborBytes = (b: Uint8Array) => concat(b.length < 24 ? [0x40 | b.length] : b.length < 256 ? [0x58, b.length] : [0x59, b.length >> 8, b.length & 255], b);
const cborText = (s: string) => {
  const b = utf8Encoder.encode(s);
  return concat([0x60 | b.length], b);
};

const sha256 = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', buf(data)));

const clientData = (type: 'webauthn.create' | 'webauthn.get', challenge: string, origin: string) =>
  utf8Encoder.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

const authenticatorData = async (rpId: string, flags: number, attested: Uint8Array = new Uint8Array()) =>
  concat(await sha256(utf8Encoder.encode(rpId)), [flags], [0, 0, 0, 0], attested);

export function derSignature(raw: Uint8Array): Uint8Array {
  const integer = (part: Uint8Array) => {
    let start = 0;
    while (start < part.length - 1 && part[start] === 0) start++;
    const body = part.slice(start);
    const value = body[0]! & 0x80 ? concat([0], body) : body;
    return concat([0x02, value.length], value);
  };
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)));
  return concat([0x30, body.length], body);
}

export async function createPasskey(input: {
  rpId: string;
  origin: string;
  challenge: string;
  userHandle: string;
  userName: string;
  displayName: string;
}): Promise<{ info: PasskeyInfo; secret: PasskeySecret; registration: PasskeyRegistration }> {
  const pair = (await crypto.subtle.generateKey(EC, true, ['sign', 'verify'])) as CryptoKeyPair;
  const [pkcs8, spki, point] = await Promise.all([
    crypto.subtle.exportKey('pkcs8', pair.privateKey),
    crypto.subtle.exportKey('spki', pair.publicKey),
    crypto.subtle.exportKey('raw', pair.publicKey),
  ]).then((keys) => keys.map((k) => new Uint8Array(k)) as [Uint8Array, Uint8Array, Uint8Array]);
  const rawId = randomBytes(32);
  const id = toB64Url(rawId);
  const cose = concat([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21], cborBytes(point.slice(1, 33)), [0x22], cborBytes(point.slice(33, 65)));
  const authData = await authenticatorData(input.rpId, PRESENT | FLAG.attested, concat(AAGUID, [0, rawId.length], rawId, cose));
  const attestation = concat([0xa3], cborText('fmt'), cborText('none'), cborText('attStmt'), [0xa0], cborText('authData'), cborBytes(authData));
  const privateKey = toB64(pkcs8);
  pkcs8.fill(0);
  return {
    info: { id, rpId: input.rpId, userName: input.userName.slice(0, 200), displayName: input.displayName.slice(0, 200), createdAt: new Date().toISOString() },
    secret: { id, userHandle: input.userHandle, privateKey },
    registration: {
      id,
      clientDataJSON: toB64Url(clientData('webauthn.create', input.challenge, input.origin)),
      attestationObject: toB64Url(attestation),
      authenticatorData: toB64Url(authData),
      publicKey: toB64Url(spki),
    },
  };
}

export async function signPasskey(secret: PasskeySecret, input: { rpId: string; origin: string; challenge: string }): Promise<PasskeyAssertion> {
  const pkcs8 = fromB64(secret.privateKey);
  const key = await crypto.subtle.importKey('pkcs8', buf(pkcs8), EC, false, ['sign']);
  pkcs8.fill(0);
  const client = clientData('webauthn.get', input.challenge, input.origin);
  const authData = await authenticatorData(input.rpId, PRESENT);
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, buf(concat(authData, await sha256(client)))));
  return {
    id: secret.id,
    clientDataJSON: toB64Url(client),
    authenticatorData: toB64Url(authData),
    signature: toB64Url(derSignature(raw)),
    userHandle: secret.userHandle,
  };
}

export type ExportedPasskey = PasskeyInfo & PasskeySecret;

export function joinPasskeys(infos: PasskeyInfo[] = [], secrets: PasskeySecret[] = []): ExportedPasskey[] {
  return infos.flatMap((info) => {
    const secret = secrets.find((s) => s.id === info.id);
    return secret ? [{ ...info, ...secret }] : [];
  });
}

export function parsePasskeys(value: unknown): ExportedPasskey[] {
  if (!Array.isArray(value)) return [];
  const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
  return value.slice(0, MAX_PASSKEYS).flatMap((p: Partial<ExportedPasskey> | null) => {
    if (!p || !text(p.id, 1400) || !B64URL.test(p.id) || !text(p.rpId, 253) || !p.rpId || !text(p.userHandle, 100) || !text(p.privateKey, 1000) || !p.privateKey) return [];
    return [
      {
        id: p.id,
        rpId: p.rpId,
        userName: text(p.userName, 200) ? p.userName : '',
        displayName: text(p.displayName, 200) ? p.displayName : '',
        createdAt: text(p.createdAt, 40) && !Number.isNaN(Date.parse(p.createdAt)) ? p.createdAt : new Date().toISOString(),
        userHandle: p.userHandle,
        privateKey: p.privateKey,
      },
    ];
  });
}

export function splitPasskeys(list: ExportedPasskey[]): { passkeys?: PasskeyInfo[]; passkeyTag?: string; secrets?: PasskeySecret[] } {
  if (!list.length) return {};
  return {
    passkeys: list.map(({ id, rpId, userName, displayName, createdAt }) => ({ id, rpId, userName, displayName, createdAt })),
    passkeyTag: newPasskeyTag(),
    secrets: list.map(({ id, userHandle, privateKey }) => ({ id, userHandle, privateKey })),
  };
}
